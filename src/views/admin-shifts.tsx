import { FormError } from "./admin/form-error";
import { useCallback, useEffect, useState } from "react";

import {
    HttpError,
    fetchAdminShiftDetail,
    fetchShifts,
    formatClock,
    formatQuantity,
    formatUsd,
    getPageSlice,
    getPaymentsSummary,
    getSafePage,
    getShiftEntries,
    getWebOrderPaymentLabel,
} from "@/helpers";
import type { IShiftDetail, IShiftRow } from "@/helpers";

import { getFilteredShifts, getShiftReconciliation } from "@/helpers/admin-audit";
import { AdminPagination } from "./admin-pagination";
import { OpsEmpty, OpsSkeleton } from "@/components";

/** Pocas filas por tabla: el historial se lee sin scrollear. */
const SHIFTS_PAGE_SIZE = 8;

/** Una cifra por método que puede faltar en turnos cerrados antes del desglose. */
const formatOptionalMoney = (value: number | null) => (value === null ? "—" : formatUsd(value));

const formatMoment = (value: string) =>
    new Date(value).toLocaleString("es-PA", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
    });

/** Una diferencia de centavos es ruido; lo que importa es si sobró o faltó. */
const getDifferenceTone = (difference: number | null) => {
    if (difference === null) return "idle";
    if (Math.abs(difference) < 0.005) return "ok";
    return Math.abs(difference) < 1 ? "warn" : "crit";
};

/** Las cuentas cobradas del turno y los pedidos web, la más reciente arriba. Lo web va marcado. */
const ShiftTicketsList = ({ shift }: { shift: IShiftDetail }) => {
    const entries = getShiftEntries(shift);
    if (entries.length === 0) return <p className="adm-note">Ninguna cuenta cobrada ni pedido web en este turno.</p>;

    return (
        <ul className="adm-shift-tickets">
            {entries.map((entry) => {
                if (entry.kind === "web") {
                    const order = entry.order;
                    return (
                        <li className="is-web" key={`web-${order.id}`}>
                            <span className="adm-name">
                                <span className="adm-pill is-web">Web</span> {order.customerName} · #{order.id}
                                <em>{getWebOrderPaymentLabel(order)} · {order.isDelivery ? "delivery" : "retiro"} · {formatClock(order.paidAt)}</em>
                            </span>
                            <b>{formatUsd(order.total)}</b>
                        </li>
                    );
                }

                const ticket = entry.ticket;
                const isRefunded = ticket.status === "reembolsada";
                return (
                    <li className={isRefunded ? "is-refunded" : ""} key={ticket.id}>
                        <span className="adm-name">
                            {isRefunded ? <span className="adm-pill is-crit">Reembolsada</span> : null} {ticket.label}
                            <em>
                                {getPaymentsSummary(ticket.payments)} ·{" "}
                                {isRefunded
                                    ? `reembolsada por ${ticket.refundedByName}${ticket.refundedAt ? ` · ${formatClock(ticket.refundedAt)}` : ""}`
                                    : `${ticket.closedByName}${ticket.closedAt ? ` · ${formatClock(ticket.closedAt)}` : ""}`}
                            </em>
                        </span>
                        <b>{formatUsd(ticket.total)}</b>
                    </li>
                );
            })}
        </ul>
    );
};

