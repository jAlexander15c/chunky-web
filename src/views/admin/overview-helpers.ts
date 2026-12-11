import type { IKitchenSummary, IProductStatus, ISupplyStatus } from "@/helpers";

import { formatDays, getCoverageTone } from "./inventory-helpers";
import { getShoppingList } from "./shopping-list";

/* Cuentas del Resumen: pedidos en la cocina y lo que hay que comprar o preparar. */

export const getMinutesSince = (value: string, now: string) => Math.max(0, Math.round((Date.parse(now) - Date.parse(value)) / 60000));

/** Lo que falta por hacer en la cocina: nuevos y preparando. Los listos ya salieron de la cocina. */
export const getKitchenPending = (summary: IKitchenSummary) => summary.counts.new + summary.counts.preparing;

/** Lo que más espera de lo que falta por hacer, en minutos; null si no hay nada. */
export const getOldestWaiting = (summary: IKitchenSummary) => {
    const waiting = summary.orders.filter((order) => order.step === "nuevo" || order.step === "preparando");
    if (waiting.length === 0) return null;
    return Math.max(...waiting.map((order) => getMinutesSince(order.since, summary.serverTime)));
};

export interface IRestockItem {
    key: string;
    name: string;
    detail: string;
    badge: string;
    tone: "crit" | "warn";
}

/** Urgente con el mismo corte que pinta bajo el anillo del inventario. */
const getTone = (daysLeft: number | null) => (daysLeft !== null && getCoverageTone(daysLeft) === "low" ? "crit" : "warn");

/** Comprados por urgencia; para preparar, los elaborados y los productos por lotes agotados o con poco. */
export const getRestockItems = (supplies: ISupplyStatus[], products: IProductStatus[]) => {
    const list = getShoppingList(supplies);

    const toBuy = list.toBuy
        .flatMap((group) => group.items)
        .sort((a, b) => (a.supply.daysLeft ?? Infinity) - (b.supply.daysLeft ?? Infinity))
        .map(({ supply, quantity }): IRestockItem => ({
            key: `s-${supply.id}`,
            name: supply.name,
            detail: quantity ? `pedir ${quantity}` : (supply.supplier ?? "sin cantidad sugerida"),
            badge: supply.daysLeft !== null ? `alcanza ${formatDays(supply.daysLeft).toLowerCase()}` : "sin conteo",
            tone: getTone(supply.daysLeft),
        }));

    const toPrepare = [
        ...products
            .filter((product) => product.state === "agotado" || product.state === "poco")
            .sort((a, b) => Number(b.state === "agotado") - Number(a.state === "agotado"))
            .map((product): IRestockItem => ({
                key: `p-${product.variantId}`,
                name: product.name,
                detail: product.state === "agotado" ? "producto agotado" : `quedan ${product.stock}`,
                badge: product.state === "agotado" ? "agotado" : "poco",
                tone: product.state === "agotado" ? "crit" : "warn",
            })),
        ...list.toPrepare.map(({ supply }): IRestockItem => ({
            key: `s-${supply.id}`,
            name: supply.name,
            detail: "elaborado",
            badge: supply.daysLeft !== null ? `alcanza ${formatDays(supply.daysLeft).toLowerCase()}` : "sin conteo",
            tone: getTone(supply.daysLeft),
        })),
    ];

    return { toBuy, toPrepare };
};
