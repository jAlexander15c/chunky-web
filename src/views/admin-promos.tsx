import { FormError } from "./admin/form-error";
import { useCallback, useEffect, useState } from "react";
import { ChecklistPicker } from "@/components/checklist-picker";
import { FullSheet, SheetChevron } from "@/components/full-sheet";
import { createPromo, deletePromo, fetchAdminPromos, fetchMenu, formatUsd, HttpError, updatePromo, getPanamaToday } from "@/helpers";
import type { IMenuCategory, IMenuItem, IPromoAdmin, IPromoInput } from "@/helpers";
import { formatPromoDate, getPromoLabel } from "@/helpers/promos";
import { getInUse, getPickLabel, getPickable } from "@/helpers/discontinued";
import "./admin-combos.css";
import "./admin-promos.css";
import "../components/promos.css";

const EMPTY_PROMO: IPromoInput = { name: "", kind: "two_for_one", percent: null, itemIds: [], categoryIds: [], channel: "web", startsOn: null, endsOn: null, isEnabled: true };
const getPromoInput = (promo: IPromoInput): IPromoInput => ({ name: promo.name, kind: promo.kind, percent: promo.percent, itemIds: promo.itemIds, categoryIds: promo.categoryIds, channel: promo.channel, startsOn: promo.startsOn, endsOn: promo.endsOn, isEnabled: promo.isEnabled });
const getErrorText = (error: unknown) => error instanceof Error ? error.message : "No pudimos guardar la promo. Intenta de nuevo.";

