import { formatModifierPhrases, formatPastaOptions, isUnpaidOrder } from "@/helpers";
import type { IKitchenOrder, KitchenStep } from "@/helpers";

export type KitchenLine = IKitchenOrder["lines"][number];

/** Las etapas del tablero, en el orden en que avanza un pedido. */
export type OrderStage = "confirmar" | "nuevos" | "preparando" | "listos";

export const STAGES: { id: OrderStage; label: string; empty: string }[] = [
    { id: "confirmar", label: "Confirmar", empty: "Nada por confirmar" },
    { id: "nuevos", label: "Nuevos", empty: "Sin pedidos nuevos" },
    { id: "preparando", label: "Preparando", empty: "Nada en preparación" },
    { id: "listos", label: "Listos", empty: "Nada por entregar" },
];

export const getOrderStage = (order: IKitchenOrder): OrderStage =>
    order.readyAt ? "listos" : order.acceptedAt ? "preparando" : order.isAwaitingConfirmation ? "confirmar" : "nuevos";

/** Lo que dice el aviso con "Deshacer" después de cada paso. */
export const STEP_DONE_TEXT: Record<KitchenStep, string> = {
    accept: "pasó a Preparando",
    ready: "pasó a Listos",
    deliver: "quedó entregado",
};

export const formatClock = (date: Date | string | number) =>
    new Date(date).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", hour12: true });

/** Las opciones de la línea como se leen en la comanda: "Leche Almendra · Extras Extra shot". */
export const getLineDetails = (line: KitchenLine) =>
    [
        ...(line.options ? [formatPastaOptions(line.options)] : []),
        ...formatModifierPhrases(line.modifiers ?? []),
    ].join(" · ");

/** La pasta armada no se cambia por aquí: no es un producto del menú. */
export const isChangeableLine = (line: KitchenLine) => Boolean(line.variantId) && !line.options;

/** Un cambio se pide antes de que el pedido esté listo. Las comandas de la caja se corrigen en la cuenta. */
export const canRequestChange = (order: IKitchenOrder) =>
    order.channel !== "mesa" && !order.readyAt && !order.isPaused && order.lines.some(isChangeableLine);

/** Se rechaza lo que se cobra al recibir y lo pagado con Yappy que no está listo. Tarjeta no. */
export const canRejectOrder = (order: IKitchenOrder) =>
    order.channel !== "mesa" && !order.readyAt &&
    ((order.paymentMethod === "whatsapp" && isUnpaidOrder(order)) || (order.paymentMethod === "yappy" && !isUnpaidOrder(order)));
