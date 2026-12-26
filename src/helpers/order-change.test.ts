import { describe, expect, it } from "vitest";

import type { IItem } from "@/interfaces";
import { formatChangeDifference, formatChangeTimeLeft, getChangeDifference, getChangeMoneyNote, getReplacementItems, getStaffChangeMessage, isChangeForTeam } from "./order-change";
import type { IStaffOrderChange } from "./order-change";

const getItem = (id: string, category: string | null, price = 4, extra: { isOff?: boolean; stock?: string } = {}) =>
    ({
        id,
        item_name: id,
        category_id: category,
        modifier_ids: [],
        variants: [{
            variant_id: `v-${id}`,
            default_price: price,
            stores: [{ store_id: "s", price, available_for_sale: !extra.isOff }],
            ...(extra.stock && { inventoryAvailability: { availabilityMode: "AUTOMATIC", productionMode: "BATCH", usableStock: extra.stock } }),
        }],
    }) as unknown as IItem;

const change = (extra: Partial<IStaffOrderChange> = {}): IStaffOrderChange => ({
    status: "waiting",
    lineIndex: 0,
    name: "Fresa",
    quantity: 1,
    newName: null,
    difference: null,
    requestedByName: "Ana",
    expiresAt: new Date(10_000).toISOString(),
    isPaying: false,
    pricing: { listPrice: 4, paidPrice: 4, paidQuantity: 1 },
    ...extra,
});

describe("getChangeDifference", () => {
    it("sin promo es la diferencia de precio por unidad", () => {
        expect(getChangeDifference({ listPrice: 4, paidPrice: 4, paidQuantity: 2 }, 5.5)).toBe(3);
        expect(getChangeDifference({ listPrice: 4, paidPrice: 4, paidQuantity: 1 }, 4)).toBe(0);
        expect(getChangeDifference({ listPrice: 4, paidPrice: 4, paidQuantity: 1 }, 2)).toBe(-2);
    });

    it("con promo conserva el descuento y nunca baja de lo pagado", () => {
        expect(getChangeDifference({ listPrice: 4, paidPrice: 3, paidQuantity: 1 }, 5.5)).toBe(1.5);
        expect(getChangeDifference({ listPrice: 10, paidPrice: 3, paidQuantity: 1 }, 2)).toBe(-3);
    });

    it("se lee como en la pantalla", () => {
        expect([1.5, 0, -2].map(formatChangeDifference)).toEqual(["+$1.50", "Mismo precio", "$2.00 menos"]);
    });
});

describe("getReplacementItems", () => {
    it("pone primero la misma categoría y deja fuera lo que no se puede vender", () => {
        const items = [
            getItem("cafe", "bebidas"),
            getItem("fresa", "postres"),
            getItem("limon", "postres"),
            getItem("apagado", "postres", 4, { isOff: true }),
            getItem("queda-uno", "postres", 4, { stock: "1" }),
            getItem("pasta", null),
        ];
        const found = getReplacementItems(items, [{ id: "bebidas" }, { id: "postres" }], { variantId: "v-fresa", categoryId: "postres", quantity: 2 });
        expect(found.map((item) => item.id)).toEqual(["limon", "cafe"]);
    });
});

describe("lo que ve el equipo", () => {
    it("le toca cuando no respondió a tiempo o prefiere WhatsApp, no mientras paga", () => {
        expect(isChangeForTeam(change(), 9_000)).toBe(false);
        expect(isChangeForTeam(change(), 11_000)).toBe(true);
        expect(isChangeForTeam(change({ isPaying: true }), 11_000)).toBe(false);
        expect(isChangeForTeam(change({ status: "whatsapp" }), 0)).toBe(true);
        expect(isChangeForTeam(change({ status: "done" }), 11_000)).toBe(false);
        expect(isChangeForTeam(null)).toBe(false);
    });

    it("cuenta el tiempo que queda", () => {
        expect(formatChangeTimeLeft(new Date(300_000).toISOString(), 28_000)).toBe("4:32");
        expect(formatChangeTimeLeft(new Date(1_000).toISOString(), 28_000)).toBe("0:00");
    });

    it("escribe el mensaje según lo elegido y cómo se paga", () => {
        const order = { id: "CB1", customerName: "Pedro Batista", isPaid: true };
        expect(getStaffChangeMessage(order, change())).toContain("Se nos acabó Fresa. ¿Por cuál producto te lo cambiamos?");
        const cheaper = change({ status: "whatsapp", newName: "Mini", difference: -2 });
        expect(getStaffChangeMessage(order, cheaper)).toContain("Va Mini en lugar de Fresa. Cuesta $2.00 menos y te devolvemos la diferencia.");
        expect(getStaffChangeMessage({ ...order, isPaid: false }, cheaper)).toContain("así que pagas menos al recibir.");
    });

    it("dice qué hacer con la diferencia", () => {
        expect(getChangeMoneyNote(0, { isPaid: true })).toBe("mismo precio");
        expect(getChangeMoneyNote(-2, { isPaid: true, paymentMethod: "yappy" })).toBe("devuelve $2.00 por Yappy");
        expect(getChangeMoneyNote(1.5, { isPaid: false, paymentMethod: "whatsapp" })).toBe("$1.50 más en el total");
    });
});
