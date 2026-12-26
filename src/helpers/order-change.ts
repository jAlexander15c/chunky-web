import type { ICategory, IItem } from "@/interfaces";
import { hasItemAvailableForSale } from "./catalog";
import { httpPost } from "./getHttp";
import { getModifiersPrice } from "./modifiers";
import type { ICartModifier } from "./modifiers";
import type { IKitchenOrder } from "./kitchen";
import { formatPrice, getItemPrice } from "./order";
import { getOrderAccessHeaders } from "./payment";
import type { IPublicOrder } from "./payment";
import { getAvailableQuantity } from "./stock";

/** waiting: el cliente elige · whatsapp: se acuerda por chat · done: el pedido ya cambió. */
export type OrderChangeStatus = "waiting" | "whatsapp" | "done";

/** Con esto se calcula la diferencia de cada producto; el API la vuelve a calcular. */
export interface IChangePricing {
    /** Precio de carta de lo que falta, con sus opciones. */
    listPrice: number;
    /** Lo que el cliente paga por unidad, con la promo o el combo aplicados. */
    paidPrice: number;
    paidQuantity: number;
}

interface IOrderChange {
    status: OrderChangeStatus;
    /** Lo que se acabó. */
    name: string;
    quantity: number;
    /** Lo que eligió el cliente, o lo acordado. */
    newName: string | null;
    difference: number | null;
    /** El cliente tiene abierto el pago de la diferencia. */
    isPaying: boolean;
    pricing: IChangePricing;
}

export interface IPublicOrderChange extends IOrderChange {
    variantId: string;
    categoryId: string | null;
}

export interface IStaffOrderChange extends IOrderChange {
    lineIndex: number;
    requestedByName: string;
    expiresAt: string;
}

