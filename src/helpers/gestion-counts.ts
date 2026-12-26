import type { ISupplyStatus } from "./admin";
import { getPresentation, roundQuantity } from "./presentation";
import { parseTypedAmount } from "./typed-amount";

export interface ICountFields { whole: string; loose: string }

/** Vacío no cambia el saldo; un cero escrito sí es un conteo. */
export const buildGestionCounts = (supplies: ISupplyStatus[], fields: Record<number, ICountFields>) =>
    supplies.flatMap((supply) => {
        const entry = fields[supply.id];
        if (!entry || (!entry.whole.trim() && !entry.loose.trim())) return [];
        const presentation = getPresentation(supply);
        const whole = entry.whole.trim() ? parseTypedAmount(entry.whole) : 0;
        const loose = entry.loose.trim() ? parseTypedAmount(entry.loose) : 0;
        if (!Number.isFinite(whole) || !Number.isFinite(loose) || whole < 0 || loose < 0 || (presentation && !Number.isInteger(whole)))
            throw new Error(`Revisa el conteo de ${supply.name}. Usa cantidades positivas o 0.`);
        return [{ supplyId: supply.id, counted: roundQuantity(presentation ? whole * presentation.size + loose : loose) }];
    }).sort((a, b) => a.supplyId - b.supplyId);
