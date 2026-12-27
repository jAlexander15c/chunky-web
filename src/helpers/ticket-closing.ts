import type { ITicket } from "./gestion";

const isSameMoney = (one: number, other: number) => Math.round(one * 100) === Math.round(other * 100);

/**
 * El API cierra y factura la cuenta sola cuando lo que queda ya estaba pagado: puede pasar al quitar
 * o pasar algo, al cambiar una cantidad y al enviar a cocina.
 */
export const isTicketPaid = (ticket: Pick<ITicket, "status">) => ticket.status === "cobrada";

/** Toda respuesta que cambia la cuenta pasa por aquí. Devuelve false si llegó cobrada: no hay que seguir con ella. */
export const applyTicketReply = async (
    ticket: ITicket,
    onOpen: (ticket: ITicket) => void,
    onPaid: (ticket: ITicket) => Promise<void>
) => {
    if (!isTicketPaid(ticket)) {
        onOpen(ticket);
        return true;
    }
    await onPaid(ticket);
    return false;
};

/** Envía lo pendiente y sigue (cobrar o dejar a crédito) solo si ese envío no cerró la cuenta. */
export const continueIfOpen = async <T>(send: (() => Promise<boolean>) | null, next: () => Promise<T>) =>
    send && !(await send()) ? null : next();

export const getSettledNotice = (label: string, receiptNumber: string | null) =>
    `${label} cobrada: lo que quedaba ya estaba pagado.${receiptNumber ? ` Recibo ${receiptNumber}.` : ""}`;

/**
 * El botón de cobrar. Con todo pagado y algo sin enviar no se cobra nada: al enviarlo, el API cierra la cuenta.
 */
export const getPayAction = (ticket: Pick<ITicket, "total" | "paidAmount" | "payments">, pendingCount: number, format: (value: number) => string) => {
    if (!ticket.payments?.length) return { label: `Cobrar ${format(ticket.total)}`, shortLabel: "Cobrar", onlySends: false };
    if (!isSameMoney(ticket.total, ticket.paidAmount)) {
        return { label: `Cobrar lo que falta (${format(Math.round((ticket.total - ticket.paidAmount) * 100) / 100)})`, shortLabel: "Cobrar", onlySends: false };
    }
    return pendingCount > 0
        ? { label: "Enviar a cocina y cerrar", shortLabel: "Cerrar", onlySends: true }
        : { label: "Cerrar la cuenta", shortLabel: "Cerrar", onlySends: false };
};
