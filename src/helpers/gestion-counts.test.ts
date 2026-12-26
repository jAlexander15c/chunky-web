import { describe, expect, it } from "vitest";
import type { ISupplyStatus } from "./admin";
import { buildGestionCounts } from "./gestion-counts";
import { createRequestIds } from "./request-id";

const supplies = [
    { id: 1, name: "Leche", unit: "ml", purchaseUnit: "cartón", purchaseSize: 1000, contentUnit: "ml" },
    { id: 2, name: "Azúcar", unit: "g", purchaseUnit: null, purchaseSize: null },
] as ISupplyStatus[];

describe("conteo corrido", () => {
    it("omite vacíos y guarda cero explícito", () => {
        expect(buildGestionCounts(supplies, { 1: { whole: "", loose: "" }, 2: { whole: "", loose: "0" } })).toEqual([{ supplyId: 2, counted: 0 }]);
    });
    it("convierte enteros y sueltos a unidad base", () => {
        expect(buildGestionCounts(supplies, { 1: { whole: "6", loose: "250,5" } })).toEqual([{ supplyId: 1, counted: 6250.5 }]);
    });
    it.each(["-1", "abc", "0.5"])("rechaza presentaciones inválidas: %s", (whole) => {
        expect(() => buildGestionCounts(supplies, { 1: { whole, loose: "" } })).toThrow("Leche");
    });
    it("mantiene el id al reintentar y lo cambia con el contenido", () => {
        const getId = createRequestIds();
        const content = buildGestionCounts(supplies, { 1: { whole: "6", loose: "" } });
        expect(getId(content)).toBe(getId([...content]));
        expect(getId(content)).not.toBe(getId([{ supplyId: 1, counted: 6001 }]));
    });
});
