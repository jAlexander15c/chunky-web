import { describe, expect, it } from "vitest";
import type { ISupplyStatus } from "./admin";
import { canUseInRecipe } from "./inventory";

describe("Ingredientes", () => {
    it("respeta el origen incluso cuando todos figuran como alimentos", () => {
        const food = { category: "alimento", unit: "u", inventoryType: "RAW_MATERIAL" } as ISupplyStatus;
        expect(canUseInRecipe({ ...food, name: "Apple Pie", canUseInRecipe: false })).toBe(false);
        expect(canUseInRecipe({ ...food, name: "Banana Bread", inventoryType: "PREPARED_PRODUCT" })).toBe(false);
        expect(canUseInRecipe({ ...food, name: "Vaso", inventoryType: "PACKAGED_ITEM", canUseInRecipe: true })).toBe(true);
        expect(canUseInRecipe({ ...food, inventoryType: "INTERMEDIATE", preparationMode: "MADE_TO_ORDER" })).toBe(true);
    });
});
