import { formatQuantity } from "./admin";
import type { ISupplyStatus } from "./admin";
import type { IWasteMovement } from "./product-waste";

const MOVEMENT_LABEL: Record<string, string> = {
    compra: "Compra",
    conteo: "Conteo",
    merma: "Se dañó",
    produccion: "Lote",
    consumo: "Consumo",
    faltante: "Faltante",
    venta: "Venta",
    ajuste: "Ajuste",
    vencimiento: "Vencimiento",
};

export const getMovementLabel = (movement: IWasteMovement) => {
    if (movement.referenceType === "PRODUCT_RECEIPT") return "Lote";
    if (movement.referenceType === "SUPPLY_PRODUCTION" && movement.type === "produccion") return "Preparación";
    if (movement.referenceType === "INVENTORY_EXIT") return `Salida${movement.reference ? ` · ${movement.reference}` : ""}`;
    if (movement.referenceType === "PRODUCT_EXPIRY_EXTENDED") return "Sigue bueno";
    return MOVEMENT_LABEL[movement.type] ?? movement.type;
};

const formatSigned = (quantity: number, unit: string) => `${quantity < 0 ? "−" : "+"}${formatQuantity(Math.abs(quantity))} ${unit}`;

export const getMovementAmount = (movement: IWasteMovement) => {
    // Un lote que sigue bueno no mueve unidades: lo que cuenta es la fecha nueva
    if (movement.referenceType === "PRODUCT_EXPIRY_EXTENDED") return movement.note?.replace(/^Sigue bueno: /, "") ?? "";
    // En un conteo importa lo que se contó, no la diferencia que corrigió
    if (movement.type === "conteo") return `${formatQuantity(movement.balance ?? 0)} ${movement.unit}`;
    return formatSigned(movement.quantity, movement.unit);
};

/** Lo que devuelve o quita una anulación no se lista: ya se ve tachado el registro original. */
export const getOwnMovements = (movements: IWasteMovement[]) => movements.filter((one) => one.referenceType !== "VOID");

/** Una preparación guarda lo preparado y cada ingrediente por separado: se anulan juntos. */
const isPreparation = (movement: IWasteMovement) =>
    movement.referenceType !== "PRODUCT_RECEIPT" && (movement.type === "produccion" || movement.type === "consumo");

/** Qué pasa con el inventario al anularlo. Una merma puede salir de varios lotes: se suma la operación entera. */
export const getVoidExplanation = (movement: IWasteMovement, movements: IWasteMovement[]) => {
    if (isPreparation(movement)) {
        return "Se deshace la preparación completa: lo preparado sale del inventario y todos sus ingredientes vuelven.";
    }
    const operation = movement.referenceId
        ? movements.filter((one) => one.referenceType === movement.referenceType && one.referenceId === movement.referenceId)
        : [];
    const total = operation.length > 1 ? operation.reduce((sum, one) => sum + one.quantity, 0) : movement.quantity;
    return `El inventario vuelve a como estaba antes de este registro (${formatSigned(total, movement.unit)}).`;
};

/** El insumo que se vuelve a contar, o null si no fue un conteo o ya no está en la lista. */
export const getRecountSupply = <T extends Pick<ISupplyStatus, "id">>(movement: IWasteMovement, supplies: T[]) =>
    movement.type === "conteo" && !movement.voidedAt && (!movement.referenceType || movement.referenceType === "COUNT_DETAIL")
        ? supplies.find((supply) => supply.id === movement.supplyId) ?? null
        : null;
