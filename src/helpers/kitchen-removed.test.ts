import { expect, test } from "vitest";
import { getActiveKitchenLines, getKitchenLineLeft } from "./kitchen";

test("por preparar queda la cantidad enviada menos lo quitado", () => {
    expect(getKitchenLineLeft({ quantity: 3 })).toBe(3);
    expect(getKitchenLineLeft({ quantity: 3, removedQuantity: 1 })).toBe(2);
    expect(getKitchenLineLeft({ quantity: 1.3, removedQuantity: 0.1 })).toBe(1.2);
    expect(getKitchenLineLeft({ quantity: 1, removedQuantity: 2 })).toBe(0);
});

test("lo quitado completo no se lista como por preparar", () => {
    const lines = [{ name: "Matcha", quantity: 3, removedQuantity: 1 }, { name: "Croissant", quantity: 1, removedQuantity: 1 }];
    expect(getActiveKitchenLines(lines)).toEqual([{ name: "Matcha", quantity: 2, removedQuantity: 1 }]);
});
