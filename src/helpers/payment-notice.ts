import type { PaymentMethod } from "./gestion";

export const getCashChange = (parts: { method: PaymentMethod; amount: number; received: number }[]) =>
    Math.round(parts.reduce((sum, part) => sum + (part.method === "efectivo" ? Math.max(0, part.received - part.amount) : 0), 0) * 100) / 100;

export const getPaidNotice = (label: string, change: number) => `${label} cobrada${change > 0 ? ` · vuelto $${change.toFixed(2)}` : ""}`;
