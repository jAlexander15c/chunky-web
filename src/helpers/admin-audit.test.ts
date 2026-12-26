import { describe, expect, it } from "vitest";
import { getFilteredShifts, getMarginRows, getShiftReconciliation } from "./admin-audit";
import type { IShiftRow } from "./admin";
import type { IAnalyticsMargin } from "@/interfaces";

const getShift = (changes: Partial<IShiftRow> = {}): IShiftRow => ({ id: 1, openedByName: "Ana", openedAt: "2026-12-19T13:00:00Z", startingCash: 50, closedByName: "Ana", closedAt: "2026-12-20T01:00:00Z", expectedCash: 326, countedCash: 325, difference: -1, salesCash: 286, salesCard: 0, salesYappy: 0, ...changes });
const getMargin = (key: string, name: string, margin: number | null, unitCost: number | null): IAnalyticsMargin => ({ key, name, margin, unitCost, units: 2, net: 10 });

describe("arqueo del cierre", () => {
    it("reconcilia fondo, efectivo, efectivo web y movimientos en centavos", () => {
        const result = getShiftReconciliation({ startingCash: 50, salesCash: 286, webCash: 2.1, movements: [{ id: 1, type: "entrada", amount: .2, reason: "Cambio", actorName: "Ana", createdAt: "" }, { id: 2, type: "salida", amount: 10.3, reason: "Taxi", actorName: "Ana", createdAt: "" }], expectedCash: 328, expected: 328 });
        expect(result).toMatchObject({ cashIn: 20, cashOut: 1030, cash: 28810, calculated: 32800, saved: 32800, isMatching: true });
    });
    it("conserva lo guardado cuando el detalle actual difiere, sin ajuste inventado", () => {
        expect(getShiftReconciliation({ startingCash: 50, salesCash: 286, movements: [], expectedCash: 326, expected: 336 })).toMatchObject({ calculated: 33600, saved: 32600, isMatching: false });
    });
    it("no vuelve a descontar los reembolsos excluidos del efectivo por el API", () => {
        expect(getShiftReconciliation({ startingCash: .1, salesCash: .2, movements: [], expectedCash: null, expected: .3 })).toMatchObject({ calculated: 30, saved: 30, isMatching: true });
    });
});

describe("margen", () => {
    const rows = [getMargin("1", "Café", 50, 2), getMargin("2", "Té", null, null), getMargin("3", "Brownie", -10, 6), getMargin("4", "Agua", 100, 0)];
    it("ordena de menor a mayor y separa los que no tienen costo, conservando costo cero", () => {
        const result = getMarginRows(rows, "");
        expect(result.costed.map(row => row.key)).toEqual(["3", "1", "4"]);
        expect(result.uncosted.map(row => row.key)).toEqual(["2"]);
        expect(rows[0].key).toBe("1");
    });
    it("busca sin tildes, sin distinguir mayúsculas y con espacios exteriores", () => {
        expect(getMarginRows(rows, " CAFE ").costed.map(row => row.key)).toEqual(["1"]);
        expect(getMarginRows(rows, "TE").uncosted.map(row => row.key)).toEqual(["2"]);
    });
});

describe("filtro de cierres", () => {
    const rows = [getShift(), getShift({ id: 2, difference: 0 }), getShift({ id: 3, difference: null, closedAt: null }), getShift({ id: 4, difference: .01, closedAt: "2026-12-20T06:00:00Z" })];
    it("incluye diferencias de un centavo y excluye ceros y turnos sin cerrar", () => expect(getFilteredShifts(rows, true, "").map(row => row.id)).toEqual([1, 4]));
    it("usa la fecha civil de Panamá y combina ambos filtros", () => expect(getFilteredShifts(rows, true, "2026-12-19").map(row => row.id)).toEqual([1]));
    it("limpiar filtros conserva todas las filas y una fecha sin coincidencias queda vacía", () => {
        expect(getFilteredShifts(rows, false, "")).toHaveLength(4);
        expect(getFilteredShifts(rows, false, "2026-11-01")).toEqual([]);
    });
});
