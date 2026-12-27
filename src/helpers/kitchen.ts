import { httpDelete, httpGet, httpPost } from "./getHttp";
import type { IStaffOrderChange } from "./order-change";
import type { IPastaOptions } from "./pasta";

export interface IKitchenOrder {
    id: string;
    customerName: string;
    // Las comandas de la caja (mesas y para llevar) llegan sin telefono
    customerPhone: string | null;
    whatsappPhone: string | null;
    // web: pedido desde la pagina (Yappy, tarjeta o WhatsApp) · mesa: enviado desde la caja de /gestion
    channel?: "web" | "mesa";
    // Opcionales mientras el API viejo siga en produccion
    paymentMethod?: "yappy" | "card" | "whatsapp";
    /** Un pedido de WhatsApp confirmado se prepara sin cobrar: se cobra al entregarlo. */
    isPaid?: boolean;
    /** Llegó por WhatsApp y nadie lo ha confirmado: se ve, pero no se prepara todavía. */
    isAwaitingConfirmation?: boolean;
    /** A cuántos km del local queda la casa (null sin punto). */
    distanceKm?: number | null;
    /** Efectivo: con cuánto dijo que paga, para llevar el vuelto. */
    cashTendered?: number | null;
    /** Lo recibe otra persona: caja la ubica al confirmar. */
    forSomeoneElse?: boolean;
    /** Delivery: cuando salio y quien lo lleva. */
    outAt?: string | null;
    courierName?: string | null;
    note: string | null;
    // note: lo que la caja anotó en ese plato ("sin cebolla")
    lines: {
        name: string;
        quantity: number;
        /** De `quantity`, lo que la caja quitó después de enviarlo: ya no se prepara. */
        removedQuantity?: number;
        options?: IPastaOptions;
        modifiers?: { name: string; option: string }[];
        note?: string;
        // "Ver receta": opcionales mientras el API viejo siga en produccion
        variantId?: string;
        modifierOptionIds?: string[];
        hasRecipe?: boolean;
        /** Con promo o de un combo: si falta, se cambia completa. */
        isBundled?: boolean;
    }[];
    // mapUrl ya viene armado por el API (coordenadas o busqueda de la direccion)
    delivery: { address: string; details: string | null; lat: number | null; lng: number | null; mapUrl: string } | null;
    total: number;
    paidAt: string;
    acceptedAt: string | null;
    readyAt: string | null;
    /** En pausa: falta resolver un cambio de producto y el pedido no avanza. */
    isPaused?: boolean;
    change?: IStaffOrderChange | null;
}

/** Se cobra al entregarlo (pedido de WhatsApp): la cocina no lo cierra, lo cierra Delivery. */
export const isUnpaidOrder = (order: Pick<IKitchenOrder, "isPaid">) => order.isPaid === false;

interface IKitchenQuantity {
    quantity: number;
    removedQuantity?: number;
}

/** Lo que falta preparar de una línea: lo enviado menos lo que la caja quitó. */
export const getKitchenLineLeft = (line: IKitchenQuantity) =>
    Math.max(0, Math.round((line.quantity - (line.removedQuantity ?? 0)) * 1000) / 1000);

/** Solo lo que queda por preparar, con su cantidad ya descontada. */
export const getActiveKitchenLines = <T extends IKitchenQuantity>(lines: T[]) =>
    lines.map((line) => ({ ...line, quantity: getKitchenLineLeft(line) })).filter((line) => line.quantity > 0);

export type KitchenStep = "accept" | "ready" | "deliver";

// Minutos de preparacion a partir de los cuales el tiempo se muestra en rojo
export const KITCHEN_LATE_MINUTES = 15;

// La cocina vive dentro de /gestion: entra quien tenga rol caja, con su propio PIN
const getKitchenHeaders = (token: string) => ({ "x-gestion-token": token });

export const fetchKitchenOrders = (token: string, signal?: AbortSignal) =>
    httpGet<{ orders: IKitchenOrder[]; serverTime: string }>("/gestion/cocina/pedidos", { signal, headers: getKitchenHeaders(token) });

export const setKitchenStep = (token: string, orderId: string, step: KitchenStep) =>
    httpPost<{ order: IKitchenOrder }>(`/gestion/cocina/pedidos/${encodeURIComponent(orderId)}/${step}`, {}, { headers: getKitchenHeaders(token) });

/** "Deshacer": devuelve el pedido al paso anterior. El API lo acepta solo recién marcado. */
export const undoKitchenStep = (token: string, orderId: string, step: KitchenStep) =>
    httpPost<{ ok: boolean }>(`/gestion/cocina/pedidos/${encodeURIComponent(orderId)}/deshacer`, { step }, { headers: getKitchenHeaders(token) });

/* ============ Avisos de pedidos nuevos en la tablet de caja ============ */

export const fetchOrderAlerts = (token: string, endpoint: string | null, signal?: AbortSignal) =>
    httpGet<{ publicKey: string | null; isSubscribed: boolean }>(
        `/gestion/order-alerts${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ""}`,
        { signal, headers: getKitchenHeaders(token) }
    );

export const subscribeOrderAlerts = (token: string, subscription: PushSubscription) =>
    httpPost<{ isSubscribed: boolean }>("/gestion/order-alerts", { subscription: subscription.toJSON() }, { headers: getKitchenHeaders(token) });

export const unsubscribeOrderAlerts = (token: string, endpoint: string) =>
    httpDelete<{ isSubscribed: boolean }>(`/gestion/order-alerts?endpoint=${encodeURIComponent(endpoint)}`, {
        headers: getKitchenHeaders(token),
    });

/** Minutos enteros desde una fecha ISO. */
export const getMinutesSince = (value: string | null, now = Date.now()) =>
    value ? Math.max(0, Math.floor((now - new Date(value).getTime()) / 60000)) : 0;
