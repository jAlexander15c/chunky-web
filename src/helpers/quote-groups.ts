import type { IQuote } from "./quote";

export const getPanamaDateKey = (date: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Panama", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)!.value).join("-");
};

const getDeliveryKey = (value: string | null | undefined) => {
    if (!value) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))) return value;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? getPanamaDateKey(date) : null;
};

export const sortQuotesByDelivery = <T extends Pick<IQuote, "id" | "desiredDate">>(quotes: T[]) => [...quotes].sort((a, b) =>
    (getDeliveryKey(a.desiredDate) ?? "9999").localeCompare(getDeliveryKey(b.desiredDate) ?? "9999") || a.id - b.id);

export const groupQuotesByDelivery = <T extends Pick<IQuote, "id" | "desiredDate">>(quotes: T[], now = new Date()) => {
    const today = getPanamaDateKey(now);
    // Siete días corridos: un sábado, lo del lunes también es lo próximo
    const weekEnd = new Date(`${today}T12:00:00Z`);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
    const lastDay = weekEnd.toISOString().slice(0, 10);
    const groups = ["Atrasadas", "Próximos 7 días", "Después", "Sin fecha"].map((label) => ({ label, quotes: [] as T[] }));
    sortQuotesByDelivery(quotes).forEach((quote) => {
        const day = getDeliveryKey(quote.desiredDate);
        groups[!day ? 3 : day < today ? 0 : day <= lastDay ? 1 : 2].quotes.push(quote);
    });
    return groups.filter((group) => group.quotes.length);
};
