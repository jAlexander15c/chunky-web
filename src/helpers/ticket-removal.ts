import { HttpError, NetworkError } from "./getHttp";
import { getTicketLineTotal } from "./gestion";
import type { ITicket } from "./gestion";

export const REMOVAL_OTHER = "Otro";
export const REMOVAL_REASONS = ["El cliente cambió de idea", "Se marcó por error", "No hay", REMOVAL_OTHER];
export const REMOVAL_REASON_MIN = 3;
export const REMOVAL_REASON_MAX = 140;

/** El motivo que se manda, o vacío si todavía no sirve. */
export const getRemovalReason = (choice: string, other: string) => {
    const reason = (choice === REMOVAL_OTHER ? other : choice).trim();
    return reason.length >= REMOVAL_REASON_MIN && reason.length <= REMOVAL_REASON_MAX ? reason : "";
};

export interface IRemovalContent {
    reason: string;
    /** Sin cantidad se quita la línea entera. */
    quantity?: number;
}

/** Un combo y lo que va por peso se quitan completos: el API no necesita la cantidad. */
export const canChooseRemovalQuantity = (line: { quantity: number; combo?: unknown }) => !line.combo && Number.isInteger(line.quantity);

export const getRemovalContent = (line: { quantity: number; combo?: unknown }, quantity: number, reason: string): IRemovalContent =>
    canChooseRemovalQuantity(line) ? { reason, quantity } : { reason };

/** Sin respuesta clara pudo quitarse o no: solo se puede repetir lo mismo, con el mismo identificador. */
export const isUncertainFailure = (error: unknown) =>
    !(error instanceof HttpError) || error instanceof NetworkError || error.status >= 500;

/**
 * ¿Lo que quedaría ya está pagado? Entonces el API cierra la cuenta. Con algo sin enviar no se cierra.
 * Es un cálculo para avisar antes: las promos las vuelve a calcular el API.
 */
export const willCloseAfterRemoval = (
    ticket: Pick<ITicket, "lines" | "total" | "paidAmount" | "payments">,
    lineId: number,
    quantity?: number
) => {
    const line = ticket.lines.find((one) => one.id === lineId);
    if (!line || !ticket.payments?.length || ticket.lines.some((one) => !one.sentAt)) return false;
    const group = line.combo ? ticket.lines.filter((one) => one.combo?.groupKey === line.combo!.groupKey) : [line];
    const share = Math.min(1, (quantity ?? line.quantity) / line.quantity);
    if (share === 1 && group.length === ticket.lines.length) return false;
    const removed = group.reduce((sum, one) => sum + getTicketLineTotal(one), 0) * share;
    return Math.round((ticket.total - removed) * 100) === Math.round(ticket.paidAmount * 100);
};
