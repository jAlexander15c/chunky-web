import { MAX_LINE_QUANTITY } from "./order";
import type { ICartLine } from "./order";
import type { IItem } from "@/interfaces";

/**
 * Unidades que se pueden vender de un producto, para el tope del contador ("Solo quedan N"):
 * - Por lotes (galletas, postres): las que existen.
 * - Al momento y sin opciones: las que alcanzan los insumos de la receta.
 * null si no tiene tope: lleva opciones (una leche distinta cambia la receta), no lleva control
 * o alguien lo prendió a mano. Lo que se ve se vende; el recibo descuenta lo que exceda como faltante.
 */
export const getAvailableQuantity = (item: IItem): number | null => {
    const availability = item.variants?.[0]?.inventoryAvailability;
    if (availability?.availabilityMode !== "AUTOMATIC") return null;
    if (availability.productionMode === "BATCH") {
        const stock = Number(availability.usableStock);
        return Number.isFinite(stock) ? Math.max(0, Math.floor(stock)) : null;
    }
    if (item.modifier_ids?.length) return null;
    const producible = Math.floor(Number(availability.maxProducible));
    // En cero el producto ya no aparece; el tope solo aplica mientras se ve
    return Number.isFinite(producible) && producible > 0 ? producible : null;
};

/** Todas las que lleva el cliente de un producto, sumando sus líneas. */
export const getItemCartQuantity = (lines: ICartLine[], item: IItem) =>
    lines.filter((line) => line.item.id === item.id).reduce((sum, line) => sum + line.quantity, 0);

/**
 * Cuántas puede llevar una línea del carrito. Las demás líneas del mismo producto
 * (otra leche, otro topping) comen del mismo lote, así que se descuentan.
 */
export const getLineMax = (lines: ICartLine[], item: IItem, lineKey: string) => {
    const available = getAvailableQuantity(item);
    if (available === null) return MAX_LINE_QUANTITY;
    const others = lines
        .filter((line) => line.item.id === item.id && line.lineKey !== lineKey)
        .reduce((sum, line) => sum + line.quantity, 0);
    return Math.min(MAX_LINE_QUANTITY, Math.max(0, available - others));
};

/**
 * Aviso junto al contador cuando el stock pone el tope ("Solo quedan 3").
 * available: las que existen del producto; quantity: las que ya lleva el cliente.
 * Devuelve null cuando no hace falta decir nada.
 */
export const getStockNote = (available: number | null, quantity: number): string | null => {
    // Solo al tope: antes de eso el aviso sería ruido
    if (available === null || available <= 0 || quantity < available) return null;
    return available === 1 ? "Solo queda 1" : `Solo quedan ${available}`;
};
