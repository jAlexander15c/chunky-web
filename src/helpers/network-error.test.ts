import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpError, NetworkError, NETWORK_ERROR_MESSAGE, NETWORK_READ_ERROR_MESSAGE, getPublicErrorMessage, httpGet, httpPost } from "./getHttp";

afterEach(() => vi.unstubAllGlobals());

describe("errores de red", () => {
    it("explica la incertidumbre y pide revisar antes de repetir", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        await expect(httpPost("/test", {})).rejects.toBeInstanceOf(NetworkError);
        await expect(httpPost("/test", {})).rejects.toThrow(NETWORK_ERROR_MESSAGE);
    });
    it("en lecturas pide revisar el Wi-Fi sin hablar de un guardado", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        await expect(httpGet("/test")).rejects.toThrow(NETWORK_READ_ERROR_MESSAGE);
        expect(NETWORK_READ_ERROR_MESSAGE).not.toContain("guardó");
    });
    it("usa el texto de lectura si el cuerpo del GET se interrumpe", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ "content-type": "application/json" }), json: () => Promise.reject(new TypeError("Body interrupted")) }));
        await expect(httpGet("/test")).rejects.toThrow(NETWORK_READ_ERROR_MESSAGE);
    });
    it.each([
        "No pudimos iniciar el pago con Yappy. Intenta de nuevo o elige pagar al recibir.",
        "No pudimos abrir el pago con tarjeta. Intenta de nuevo o paga con Yappy.",
        "No pudimos guardar tu pedido. Revisa tu conexión e intenta de nuevo.",
        "No pudimos enviar tu cotización. Revisa tu conexión e inténtalo otra vez.",
        "No pudimos entrar con Face ID. Usa tu PIN.",
    ])("la web pública conserva su texto propio: %s", async (fallback) => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        const error = await httpPost("/test", {}).catch((reason: unknown) => reason);
        expect(getPublicErrorMessage(error, fallback)).toBe(fallback);
        expect(getPublicErrorMessage(new NetworkError("GET"), fallback)).toBe(fallback);
    });
    it("solo muestra mensajes públicos del servidor para respuestas 4xx", () => {
        expect(getPublicErrorMessage(new HttpError(409, "Revisa tu total"), "Texto propio")).toBe("Revisa tu total");
        expect(getPublicErrorMessage(new HttpError(500, "Detalle del servidor"), "Texto propio")).toBe("Texto propio");
    });
    it.each([400, 409, 500])("preserva el mensaje del servidor con %s", async (status) => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Revisa el monto" }), { status })));
        await expect(httpPost("/test", {})).rejects.toMatchObject({ status, message: "Revisa el monto" });
        try { await httpPost("/test", {}); } catch (error) { expect(error).toBeInstanceOf(HttpError); expect(error).not.toBeInstanceOf(NetworkError); }
    });
    it("no anuncia desconexión al cancelar una consulta", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("Cancelada", "AbortError")));
        await expect(httpPost("/test", {})).rejects.toMatchObject({ name: "AbortError" });
    });
    it("reconoce un corte al leer el cuerpo de una respuesta exitosa", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.reject(new TypeError("Body interrupted")) }));
        await expect(httpPost("/test", {})).rejects.toBeInstanceOf(NetworkError);
    });
});
