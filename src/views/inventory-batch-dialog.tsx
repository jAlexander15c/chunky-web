import { DialogHead } from "@/components/dialog-head";
import { useInventoryRevision } from "@/helpers/inventory-live";
import { useEffect, useRef, useState } from "react";
import type { ISupplyStatus } from "@/helpers/admin";
import { discardBatch, expirationLabel, fetchBatches } from "@/helpers/inventory";
import type { BatchDetail } from "@/helpers/inventory";
import { HttpError } from "@/helpers/getHttp";
import { OpsEmpty, OpsSkeleton } from "@/components";
import { useModalLock } from "@/hooks/useModalLock";
const date = (v: string | null) => (v ? new Date(v).toLocaleString("es-PA", { timeZone: "America/Panama" }) : "—");
export const InventoryBatchDialog = ({
    token,
    supply,
    onClose,
    onChanged,
}: {
    token: string;
    supply: ISupplyStatus;
    onClose: () => void;
    onChanged: () => Promise<void>;
}) => {
    const revision = useInventoryRevision();
    const [detail, setDetail] = useState<BatchDetail | null>(null),
        [error, setError] = useState(""),
        [busy, setBusy] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        void fetchBatches(token, supply.id, c.signal)
            .then(setDetail)
            .catch((e) => {
                if (!c.signal.aborted) setError(e instanceof HttpError ? e.message : "No pudimos cargar los lotes");
            });
        return () => c.abort();
    }, [token, supply.id, revision]);
    const discard = async (id: number) => {
        setBusy(true);
        setError("");
        try {
            setDetail(await discardBatch(token, supply.id, id));
            await onChanged();
        } catch (e) {
            setError(e instanceof HttpError ? e.message : "No pudimos descartar el lote");
        } finally {
            setBusy(false);
        }
    };
    const dialog = useRef<HTMLDivElement>(null);
    useModalLock(dialog, busy ? undefined : onClose);

    return (
        <div
            className="adm-modal inventory-dialog"
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-label={"Lotes de " + supply.name}
        >
            <div className="adm-modal__panel adm-modal__panel--wide">
                <DialogHead onClose={onClose} disabled={busy}>{supply.name} · Lotes</DialogHead>
                {detail ? (
                    <>
                        <p className="adm-note">
                            Stock válido:{" "}
                            <b>
                                {detail.usableStock} {supply.unit}
                            </b>{" "}
                            · Vencido: {detail.expiredStock} · Descartado: {detail.discardedStock}
                        </p>
                        <p className="adm-note">
                            Consumo diario: {supply.dailyUse ?? "Sin datos"} · Días restantes:{" "}
                            {supply.daysLeft ?? "Sin datos"} · {expirationLabel(detail.nextExpiration)}
                        </p>
                        <div className="adm-scroll">
                            <table className="adm-table adm-table--compact ops-stack">
                                <thead>
                                    <tr>
                                        <th>Lote</th>
                                        <th>Entrada</th>
                                        <th>Llegó</th>
                                        <th>Inicial</th>
                                        <th>Restante</th>
                                        <th>Vencimiento</th>
                                        <th>Estado</th>
                                        <th>Acciones</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {detail.batches.map((b) => (
                                        <tr key={b.id}>
                                            <td data-label="Lote">
                                                <span className="ops-stack__value">
                                                    #{b.id}
                                                    {b.origin === "MIGRATION_INITIAL_STOCK" ? <em>Saldo inicial</em> : null}
                                                </span>
                                            </td>
                                            <td data-label="Entrada">{date(b.purchasedAt ?? b.createdAt)}</td>
                                            <td data-label="Llegó">{date(b.producedAt)}</td>
                                            <td data-label="Inicial">{b.quantityInitial}</td>
                                            <td data-label="Restante">{b.quantityRemaining}</td>
                                            <td data-label="Vencimiento">{date(b.expirationDate)}</td>
                                            <td data-label="Estado">
                                                {
                                                    {
                                                        ACTIVE: "Activo",
                                                        EXPIRED: "Vencido",
                                                        DEPLETED: "Agotado",
                                                        DISCARDED: "Descartado",
                                                    }[b.status]
                                                }
                                            </td>
                                            <td className="ops-stack__actions">
                                                {["ACTIVE", "EXPIRED"].includes(b.status) ? (
                                                    <button
                                                        className="adm-btn adm-btn--sm"
                                                        disabled={busy}
                                                        onClick={() => void discard(b.id)}
                                                    >
                                                        Descartar: se dañó
                                                    </button>
                                                ) : null}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {detail.batches.length === 0 ? <OpsEmpty title="No hay lotes." /> : null}
                    </>
                ) : (
                    <OpsSkeleton label="Cargando lotes…" />
                )}
                {error ? (
                    <p className="adm-error" role="alert">
                        {error}
                    </p>
                ) : null}
                <div className="adm-modal__actions">
                    <button className="adm-btn" disabled={busy} onClick={onClose}>
                        Cerrar
                    </button>
                </div>
            </div>
        </div>
    );
};
