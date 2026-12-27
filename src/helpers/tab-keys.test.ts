import { describe, expect, it } from "vitest";

import { getNextTabIndex } from "./tab-keys";

describe("getNextTabIndex", () => {
    it("da la vuelta en los extremos", () => {
        expect(getNextTabIndex("ArrowRight", 2, 3)).toBe(0);
        expect(getNextTabIndex("ArrowLeft", 0, 3)).toBe(2);
    });

    it("Inicio y Fin van a los extremos y las demás teclas no hacen nada", () => {
        expect(getNextTabIndex("Home", 1, 3)).toBe(0);
        expect(getNextTabIndex("End", 1, 3)).toBe(2);
        expect(getNextTabIndex("Enter", 1, 3)).toBeNull();
    });
});
