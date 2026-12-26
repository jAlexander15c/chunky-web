import { describe, expect, it, test } from "vitest";
import { HttpError, NetworkError } from "./getHttp";
import { createRequestIds, getRetrySafeError } from "./request-id";

describe("identificador de envío", () => {
    test("el mismo contenido conserva el suyo, aunque en medio se pruebe otro", () => {
        const getRequestId = createRequestIds();
        const first = getRequestId({ amount: 5, reason: "Hielo" });
        const other = getRequestId({ amount: 6, reason: "Hielo" });
        expect(other).not.toBe(first);
        expect(getRequestId({ amount: 5, reason: "Hielo" })).toBe(first);
    });
    test("otro diálogo empieza de nuevo: dos movimientos iguales a propósito son dos", () => {
        expect(createRequestIds()("igual")).not.toBe(createRequestIds()("igual"));
    });
    test("si el API respondió, manda su mensaje; si no respondió, explica qué hacer", () => {
        expect(getRetrySafeError(new HttpError(400, "No alcanza"))).toBe("No alcanza");
        expect(getRetrySafeError(new TypeError("Failed to fetch"))).toMatch(/no se repite/);
    });
});

describe("mensaje de reintento con requestId", () => {
    it("permite repetir el mismo contenido después de NetworkError", () => {
        expect(getRetrySafeError(new NetworkError())).toContain("Toca guardar otra vez sin cambiar nada: si ya estaba, no se repite");
    });
    it("conserva el mensaje de validación del servidor", () => {
        expect(getRetrySafeError(new HttpError(409, "Ese identificador ya se usó con otros conteos"))).toBe("Ese identificador ya se usó con otros conteos");
    });
});
