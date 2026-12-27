import { getCustomerWhatsAppUrl } from "./delivery-orders";
import { getPhoneDigits } from "./payment";
import { getPanamaTodayText, isValidEmail } from "./quote";
import type { IQuote, IQuoteChanges } from "./quote";
import { getPanamaDateKey } from "./quote-groups";

export interface IQuoteEditDraft {
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    desiredDate: string;
    note: string;
}

type EditableQuote = Pick<IQuote, "customerName" | "customerPhone" | "customerEmail" | "desiredDate" | "note">;

export const getQuoteEditDraft = (quote: EditableQuote): IQuoteEditDraft => ({
    customerName: quote.customerName,
    customerPhone: quote.customerPhone ?? "",
    customerEmail: quote.customerEmail ?? "",
    desiredDate: quote.desiredDate,
    note: quote.note ?? "",
});

/** Solo lo que cambió. Vaciar el celular, el correo o la nota los borra con null. */
export const getQuoteChanges = (quote: EditableQuote, draft: IQuoteEditDraft): IQuoteChanges => {
    const before = getQuoteEditDraft(quote);
    const changes: IQuoteChanges = {};
    const name = draft.customerName.trim();
    const phone = draft.customerPhone.replace(/\D/g, "");
    const email = draft.customerEmail.trim().toLowerCase();
    const note = draft.note.trim();
    if (name !== before.customerName.trim()) changes.customerName = name;
    if (phone !== getPhoneDigits(before.customerPhone)) changes.customerPhone = phone || null;
    if (email !== before.customerEmail.trim().toLowerCase()) changes.customerEmail = email || null;
    if (draft.desiredDate !== before.desiredDate) changes.desiredDate = draft.desiredDate;
    if (note !== before.note.trim()) changes.note = note || null;
    return changes;
};

/** Las reglas del registro manual, solo sobre lo que cambió: una fecha vieja se puede dejar como está. */
export const getQuoteEditErrors = (changes: IQuoteChanges, today = getPanamaTodayText()) => {
    const errors: Partial<Record<keyof IQuoteChanges, string>> = {};
    if (changes.customerName !== undefined && changes.customerName.length < 2) errors.customerName = "Escribe el nombre del cliente.";
    if (changes.customerPhone && !/^6\d{7}$/.test(changes.customerPhone)) {
        errors.customerPhone = "El celular tiene 8 dígitos y empieza en 6 (o déjalo vacío).";
    }
    if (changes.customerEmail && !isValidEmail(changes.customerEmail)) errors.customerEmail = "Revisa el correo (o déjalo vacío).";
    if (changes.desiredDate !== undefined) {
        if (!changes.desiredDate) errors.desiredDate = "Elige la fecha de entrega.";
        else if (changes.desiredDate < today) errors.desiredDate = "Esa fecha ya pasó: elige hoy o un día después.";
    }
    return errors;
};

/** "miércoles 30 de diciembre". La fecha es un día, no un instante: se arma sin zona horaria. */
const formatLongDate = (value: string) => {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day)
        .toLocaleDateString("es-PA", { weekday: "long", day: "numeric", month: "long" })
        .replace(",", "");
};

export const getDeliveryChangeMessage = (quote: Pick<IQuote, "customerName" | "code" | "desiredDate">) =>
    `Hola ${quote.customerName.trim().split(/\s+/)[0]}, te escribimos de Chunky Bites por tu cotización ${quote.code}. ` +
    `La nueva fecha de entrega es el ${formatLongDate(quote.desiredDate)}. ¿Te queda bien?`;

export const getDeliveryChangeUrl = (quote: Pick<IQuote, "customerName" | "code" | "desiredDate">, phone: string) =>
    getCustomerWhatsAppUrl(phone, getDeliveryChangeMessage(quote));

/** "Editada por Valeria · hoy, 11:25 a. m." */
export const getEditedLabel = (editedAt: string, name: string | null | undefined, now = new Date()) => {
    const date = new Date(editedAt);
    const day = getPanamaDateKey(date) === getPanamaDateKey(now)
        ? "hoy"
        : date.toLocaleDateString("es-PA", { day: "numeric", month: "short", timeZone: "America/Panama" });
    const time = date.toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "America/Panama" });
    return `Editada${name ? ` por ${name}` : ""} · ${day}, ${time}`;
};
