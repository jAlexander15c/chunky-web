import { describe, expect, it } from "vitest";
import {
    countDiscontinued,
    formatDiscontinuedSince,
    getDiscontinuedOnly,
    getInUse,
    getPickLabel,
    getPickable,
    getRecipesNotice,
    sortDiscontinuedLast,
} from "./discontinued";
import type { IDiscontinuable } from "./discontinued";

interface IRow extends IDiscontinuable {
    id: number;
}

const on: IRow = { id: 1 };
const off: IRow = { id: 2, discontinuedAt: "2026-12-02T15:00:00.000Z" };
const missing: IRow = { id: 3, discontinuedAt: null };

describe("descontinuados", () => {
    it("separa y cuenta", () => {
        expect(getInUse([off, on, missing])).toEqual([on, missing]);
        expect(getDiscontinuedOnly([off, on, missing])).toEqual([off]);
        expect(countDiscontinued([off, on, missing])).toBe(1);
    });

    it("manda los descontinuados al final sin reordenar el resto", () => {
        expect(sortDiscontinuedLast([off, on, missing]).map((item) => item.id)).toEqual([1, 3, 2]);
    });

    it("escribe la fecha con el día de Panamá", () => {
        expect(formatDiscontinuedSince("2026-12-02T15:00:00.000Z")).toBe("desde el 2 de dic.");
        // 03:00 UTC del día 3 todavía es el día 2 en Panamá
        expect(formatDiscontinuedSince("2026-12-03T03:00:00.000Z")).toBe("desde el 2 de dic.");
        expect(formatDiscontinuedSince(null)).toBe("");
        expect(formatDiscontinuedSince("nada")).toBe("");
    });

    it("el selector ofrece lo que se usa y lo descontinuado que ya estaba elegido", () => {
        expect(getPickable([on, off], () => false)).toEqual([on]);
        expect(getPickable([on, off], (item) => item.id === 2)).toEqual([on, off]);
        expect(getPickLabel("Harina", off)).toBe("Harina (ya no se usa)");
        expect(getPickLabel("Harina", on)).toBe("Harina");
        expect(getPickLabel("Torta", off, "ya no se prepara")).toBe("Torta (ya no se prepara)");
    });

    it("arma el aviso de recetas", () => {
        const recipe = (name: string) => ({ id: name, name, kind: "producto" as const });
        expect(getRecipesNotice([])).toBeNull();
        expect(getRecipesNotice([recipe("Torta")])).toContain('Lo usa la receta de "Torta". ');
        expect(getRecipesNotice([recipe("Torta"), recipe("Pan")])).toContain('"Torta" (y 1 más)');
        expect(getRecipesNotice([recipe("Torta"), recipe("Pan"), recipe("Flan")])).toContain("(y 2 más)");
    });
});
