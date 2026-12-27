import { expect, test } from "vitest";
import { getDeliveryChangeMessage, getDeliveryChangeUrl, getEditedLabel, getQuoteChanges, getQuoteEditDraft, getQuoteEditErrors } from "./quote-edit";

const quote = {
    code: "CB-12", customerName: "Irene Ortega", customerPhone: "63001746", customerEmail: "irene@correo.com",
    desiredDate: "2026-12-30", note: "Letrero",
};
const draft = getQuoteEditDraft(quote);

test("sin cambios reales no se manda nada", () => {
    expect(getQuoteChanges(quote, draft)).toEqual({});
    expect(getQuoteChanges(quote, { ...draft, customerName: " Irene Ortega ", customerPhone: "6300-1746", customerEmail: "Irene@correo.com", note: "Letrero " })).toEqual({});
});

test("se manda solo lo que cambió y vaciar borra con null", () => {
    expect(getQuoteChanges(quote, { ...draft, desiredDate: "2026-12-31" })).toEqual({ desiredDate: "2026-12-31" });
    expect(getQuoteChanges(quote, { ...draft, customerPhone: "", customerEmail: " ", note: "" })).toEqual({ customerPhone: null, customerEmail: null, note: null });
});

test("valida como el registro manual, solo lo que cambió", () => {
    expect(getQuoteEditErrors({}, "2027-01-05")).toEqual({});
    expect(Object.keys(getQuoteEditErrors({ customerName: "I", customerPhone: "5300", customerEmail: "irene", desiredDate: "2026-12-25" }, "2026-12-26")))
        .toEqual(["customerName", "customerPhone", "customerEmail", "desiredDate"]);
    expect(getQuoteEditErrors({ customerPhone: null, customerEmail: null, desiredDate: "2026-12-26" }, "2026-12-26")).toEqual({});
    expect(getQuoteEditErrors({ desiredDate: "" }).desiredDate).toBe("Elige la fecha de entrega.");
    // Un dígito de más no se recorta en silencio
    expect(getQuoteEditErrors(getQuoteChanges(quote, { ...draft, customerPhone: "6300-17461" })).customerPhone).toBeTruthy();
});

test("el mensaje de WhatsApp lleva el nombre y la fecha nueva", () => {
    const message = getDeliveryChangeMessage(quote);
    expect(message).toBe("Hola Irene, te escribimos de Chunky Bites por tu cotización CB-12. La nueva fecha de entrega es el miércoles 30 de diciembre. ¿Te queda bien?");
    expect(getDeliveryChangeUrl(quote, "63001746")).toBe(`https://wa.me/50763001746?text=${encodeURIComponent(message)}`);
});

test("dice quién la editó y cuándo, en hora de Panamá", () => {
    expect(getEditedLabel("2026-12-26T16:25:00Z", "Valeria", new Date("2026-12-27T03:00:00Z"))).toMatch(/^Editada por Valeria · hoy, 11:25/);
    expect(getEditedLabel("2026-12-26T16:25:00Z", null, new Date("2026-12-27T13:00:00Z"))).toMatch(/^Editada · 26/);
});
