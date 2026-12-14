import { describe, expect, test } from "vitest";

import type { ISupplyStatus, ISupplySubcategory } from "@/helpers/admin";
import { countSuppliesByType, filterSuppliesByType, getGroupedPage, groupSuppliesByType } from "./supply-types";

const makeSupply = (id: number, name: string, subcategoryId: number | null, subcategoryName: string | null = null) =>
    ({ id, name, category: "alimento", subcategoryId, subcategoryName }) as ISupplyStatus;

const makeType = (id: number, name: string, position: number): ISupplySubcategory => ({ id, category: "alimento", name, position, supplyCount: 0 });

const types = [makeType(2, "Lácteos", 0), makeType(1, "Secos", 1)];

const supplies = [
    makeSupply(1, "Sal", null),
    makeSupply(2, "Harina", 1, "Secos"),
    makeSupply(3, "Leche", 2, "Lácteos"),
    makeSupply(4, "Crema", 2, "Lácteos"),
    makeSupply(5, "Azúcar", 1, "Secos"),
];

describe("countSuppliesByType", () => {
    test("cuenta por tipo y los que no tienen", () => {
        const counts = countSuppliesByType(supplies);
        expect(counts.byId.get(2)).toBe(2);
        expect(counts.byId.get(1)).toBe(2);
        expect(counts.none).toBe(1);
    });
});

describe("filterSuppliesByType", () => {
    test("todos, uno y sin tipo", () => {
        expect(filterSuppliesByType(supplies, "todos")).toHaveLength(5);
        expect(filterSuppliesByType(supplies, 2).map((supply) => supply.name)).toEqual(["Leche", "Crema"]);
        expect(filterSuppliesByType(supplies, "sin-tipo").map((supply) => supply.name)).toEqual(["Sal"]);
    });
});

describe("groupSuppliesByType", () => {
    test("sigue el orden del API, conserva el orden de adentro y deja Sin tipo al final", () => {
        const groups = groupSuppliesByType(supplies, types);
        expect(groups.map((group) => group.label)).toEqual(["Lácteos", "Secos", "Sin tipo"]);
        expect(groups[0].supplies.map((supply) => supply.name)).toEqual(["Leche", "Crema"]);
    });

    test("sin lista de tipos ordena los grupos por nombre", () => {
        const groups = groupSuppliesByType(supplies, []);
        expect(groups.map((group) => group.label)).toEqual(["Lácteos", "Secos", "Sin tipo"]);
    });
});

describe("getGroupedPage", () => {
    const groups = groupSuppliesByType(supplies, types);

    test("repite el encabezado de un grupo que sigue en la otra página", () => {
        const first = getGroupedPage(groups, 1, 3);
        expect(first.map((group) => [group.label, group.supplies.length, group.total])).toEqual([
            ["Lácteos", 2, 2],
            ["Secos", 1, 2],
        ]);
        const second = getGroupedPage(groups, 2, 3);
        expect(second.map((group) => [group.label, group.supplies.length, group.total])).toEqual([
            ["Secos", 1, 2],
            ["Sin tipo", 1, 1],
        ]);
    });

    test("una página fuera de rango queda vacía", () => {
        expect(getGroupedPage(groups, 5, 3)).toEqual([]);
    });
});
