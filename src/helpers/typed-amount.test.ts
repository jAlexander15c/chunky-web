import { describe, expect, test } from "vitest";
import { cleanMoneyInput, parseTypedAmount } from "./typed-amount";

describe("cantidades escritas", () => {
    test("un campo vacío no vale cero", () => {
        expect(parseTypedAmount("")).toBeNaN();
        expect(parseTypedAmount("  ")).toBeNaN();
        expect(parseTypedAmount("0")).toBe(0);
        expect(parseTypedAmount("1,5")).toBe(1.5);
        expect(parseTypedAmount("dos")).toBeNaN();
    });

    test("el costo acepta números y decimales, no letras", () => {
        expect(cleanMoneyInput("1.25")).toBe("1.25");
        expect(cleanMoneyInput("$3,50d")).toBe("3,50");
        expect(cleanMoneyInput("abc")).toBe("");
    });
});
