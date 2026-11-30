import { describe, expect, it } from "vitest";

import { getPickerMatches, normalizeSearchText } from "./search-picker";

const options = [
    { id: 1, label: "Leche de avena", detail: "ml · insumo" },
    { id: 2, label: "Avena en hojuelas", detail: "g · insumo" },
    { id: 3, label: "Azúcar", detail: "g · insumo" },
    { id: 4, label: "Base avena-vainilla", detail: "g · elaborado" },
    { id: 5, label: "Harina", detail: "g · insumo" },
    { id: 6, label: "Hielo", detail: "u · insumo" },
    { id: 7, label: "Canela", detail: "g · insumo" },
    { id: 8, label: "Cacao", detail: "g · insumo" },
];

describe("normalizeSearchText", () => {
    it("quita tildes, mayúsculas y espacios de los lados", () => {
        expect(normalizeSearchText("  AZÚCAR Morena ")).toBe("azucar morena");
    });
});

describe("getPickerMatches", () => {
    it("sin búsqueda devuelve las primeras hasta el tope", () => {
        expect(getPickerMatches(options, "").map((option) => option.id)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(getPickerMatches(options, "   ", 3)).toHaveLength(3);
    });

    it("encuentra sin tildes y pone primero las que empiezan con lo escrito", () => {
        expect(getPickerMatches(options, "azucar").map((option) => option.id)).toEqual([3]);
        expect(getPickerMatches(options, "avena").map((option) => option.id)).toEqual([2, 1, 4]);
    });

    it("cada palabra tiene que aparecer, también en el detalle", () => {
        expect(getPickerMatches(options, "avena elaborado").map((option) => option.id)).toEqual([4]);
        expect(getPickerMatches(options, "avena chocolate")).toEqual([]);
    });

    it("respeta el tope aunque coincidan más", () => {
        expect(getPickerMatches(options, "insumo", 2)).toHaveLength(2);
    });
});
