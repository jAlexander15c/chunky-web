import { useState } from "react";
import { FullSheet, SheetSelect } from "@/components";
import { formatQuantity, getPresentation } from "@/helpers";
import type { ISupplyStatus } from "@/helpers";
import { buildGestionCounts } from "@/helpers/gestion-counts";
import type { ICountFields } from "@/helpers/gestion-counts";
import { registerGestionCounts } from "@/helpers/gestion";
import { createRequestIds, getRetrySafeError } from "@/helpers/request-id";
import { normalizeSearchText } from "@/helpers/search-picker";
import { showSavedNotice } from "@/helpers/saved-notice";

export const CountSheet = ({ token, supplies, onSaved, onClose }: {
    token: string; supplies: ISupplyStatus[]; onSaved: () => Promise<void>; onClose: () => void;
}) => {
    const [type, setType] = useState("all");
    const [search, setSearch] = useState("");
    const [fields, setFields] = useState<Record<number, ICountFields>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [getRequestId] = useState(createRequestIds);
    const types = [...new Set(supplies.map((supply) => supply.subcategoryName || "Sin tipo"))].sort((a, b) => a.localeCompare(b, "es"));
    const visible = supplies.filter((supply) => (type === "all" || (supply.subcategoryName || "Sin tipo") === type) && normalizeSearchText(supply.name).includes(normalizeSearchText(search)));
    const entered = Object.values(fields).filter((entry) => entry.whole.trim() || entry.loose.trim()).length;
    const update = (id: number, key: keyof ICountFields, value: string) => setFields((current) => ({ ...current, [id]: { ...(current[id] ?? { whole: "", loose: "" }), [key]: value } }));
    const save = async () => {
        if (busy) return;
        try {
            const counts = buildGestionCounts(supplies, fields);
            if (!counts.length) return;
            setBusy(true);
            setError("");
            await registerGestionCounts(token, counts, getRequestId(counts));
            showSavedNotice(`Guardado: ${counts.length} ${counts.length === 1 ? "conteo" : "conteos"} · ${counts.slice(0, 3).map((entry) => {
                const supply = supplies.find((one) => one.id === entry.supplyId)!;
                return `${supply.name} ${formatQuantity(entry.counted)} ${supply.unit}`;
            }).join(", ")}${counts.length > 3 ? ` y ${counts.length - 3} más` : ""}`);
            onClose();
            await onSaved();
        } catch (requestError) {
            setError(requestError instanceof Error && !("status" in requestError) ? requestError.message : getRetrySafeError(requestError));
        } finally { setBusy(false); }
    };
    const zeros = supplies.filter((supply) => {
        try { return buildGestionCounts([supply], fields)[0]?.counted === 0; } catch { return false; }
    });
    return (
        <FullSheet title="Conteo corrido" onClose={onClose} isDirty={entered > 0} isBusy={busy}
            footer={() => <button type="button" className="ges-btn ges-btn--solid" disabled={!entered || busy} onClick={() => void save()}>{busy ? "Guardando…" : `Guardar ${entered} ${entered === 1 ? "conteo" : "conteos"}`}</button>}>
            {() => <div className="ges-count">
                <p>Escribe lo que hay. Lo que dejes vacío no cambia. Un 0 escrito deja el saldo en cero.</p>
                <p className="ges-note">Guarda por tramos. Si hubo ventas mientras contabas, revisa esos insumos antes de guardar.</p>
                <SheetSelect label="Tipo de insumo" value={type} options={[{ id: "all", label: "Todos los insumos" }, ...types.map((name) => ({ id: name, label: name }))]} onChange={setType} className="ges-count__select" />
                <input className="ges-search" type="search" placeholder="Buscar insumo" aria-label="Buscar insumo" value={search} onChange={(event) => setSearch(event.target.value)} />
                {error ? <p className="ges-error" role="alert">{error}</p> : null}
                {zeros.length ? <p className="ges-note" role="status">Quedarán en 0: {zeros.map((supply) => supply.name).join(", ")}.</p> : null}
                {visible.map((supply) => {
                    const presentation = getPresentation(supply);
                    const entry = fields[supply.id] ?? { whole: "", loose: "" };
                    return <div className="ges-count__row" key={supply.id}>
                        <span><b>{supply.name}</b><small>Hay {formatQuantity(supply.stock)} {supply.unit}</small></span>
                        {presentation ? <label><input inputMode="numeric" aria-label={`${supply.name}: ${presentation.plural}`} value={entry.whole} onChange={(event) => update(supply.id, "whole", event.target.value)} disabled={busy} /><small>{presentation.plural}</small></label> : <span />}
                        <label><input inputMode="decimal" aria-label={`${supply.name}: ${supply.unit} sueltos`} value={entry.loose} onChange={(event) => update(supply.id, "loose", event.target.value)} disabled={busy} /><small>{supply.unit}{presentation ? " sueltos" : ""}</small></label>
                    </div>;
                })}
                {!visible.length ? <p className="ges-empty">Ningún insumo coincide.</p> : null}
            </div>}
        </FullSheet>
    );
};
