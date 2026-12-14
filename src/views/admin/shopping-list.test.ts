import { describe, expect, test } from "vitest";

import type { ISupplyStatus } from "@/helpers/admin";
import { formatShoppingListText, getShoppingList } from "./shopping-list";

const makeSupply = (overrides: Partial<ISupplyStatus>): ISupplyStatus => ({
    id: 1,
    name: "Insumo",
    unit: "L",
    category: "alimento",
    stock: 1,
    minStock: 5,
    supplier: null,
    purchaseUnit: null,
    purchaseSize: null,
    countedAt: null,
    dailyUse: 1,
    daysLeft: 3,
    countAge: 1,
    suggestedPurchase: null,
    state: "comprar",
    ...overrides,
});

describe("getShoppingList", () => {
    test("agrupa por proveedor y deja 'Sin proveedor' al final", () => {
        const list = getShoppingList([
            makeSupply({ id: 1, name: "Vasos", supplier: null, daysLeft: 0.5 }),
            makeSupply({ id: 2, name: "Leche", supplier: "Distribuidora Rey", daysLeft: 1 }),
            makeSupply({ id: 3, name: "Azúcar", supplier: "Distribuidora Rey", daysLeft: 2 }),
            makeSupply({ id: 4, name: "Matcha", supplier: "Matcha Origin", daysLeft: 1.5 }),
        ]);

        expect(list.toBuy.map((group) => group.label)).toEqual(["Distribuidora Rey", "Matcha Origin", "Sin proveedor"]);
        expect(list.toBuy[0].items.map((item) => item.supply.name)).toEqual(["Leche", "Azúcar"]);
        expect(list.count).toBe(4);
    });

    test("solo entran comprar y pedir; contar y bien no", () => {
        const list = getShoppingList([
            makeSupply({ id: 1, name: "A", state: "comprar" }),
            makeSupply({ id: 2, name: "B", state: "pedir" }),
            makeSupply({ id: 3, name: "C", state: "contar" }),
            makeSupply({ id: 4, name: "D", state: "bien" }),
        ]);

        expect(list.toBuy.flatMap((group) => group.items.map((item) => item.supply.name))).toEqual(["A", "B"]);
    });

    test("lo que ya no se usa no entra, aunque venga en comprar", () => {
        const list = getShoppingList([
            makeSupply({ id: 1, name: "Viejo", state: "comprar", discontinuedAt: "2026-12-02T15:00:00.000Z" }),
            makeSupply({ id: 2, name: "Leche", state: "comprar" }),
        ]);

        expect(list.toBuy.flatMap((group) => group.items.map((item) => item.supply.name))).toEqual(["Leche"]);
        expect(list.count).toBe(1);
    });

    test("los elaborados van a preparar y los productos por lotes no entran", () => {
        const list = getShoppingList([
            makeSupply({ id: 1, name: "Compota", inventoryType: "INTERMEDIATE", supplier: "Proveedor", suggestedPurchase: 1 }),
            makeSupply({ id: 2, name: "Pie", inventoryType: "PREPARED_PRODUCT" }),
            makeSupply({ id: 3, name: "Leche", inventoryType: "RAW_MATERIAL" }),
        ]);

        expect(list.toPrepare.map((item) => item.supply.name)).toEqual(["Compota"]);
        // Se prepara por receta: la cantidad sugerida de compra no aplica
        expect(list.toPrepare[0].quantity).toBeNull();
        expect(list.toBuy.flatMap((group) => group.items.map((item) => item.supply.name))).toEqual(["Leche"]);
        expect(list.count).toBe(2);
    });

    test("ordena por días que alcanzan y deja los que no tienen conteo al final", () => {
        const list = getShoppingList([
            makeSupply({ id: 1, name: "Sin conteo", supplier: "Rey", daysLeft: null }),
            makeSupply({ id: 2, name: "Tres", supplier: "Rey", daysLeft: 3 }),
            makeSupply({ id: 3, name: "Uno", supplier: "Rey", daysLeft: 1 }),
        ]);

        expect(list.toBuy[0].items.map((item) => item.supply.name)).toEqual(["Uno", "Tres", "Sin conteo"]);
    });

    test("la cantidad sale de lo sugerido, la presentación y su tamaño", () => {
        const list = getShoppingList([
            makeSupply({ id: 1, name: "Leche", supplier: "Rey", suggestedPurchase: 6, purchaseUnit: "caja", purchaseSize: 12 }),
            makeSupply({ id: 2, name: "Crema", supplier: "Rey", suggestedPurchase: 1, purchaseUnit: "caja", purchaseSize: 12, daysLeft: 4 }),
            makeSupply({ id: 3, name: "Agua", supplier: "Rey", suggestedPurchase: 3, daysLeft: 5 }),
            makeSupply({ id: 4, name: "Hielo", supplier: "Rey", suggestedPurchase: null, daysLeft: 6 }),
        ]);

        expect(list.toBuy[0].items.map((item) => item.quantity)).toEqual(["6 cajas de 12 L", "1 caja de 12 L", "3 L", null]);
    });

    test("sin nada que comprar la lista queda vacía", () => {
        const list = getShoppingList([makeSupply({ state: "bien" })]);

        expect(list).toEqual({ toBuy: [], toPrepare: [], count: 0 });
        expect(formatShoppingListText(list)).toBe("");
    });
});

describe("formatShoppingListText", () => {
    test("arma el texto para WhatsApp con las dos secciones", () => {
        const list = getShoppingList([
            makeSupply({ id: 1, name: "Leche entera", supplier: "Distribuidora Rey", suggestedPurchase: 6, purchaseUnit: "caja", purchaseSize: 12, daysLeft: 1 }),
            makeSupply({ id: 2, name: "Azúcar", supplier: "Distribuidora Rey", daysLeft: 2 }),
            makeSupply({ id: 3, name: "Vasos", supplier: null, daysLeft: 3 }),
            makeSupply({ id: 4, name: "Compota de fresa", inventoryType: "INTERMEDIATE", daysLeft: 1 }),
        ]);

        expect(formatShoppingListText(list)).toBe(
            [
                "*Para comprar*",
                "Distribuidora Rey",
                "- Leche entera: 6 cajas de 12 L",
                "- Azúcar",
                "",
                "Sin proveedor",
                "- Vasos",
                "",
                "*Para preparar*",
                "- Compota de fresa",
            ].join("\n")
        );
    });
});