/** Lo que se quitó de las cuentas después de enviarlo a cocina: quién, qué y por qué. */
const ShiftRemovedList = ({ shift }: { shift: IShiftDetail }) =>
    shift.removedLines?.length ? (
        <section aria-label="Quitado de cocina">
            <h4>Quitado de cocina</h4>
            <ul className="adm-shift-tickets">
                {shift.removedLines.map((line, index) => (
                    <li key={`${line.ticketId}-${line.createdAt}-${index}`}>
                        <span className="adm-name">
                            {line.ticketLabel} · {formatQuantity(line.quantity)} × {line.name}
                            <em>{line.reason} · {line.actorName} · {formatMoment(line.createdAt)}</em>
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    ) : null;

const ShiftReconciliation = ({ shift }: { shift: IShiftDetail }) => {
    const reconciliation = getShiftReconciliation(shift);
    const refundedCash = shift.tickets.filter((ticket) => ticket.status === "reembolsada").reduce((sum, ticket) => sum + (ticket.payments ?? []).filter((payment) => payment.method === "efectivo").reduce((total, payment) => total + Math.round(payment.amount * 100), 0), 0);
    const facts: [string, number | null][] = [["Fondo", shift.startingCash], ["+ Efectivo de ventas", shift.salesCash], ["+ Efectivo web", shift.webCash ?? 0], ["+ Entradas", reconciliation.cashIn / 100], ["− Salidas", reconciliation.cashOut / 100], ["= Esperado guardado", reconciliation.saved / 100], ["Contado", shift.countedCash], ["Diferencia guardada", shift.difference]];
    return (
        <section aria-label="Arqueo del turno">
            <h3 className="script">Arqueo de caja</h3>
            <dl className="adm-reconciliation">{facts.map(([label, amount]) => <div key={label}><dt>{label}</dt><dd>{amount === null ? "—" : formatUsd(amount)}</dd></div>)}</dl>
            {!reconciliation.isMatching ? <p className="adm-warning" role="alert">El desglose actual suma {formatUsd(reconciliation.calculated / 100)} y no coincide con el esperado guardado ({formatUsd(reconciliation.saved / 100)}). Se conserva el cierre guardado; no se agregó ningún ajuste.</p> : null}
            {shift.refundsCount > 0 ? <p className="adm-note">Reembolsos: {shift.refundsCount} · total {formatUsd(shift.refundsTotal)}{refundedCash > 0 ? " · efectivo devuelto " + formatUsd(refundedCash / 100) : ""}. Las ventas en efectivo de arriba ya excluyen las cuentas reembolsadas.</p> : null}
            <h4>Entradas y salidas</h4>
            {shift.movements.length ? <ul className="adm-shift-tickets">{shift.movements.map((movement) => <li key={movement.id}><span className="adm-name">{movement.type === "entrada" ? "Entrada" : "Salida"} · {movement.reason}<em>{movement.actorName} · {formatMoment(movement.createdAt)}</em></span><b>{movement.type === "entrada" ? "+" : "−"}{formatUsd(movement.amount)}</b></li>)}</ul> : <p className="adm-note">Sin entradas ni salidas de efectivo.</p>}
            <h4>Cuentas y pedidos</h4>
        </section>
    );
};

/**
 * Cierres de caja: el historial de turnos con lo esperado, lo contado y la diferencia, y las cuentas de cada uno.
 * La caja es nuestra. El turno en curso se cierra desde Gestión → Turno.
 */
export const AdminShifts = ({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) => {
    const [shifts, setShifts] = useState<IShiftRow[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [onlyDifference, setOnlyDifference] = useState(false);
    const [date, setDate] = useState("");
    const [shiftPage, setShiftPage] = useState(1);
    // La fila del historial que está abierta y los turnos ya pedidos, para no volver a pedirlos
    const [expandedShiftId, setExpandedShiftId] = useState<number | null>(null);
    const [shiftDetails, setShiftDetails] = useState<Record<number, IShiftDetail>>({});
    const [detailError, setDetailError] = useState("");

    const load = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const data = await fetchShifts(token, signal);
                setShifts(data.shifts);
                setError("");
            } catch (requestError) {
                if (signal?.aborted) return;
                if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
                setError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar los turnos.");
            } finally {
                if (!signal?.aborted) setIsLoading(false);
            }
        },
        [token, onSessionExpired]
    );

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [load]);

    const toggleShift = async (shift: IShiftRow) => {
        if (expandedShiftId === shift.id) return setExpandedShiftId(null);
        setExpandedShiftId(shift.id);
        setDetailError("");
        // Un turno cerrado ya no cambia: se guarda. Uno en curso se vuelve a pedir cada vez
        if (shiftDetails[shift.id] && shift.closedAt) return;

        try {
            const data = await fetchAdminShiftDetail(token, shift.id);
            setShiftDetails((current) => ({ ...current, [shift.id]: data.shift }));
        } catch (requestError) {
            if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
            setDetailError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar las cuentas del turno.");
        }
    };

    const filtered = getFilteredShifts(shifts, onlyDifference, date);
    const currentShiftPage = getSafePage(shiftPage, filtered.length, SHIFTS_PAGE_SIZE);

    return (
        <section className="adm-band">
            <div className="adm-band__head">
                <h2 className="script">Cierres de caja</h2>
                <span className="adm-band__sub">Cada turno con lo esperado, lo contado y la diferencia</span>
            </div>

            <div className="adm-card">
                <div className="adm-shift-filters">
                    <label><input type="checkbox" checked={onlyDifference} onChange={(event) => { setOnlyDifference(event.target.checked); setShiftPage(1); }} /> Solo con diferencia</label>
                    <label>Fecha del cierre <input className="adm-form__input" type="date" value={date} onChange={(event) => { setDate(event.target.value); setShiftPage(1); }} /></label>
                    <button className="adm-btn" type="button" onClick={() => { setDate(""); setOnlyDifference(false); setShiftPage(1); }}>Limpiar filtros</button>
                </div>
                <p className="adm-note">Aquí ves los últimos 60 turnos. Los filtros no revisan los más viejos.</p>
                {error ? <FormError className="adm-error">{error}</FormError> : null}

                {isLoading ? (
                    <OpsSkeleton label="Cargando los cierres…" />
                ) : shifts.length === 0 ? (
                    <OpsEmpty title="Ningún turno todavía. Cuando el cajero abra la caja en /gestion y la cierre, el arqueo aparece aquí con lo esperado, lo contado y la diferencia." />
                ) : (
                    <div className="adm-shift-cards">
                        {getPageSlice(filtered, currentShiftPage, SHIFTS_PAGE_SIZE).map((shift) => {
                            const isExpanded = expandedShiftId === shift.id;
                            const detail = shiftDetails[shift.id];
                            return (
                                <article className="adm-shift-card" key={shift.id}>
                                    <button type="button" className="adm-shift-summary" aria-expanded={isExpanded} aria-controls={"shift-detail-" + shift.id} onClick={() => void toggleShift(shift)}>
                                        <span><b>{formatMoment(shift.closedAt ?? shift.openedAt)}</b><small>{shift.closedAt ? shift.closedByName : shift.openedByName} · {shift.closedAt ? "Cerró" : "En curso"}</small></span>
                                        <span className={"adm-pill is-" + getDifferenceTone(shift.difference)}>{shift.difference === null ? "Sin cierre" : (shift.difference > 0 ? "+" : "") + formatUsd(shift.difference)}</span>
                                    </button>
                                    {isExpanded ? (
                                        <div id={"shift-detail-" + shift.id} className="adm-shift-expanded">
                                            <p className="adm-note">Abrió {shift.openedByName} · {formatMoment(shift.openedAt)}{shift.closedAt ? " · Cerró " + shift.closedByName + " · " + formatMoment(shift.closedAt) : ""}</p>
                                            {detail ? <><ShiftReconciliation shift={detail} /><ShiftTicketsList shift={detail} /><ShiftRemovedList shift={detail} /></> : detailError ? <FormError className="adm-error">{detailError}</FormError> : <OpsSkeleton label="Cargando arqueo y cuentas…" />}
                                            <p className="adm-note">Tarjeta: {formatOptionalMoney(shift.salesCard)} · Yappy: {formatOptionalMoney(shift.salesYappy)}</p>
                                        </div>
                                    ) : null}
                                </article>
                            );
                        })}
                        {filtered.length === 0 ? <OpsEmpty title="Ningún cierre cargado coincide con estos filtros." /> : null}
                    </div>
                )}
                <AdminPagination page={currentShiftPage} pageSize={SHIFTS_PAGE_SIZE} total={filtered.length} onChange={setShiftPage} />
            </div>
        </section>
    );
};
