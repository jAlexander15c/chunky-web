import { describe, expect, it } from "vitest";
import { getPanamaDateKey, groupQuotesByDelivery, sortQuotesByDelivery } from "./quote-groups";

describe("entregas en Panamá", () => {
    it("usa el día local aunque en UTC ya sea mañana", () => {
        expect(getPanamaDateKey(new Date("2026-12-27T02:00:00Z"))).toBe("2026-12-26");
    });
    it("ordena antes de agrupar atrasadas, próximos 7 días, después y sin fecha", () => {
        const rows = [{ id: 3, desiredDate: "2026-12-28" }, { id: 5, desiredDate: "" }, { id: 6, desiredDate: "2027-01-02" }, { id: 2, desiredDate: "2026-12-27" }, { id: 4, desiredDate: "2026-12-25" }, { id: 1, desiredDate: "2026-12-26" }];
        expect(groupQuotesByDelivery(rows, new Date("2026-12-27T02:00:00Z")).map((group) => [group.label, group.quotes.map((quote) => quote.id)])).toEqual([
            ["Atrasadas", [4]], ["Próximos 7 días", [1, 2, 3]], ["Después", [6]], ["Sin fecha", [5]],
        ]);
        expect(rows[0].id).toBe(3);
    });
    it("cuenta siete días corridos con hoy y deja fechas inválidas al final", () => {
        expect(groupQuotesByDelivery([{ id: 1, desiredDate: "2026-12-27" }, { id: 2, desiredDate: "2027-01-03" }], new Date("2026-12-28T12:00:00Z")).map((group) => group.label)).toEqual(["Atrasadas", "Próximos 7 días"]);
        expect(sortQuotesByDelivery([{ id: 1, desiredDate: "mal" }, { id: 2, desiredDate: "2026-12-28" }]).map((quote) => quote.id)).toEqual([2, 1]);
    });
});