export const AdminPromos = ({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) => {
    const [promos, setPromos] = useState<IPromoAdmin[]>([]);
    const [categories, setCategories] = useState<IMenuCategory[]>([]);
    const [items, setItems] = useState<IMenuItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [editing, setEditing] = useState<IPromoAdmin | null | undefined>(undefined);
    const [draft, setDraft] = useState<IPromoInput>(EMPTY_PROMO);
    const [initialDraft, setInitialDraft] = useState<IPromoInput>(EMPTY_PROMO);
    const hasChanges = JSON.stringify(draft) !== JSON.stringify(initialDraft);
    const [sheetError, setSheetError] = useState("");
    const [busy, setBusy] = useState(false);
    const [busyId, setBusyId] = useState<number | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [selecting, setSelecting] = useState(false);
    const showError = useCallback((requestError: unknown) => {
        if (requestError instanceof HttpError && requestError.status === 401) onSessionExpired();
        return getErrorText(requestError);
    }, [onSessionExpired]);
    const load = useCallback(async (signal?: AbortSignal) => {
        try {
            const [response, menu] = await Promise.all([fetchAdminPromos(token, signal), fetchMenu(token, signal)]);
            if (signal?.aborted) return;
            setPromos(response.promos); setCategories(menu.categories); setItems(menu.items); setError("");
        } catch (requestError) {
            if (!signal?.aborted) setError(showError(requestError));
        } finally { if (!signal?.aborted) setLoading(false); }
    }, [token, showError]);
    useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load]);
    const closeSheet = useCallback(() => setEditing(undefined), []);
    const openEditor = (promo: IPromoAdmin | null) => {
        const initial = promo ? getPromoInput(promo) : { ...EMPTY_PROMO, itemIds: [], categoryIds: [] };
        setEditing(promo); setDraft(initial); setInitialDraft(initial);
        setSheetError(""); setConfirmDelete(false); setSelecting(false);
    };
    const save = async () => {
        if (busy) return;
        setBusy(true); setSheetError("");
        try {
            if (editing) await updatePromo(token, editing.id, draft); else await createPromo(token, draft);
            await load(); closeSheet();
        } catch (requestError) { setSheetError(showError(requestError)); }
        finally { setBusy(false); }
    };
    const remove = async () => {
        if (!editing) return;
        setBusy(true); setSheetError("");
        try { await deletePromo(token, editing.id); await load(); closeSheet(); }
        catch (requestError) { setSheetError(showError(requestError)); }
        finally { setBusy(false); }
    };
    const toggle = async (promo: IPromoAdmin) => {
        setBusyId(promo.id);
        try { await updatePromo(token, promo.id, { ...getPromoInput(promo), isEnabled: !promo.isEnabled }); await load(); }
        catch (requestError) { setError(showError(requestError)); }
        finally { setBusyId(null); }
    };
    const toggleTarget = (field: "itemIds" | "categoryIds", id: string) => setDraft((current) => ({ ...current, [field]: current[field].includes(id) ? current[field].filter((value) => value !== id) : [...current[field], id] }));
    return <section className="adm-promos">
        <div className="adm-create-row"><button className="adm-btn adm-btn--solid" type="button" disabled={loading} onClick={() => openEditor(null)}>+ Nueva promo</button></div>
        {error && <FormError className="adm-note">{error}</FormError>}
        {loading ? <p>Cargando promos…</p> : promos.length === 0 ? <p>Todavía no hay promos. Crea la primera para consentir a tus clientes.</p> : null}
        {[...promos].sort((a, b) => Number(b.isActiveNow) - Number(a.isActiveNow) || b.id - a.id).map((promo) => {
            const count = getInUse(items).filter((item) => promo.itemIds.includes(item.id) || Boolean(item.categoryId && promo.categoryIds.includes(item.categoryId))).length;
            const names = categories.filter((category) => promo.categoryIds.includes(category.id)).map((category) => category.name);
            const status = promo.isActiveNow ? "Activa" : promo.isEnabled && promo.startsOn && promo.startsOn > getPanamaToday() ? "Programada" : "Apagada";
            return <article className="adm-card adm-promo" key={promo.id}>
                <div className="adm-promo__head"><span className="promo-seal">{getPromoLabel(promo)}</span><b>{promo.name}</b><span className="adm-promo__chip">{status}</span></div>
                <p>{names.length ? `Categoría ${names.join(", ")} · ` : ""}{count} productos</p>
                <p>{promo.channel === "web" ? "Solo web" : promo.channel === "caja" ? "Solo Caja" : "Web y Caja"}</p>
                <p>{status === "Programada" ? `Empieza el ${formatPromoDate(promo.startsOn!)}` : promo.endsOn ? `Hasta el ${formatPromoDate(promo.endsOn)}` : "Sin fecha de fin"}</p>
                <p>Hoy: {promo.todayUses} usos · {formatUsd(promo.todayDiscount)} descontados</p>
                <div className="adm-promo__actions"><label className="adm-combo__switch"><input type="checkbox" role="switch" checked={promo.isEnabled} disabled={busyId === promo.id} onChange={() => void toggle(promo)} />Activa</label><button type="button" className="adm-btn" onClick={() => openEditor(promo)}>Editar</button></div>
            </article>;
        })}
        <p className="adm-note">Si un producto entra en dos promos activas, se aplica la que más le descuenta al cliente.</p>
        {editing !== undefined && <FullSheet title={selecting ? "Aplica a" : editing ? "Editar promo" : "Nueva promo"} onClose={closeSheet} isDirty={hasChanges} isBusy={busy}>{() => selecting ? <div className="adm-promo-editor">
            <p>Elige categorías completas o productos individuales.</p>
            <h3>Categorías</h3>
            <div className="adm-combo-form__chips" role="group" aria-label="Categorías">{categories.map((category) => <button key={category.id} type="button" className={`adm-combo-form__chip${draft.categoryIds.includes(category.id) ? " is-on" : ""}`} aria-pressed={draft.categoryIds.includes(category.id)} onClick={() => toggleTarget("categoryIds", category.id)}>{category.name}</button>)}</div>
            <ChecklistPicker label="Productos" placeholder="Busca el producto" options={getPickable(items, (item) => draft.itemIds.includes(item.id)).map((item) => ({ id: item.id, label: getPickLabel(item.name, item, "ya no se prepara"), detail: categories.find((category) => category.id === item.categoryId)?.name }))} selected={draft.itemIds} onToggle={(id) => toggleTarget("itemIds", id)} />
            <div className="adm-sheet-acts"><button className="adm-btn adm-btn--solid" type="button" onClick={() => setSelecting(false)}>Listo · {draft.categoryIds.length + draft.itemIds.length} elegidos</button></div>
        </div> : <form className="adm-promo-editor" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <label>Nombre que ve el cliente<input required maxLength={40} value={draft.name} disabled={busy} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
            <fieldset disabled={busy}><legend>Tipo</legend><div className="adm-combo-form__chips">{(["two_for_one", "percent"] as const).map((kind) => <button key={kind} type="button" className={`adm-combo-form__chip${draft.kind === kind ? " is-on" : ""}`} aria-pressed={draft.kind === kind} onClick={() => { if (draft.kind !== kind) setDraft({ ...draft, kind, percent: kind === "percent" ? 20 : null }); }}>{kind === "percent" ? "% menos" : "2x1"}</button>)}</div></fieldset>
            {draft.kind === "percent" && <label>Porcentaje<input type="number" min={1} max={90} step={1} required value={draft.percent ?? ""} disabled={busy} onChange={(event) => setDraft({ ...draft, percent: Number(event.target.value) })} /></label>}
            <button className="fsheet-select adm-promo-select" type="button" disabled={busy} onClick={() => setSelecting(true)}><span className="fsheet-select__text"><small>Aplica a</small><span>{draft.categoryIds.length} categorías · {draft.itemIds.length} productos</span></span><SheetChevron /></button>
            <fieldset disabled={busy}><legend>Dónde</legend><div className="adm-combo-form__chips">{(["web", "caja", "both"] as const).map((channel) => <button key={channel} type="button" className={`adm-combo-form__chip${draft.channel === channel ? " is-on" : ""}`} aria-pressed={draft.channel === channel} onClick={() => setDraft({ ...draft, channel })}>{channel === "web" ? "Solo web" : channel === "caja" ? "Solo Caja" : "Web y Caja"}</button>)}</div></fieldset>
            <label>Desde (opcional)<input type="date" value={draft.startsOn ?? ""} disabled={busy} onChange={(event) => setDraft({ ...draft, startsOn: event.target.value || null })} /></label>
            <label>Hasta (incluido, opcional)<input type="date" min={draft.startsOn ?? undefined} value={draft.endsOn ?? ""} disabled={busy} onChange={(event) => setDraft({ ...draft, endsOn: event.target.value || null })} /></label>
            <p className="adm-note">Al pasar la fecha se apaga sola.</p>
            <label className="adm-combo-form__check"><input type="checkbox" checked={draft.isEnabled} disabled={busy} onChange={(event) => setDraft({ ...draft, isEnabled: event.target.checked })} />Activa</label>
            {sheetError && <FormError>{sheetError}</FormError>}
            {editing && (confirmDelete ? <div role="alert"><p>¿Borrar {editing.name}? Esta acción no se puede deshacer.</p><button type="button" className="adm-btn" disabled={busy} onClick={() => void remove()}>Sí, borrar promo</button><button type="button" className="adm-btn" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancelar</button></div> : <button className="adm-btn" type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>Borrar</button>)}
            <div className="adm-sheet-acts"><button className="adm-btn adm-btn--solid" disabled={busy || !draft.name.trim() || draft.categoryIds.length + draft.itemIds.length === 0 || draft.categoryIds.length + draft.itemIds.length > 200} type="submit">{busy ? "Guardando…" : "Guardar promo"}</button></div>
        </form>}</FullSheet>}
    </section>;
};