export interface IReplacement {
    variantId: string;
    modifierOptionIds?: string[];
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Cuánto cambia el total si va un producto de `newPrice` (con sus opciones) en lugar del que falta. */
export const getChangeDifference = ({ listPrice, paidPrice, paidQuantity }: IChangePricing, newPrice: number) =>
    round2((Math.max(0, round2(paidPrice + newPrice - listPrice)) - paidPrice) * paidQuantity);

/** Lo elegido en la cuadrícula: el producto con sus opciones. */
export interface IReplacementChoice {
    item: IItem;
    modifiers: ICartModifier[];
}

/** El reemplazo como lo recibe el API. */
export const toReplacement = ({ item, modifiers }: IReplacementChoice): IReplacement => ({
    variantId: item.variants[0].variant_id,
    modifierOptionIds: modifiers.length ? modifiers.map((entry) => entry.modifierOptionId) : undefined,
});

export const getChoiceDifference = (pricing: IChangePricing, { item, modifiers }: IReplacementChoice) =>
    getChangeDifference(pricing, getItemPrice(item) + getModifiersPrice(modifiers));

/** El cliente todavía tiene que elegir por cuál producto se lo cambian. */
export const hasOpenChange = (order: IPublicOrder): order is IPublicOrder & { change: IPublicOrderChange } => order.change?.status === "waiting";

/** "+$1.50", "$2.00 menos" o "Mismo precio". */
export const formatChangeDifference = (difference: number) =>
    difference > 0 ? `+${formatPrice(difference)}` : difference < 0 ? `${formatPrice(-difference)} menos` : "Mismo precio";

/**
 * Los productos por los que se puede cambiar: a la venta, que alcancen y sin el que falta.
 * Primero los de su misma categoría y después el resto, en el orden del menú.
 */
export const getReplacementItems = (
    items: IItem[],
    categories: Pick<ICategory, "id">[],
    missing: { variantId: string; categoryId: string | null; quantity: number }
) => {
    const order = new Map(categories.map((category, index) => [category.id, index]));
    const getRank = (item: IItem) => (item.category_id === missing.categoryId ? -1 : order.get(item.category_id ?? "") ?? 0);
    return items
        .filter((item) => {
            const variantId = item.variants?.[0]?.variant_id;
            // Lo que no está en ninguna categoría (la pasta, cargos) no se ofrece
            if (!variantId || variantId === missing.variantId || !order.has(item.category_id ?? "")) return false;
            const available = getAvailableQuantity(item);
            return hasItemAvailableForSale(item) && getItemPrice(item) > 0 && (available === null || available >= missing.quantity);
        })
        .sort((a, b) => getRank(a) - getRank(b));
};

/** El equipo tiene que hacer algo: el cliente eligió WhatsApp o no respondió a tiempo. */
export const isChangeForTeam = (change: IStaffOrderChange | null | undefined, now = Date.now()) =>
    Boolean(change) && !change!.isPaying &&
    (change!.status === "whatsapp" || (change!.status === "waiting" && new Date(change!.expiresAt).getTime() <= now));

/** "4:32" que le quedan al cliente para elegir. */
export const formatChangeTimeLeft = (expiresAt: string, now: number) => {
    const seconds = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

const getFirstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** Lo que el equipo le escribe al cliente. Con un producto elegido más barato, explica qué pasa con la diferencia. */
export const getStaffChangeMessage = (order: Pick<IKitchenOrder, "customerName" | "id" | "isPaid">, change: IStaffOrderChange) => {
    const hello = `Hola, ${getFirstName(order.customerName)}. Te escribimos de Chunky Bites por tu pedido ${order.id}.`;
    if (!change.newName || change.difference === null) return `${hello} Se nos acabó ${change.name}. ¿Por cuál producto te lo cambiamos?`;
    const amount = formatPrice(Math.abs(change.difference));
    const isPaid = order.isPaid !== false;
    const money = change.difference === 0
        ? "Cuesta lo mismo."
        : change.difference < 0
          ? `Cuesta ${amount} menos${isPaid ? " y te devolvemos la diferencia" : ", así que pagas menos al recibir"}.`
          : `Cuesta ${amount} más${isPaid ? ". ¿Cómo prefieres pagar la diferencia?" : ", que pagas al recibir."}`;
    return `${hello} Va ${change.newName} en lugar de ${change.name}. ${money}`;
};

/** Lo que el cliente nos escribe desde su pantalla de espera. */
export const getCustomerChangeMessage = (orderId: string, change: IPublicOrderChange) =>
    change.newName
        ? `Hola, en mi pedido ${orderId} elegí ${change.newName} en lugar de ${change.name}. ¿Cómo hacemos con la diferencia?`
        : `Hola, me avisaron que se acabó ${change.name} en mi pedido ${orderId}. Quiero hablar del cambio.`;

/** Lo que el equipo cobra o devuelve por el cambio ya hecho. */
export const getChangeMoneyNote = (difference: number | null, order: Pick<IKitchenOrder, "isPaid" | "paymentMethod">) => {
    if (!difference) return "mismo precio";
    const amount = formatPrice(Math.abs(difference));
    // El total de la tarjeta ya trae el cambio: "cobra $1.50 más" podría sumarse dos veces
    if (order.isPaid === false) return `${amount} ${difference > 0 ? "más" : "menos"} en el total`;
    return difference > 0 ? `${amount} más` : `devuelve ${amount}${order.paymentMethod === "yappy" ? " por Yappy" : ""}`;
};

/* ============ El equipo ============ */

const postStaffChange = (token: string, orderId: string, action: string, body: unknown) =>
    httpPost<{ order: IKitchenOrder }>(`/gestion/cocina/pedidos/${encodeURIComponent(orderId)}/cambio${action}`, body, {
        headers: { "x-gestion-token": token },
    });

/** Solo dice qué falta: el reemplazo lo elige el cliente en su pantalla de espera. */
export const requestOrderChange = (token: string, orderId: string, input: { lineIndex: number; variantId: string; quantity: number }) =>
    postStaffChange(token, orderId, "", input);

export const withdrawOrderChange = (token: string, orderId: string) => postStaffChange(token, orderId, "/retirar", {});

/** Anota lo acordado por WhatsApp; sin producto confirma el que ya había elegido el cliente. */
export const settleOrderChange = (token: string, orderId: string, replacement?: IReplacement) =>
    postStaffChange(token, orderId, "/acordar", { replacement });

/* ============ El cliente ============ */

export type ChangeChoiceResult =
    | { result: "done" | "whatsapp" }
    | { result: "payment"; payment: { transactionId: string; token: string; documentName: string }; amount: number };

const orderChangePath = (order: Pick<IPublicOrder, "id">) => `/orders/${encodeURIComponent(order.id)}/cambio`;

export const chooseOrderChange = (order: Pick<IPublicOrder, "id">, replacement: IReplacement, expectedDifference: number) =>
    httpPost<ChangeChoiceResult>(orderChangePath(order), { ...replacement, expectedDifference }, { headers: getOrderAccessHeaders(order.id) });

export const askOrderChangeByWhatsapp = (order: Pick<IPublicOrder, "id">) =>
    httpPost<{ result: "whatsapp" }>(`${orderChangePath(order)}/whatsapp`, {}, { headers: getOrderAccessHeaders(order.id) });
