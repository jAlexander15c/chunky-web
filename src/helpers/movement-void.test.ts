import { expect, test } from "vitest";
import { getMovementAmount, getMovementLabel, getOwnMovements, getRecountSupply, getVoidExplanation } from "./movement-void";
import type { IWasteMovement } from "./product-waste";

const getMovement = (values: Partial<IWasteMovement>) =>
    ({ id: 1, kind: "supply", supplyId: 7, name: "Fresas", type: "merma", quantity: -500, balance: null, unit: "g", reference: null, note: null, ...values }) as IWasteMovement;

test("una merma repartida en varios lotes se explica con el total", () => {
    const parts = [
        getMovement({ id: 1, quantity: -300, referenceType: "SUPPLY_WASTE", referenceId: "a" }),
        getMovement({ id: 2, quantity: -200, referenceType: "SUPPLY_WASTE", referenceId: "a" }),
        getMovement({ id: 3, quantity: -50, referenceType: "SUPPLY_WASTE", referenceId: "b" }),
    ];
    expect(getVoidExplanation(parts[0], parts)).toContain("(−500 g)");
    expect(getVoidExplanation(parts[2], parts)).toContain("(−50 g)");
    const old = getMovement({ quantity: -20 });
    expect(getVoidExplanation(old, [old, getMovement({ id: 2 })])).toContain("(−20 g)");
});

test("una preparación avisa que se deshace completa, también desde un ingrediente", () => {
    expect(getVoidExplanation(getMovement({ type: "produccion", referenceType: "SUPPLY_PRODUCTION" }), [])).toContain("preparación completa");
    expect(getVoidExplanation(getMovement({ type: "consumo", referenceType: "PRODUCT" }), [])).toContain("preparación completa");
    expect(getVoidExplanation(getMovement({ type: "produccion", referenceType: "PRODUCT_RECEIPT", quantity: 24, unit: "u" }), [])).toContain("(+24 u)");
});

test("el movimiento inverso no se lista", () => {
    expect(getOwnMovements([getMovement({}), getMovement({ id: 2, type: "ajuste", referenceType: "VOID" })])).toHaveLength(1);
});

test("solo un conteo de un insumo de la lista se cuenta otra vez", () => {
    const supplies = [{ id: 7 }];
    expect(getRecountSupply(getMovement({ type: "conteo" }), supplies)).toBe(supplies[0]);
    expect(getRecountSupply(getMovement({ type: "conteo", supplyId: 9 }), supplies)).toBeNull();
    expect(getRecountSupply(getMovement({ type: "conteo", referenceType: "LOT_ACTIVATION" }), supplies)).toBeNull();
    expect(getRecountSupply(getMovement({}), supplies)).toBeNull();
});

test("el conteo muestra lo contado y la merma lo que se restó", () => {
    const count = getMovement({ type: "conteo", quantity: -2, balance: 3, unit: "kg" });
    expect(`${getMovementLabel(count)} ${getMovementAmount(count)}`).toBe("Conteo 3 kg");
    expect(`${getMovementLabel(getMovement({}))} ${getMovementAmount(getMovement({}))}`).toBe("Se dañó −500 g");
});
