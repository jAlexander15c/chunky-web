import { formatQuantity } from "@/helpers/admin";
import type { ISupplyStatus } from "@/helpers/admin";
import { getPlural } from "@/helpers/presentation";
import { isDiscontinued } from "@/helpers/discontinued";

export interface IShoppingItem {
    supply: ISupplyStatus;
    /** "6 cajas de 12 L"; null si todavía no hay conteos para saber cuánto pedir. */
    quantity: string | null;
}

export interface IShoppingGroup {
    /** null: el insumo no tiene proveedor cargado. */
    supplier: string | null;
    label: string;
    items: IShoppingItem[];
}

export interface IShoppingList {
    toBuy: IShoppingGroup[];
    toPrepare: IShoppingItem[];
    /** Cuántos ítems hay en total: es el número del botón. */
    count: number;
}

const NO_SUPPLIER_LABEL = "Sin proveedor";

const isShoppingState = (supply: ISupplyStatus) => supply.state === "comprar" || supply.state === "pedir";

/** Lo más urgente primero; sin días (falta conteo) al final y, a igualdad, por nombre. */
const compareByUrgency = (a: IShoppingItem, b: IShoppingItem) =>
    (a.supply.daysLeft ?? Infinity) - (b.supply.daysLeft ?? Infinity) || a.supply.name.localeCompare(b.supply.name, "es");

/** "6 cajas de 12 L", "1 caja de 12 L", "3 L"; null si el servidor no sugirió cantidad. */
export const getShoppingQuantity = (supply: ISupplyStatus) => {
    if (!supply.suggestedPurchase) return null;
    const unitLabel = supply.purchaseUnit
        ? supply.suggestedPurchase === 1
            ? supply.purchaseUnit
            : getPlural(supply.purchaseUnit)
        : supply.unit;
    const sizeLabel = supply.purchaseSize ? ` de ${formatQuantity(supply.purchaseSize)} ${supply.unit}` : "";
    return `${supply.suggestedPurchase} ${unitLabel}${sizeLabel}`;
};

/**
 * Lo que hay que conseguir hoy: lo comprado va por proveedor y lo elaborado en el local aparece aparte, para preparar.
 * Los productos por lotes no son insumos y no entran.
 */
export const getShoppingList = (supplies: ISupplyStatus[]): IShoppingList => {
    const candidates = supplies
        // Lo que ya no se usa no se compra ni se prepara, aunque el API lo traiga en "bien"
        .filter((supply) => isShoppingState(supply) && supply.inventoryType !== "PREPARED_PRODUCT" && !isDiscontinued(supply))
        // Lo elaborado se prepara por receta: la cantidad sugerida de compra no aplica
        .map((supply): IShoppingItem => ({
            supply,
            quantity: supply.inventoryType === "INTERMEDIATE" ? null : getShoppingQuantity(supply),
        }))
        .sort(compareByUrgency);

    const toPrepare = candidates.filter((item) => item.supply.inventoryType === "INTERMEDIATE");

    const groups = new Map<string | null, IShoppingItem[]>();
    candidates
        .filter((item) => item.supply.inventoryType !== "INTERMEDIATE")
        .forEach((item) => {
            const supplier = item.supply.supplier?.trim() || null;
            groups.set(supplier, [...(groups.get(supplier) ?? []), item]);
        });

    // Los proveedores en el orden de su ítem más urgente (los ítems ya vienen ordenados); "Sin proveedor" al final
    const toBuy = [...groups.entries()]
        .map(([supplier, items]): IShoppingGroup => ({ supplier, label: supplier ?? NO_SUPPLIER_LABEL, items }))
        .sort((a, b) => Number(a.supplier === null) - Number(b.supplier === null));

    return {
        toBuy,
        toPrepare,
        count: toBuy.reduce((total, group) => total + group.items.length, 0) + toPrepare.length,
    };
};

const formatShoppingLine = (item: IShoppingItem) => `- ${item.supply.name}${item.quantity ? `: ${item.quantity}` : ""}`;

/** Texto plano para pegar en WhatsApp: negrita con asteriscos, un proveedor por bloque. */
export const formatShoppingListText = (list: IShoppingList) => {
    const blocks: string[] = [];

    if (list.toBuy.length > 0) {
        blocks.push(
            [
                "*Para comprar*",
                ...list.toBuy.flatMap((group, index) => [
                    ...(index > 0 ? [""] : []),
                    group.label,
                    ...group.items.map(formatShoppingLine),
                ]),
            ].join("\n")
        );
    }

    if (list.toPrepare.length > 0) {
        blocks.push(["*Para preparar*", ...list.toPrepare.map(formatShoppingLine)].join("\n"));
    }

    return blocks.join("\n\n");
};
