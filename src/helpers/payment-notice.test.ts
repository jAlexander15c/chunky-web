import { describe, expect, it } from "vitest";
import { getCashChange, getPaidNotice } from "./payment-notice";

describe("aviso de cobro", () => {
    it("conserva el vuelto y la cuenta que se cobró", () => {
        const change = getCashChange([{ method: "efectivo", amount: 22.6, received: 50 }]);
        expect(getPaidNotice("Mesa 1", change)).toBe("Mesa 1 cobrada · vuelto $27.40");
        expect(getPaidNotice("Mesa 1 · Ana", change)).toBe("Mesa 1 · Ana cobrada · vuelto $27.40");
    });
    it("suma el vuelto del efectivo por cada parte de un mixto", () => {
        expect(getCashChange([{ method: "efectivo", amount: 5.1, received: 10 }, { method: "efectivo", amount: 7.5, received: 10 }, { method: "tarjeta", amount: 10, received: 100 }])).toBe(7.4);
    });
    it("omite el vuelto con pago exacto, tarjeta o Yappy", () => {
        expect(getPaidNotice("Mesa 1", getCashChange([{ method: "efectivo", amount: 22.6, received: 22.6 }]))).toBe("Mesa 1 cobrada");
        expect(getPaidNotice("Mesa 1", getCashChange([{ method: "yappy", amount: 22.6, received: 50 }]))).toBe("Mesa 1 cobrada");
    });
});
