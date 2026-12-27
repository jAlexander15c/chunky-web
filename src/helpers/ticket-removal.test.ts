import { expect, test } from "vitest";
import { HttpError, NetworkError } from "./getHttp";
import type { ITicket, ITicketLine } from "./gestion";
import { createRequestIds } from "./request-id";
import { REMOVAL_OTHER, getRemovalContent, getRemovalReason, isUncertainFailure, willCloseAfterRemoval } from "./ticket-removal";

const getLine = (values: Partial<ITicketLine>) =>
    ({ id: 1, name: "Matcha", quantity: 1, unitPrice: 3.5, modifiers: [], discount: 0, sentAt: "2026-12-26T15:00:00Z", combo: null, ...values }) as ITicketLine;
const getTicket = (lines: ITicketLine[], total: number, paidAmount: number) =>
    ({ lines, total, paidAmount, payments: paidAmount ? [{ method: "efectivo", amount: paidAmount }] : null }) as ITicket;

test("sin motivo válido no hay motivo", () => {
    expect(getRemovalReason("", "")).toBe("");
    expect(getRemovalReason("No hay", "")).toBe("No hay");
    expect(getRemovalReason(REMOVAL_OTHER, " x ")).toBe("");
    expect(getRemovalReason(REMOVAL_OTHER, " Se cayó ")).toBe("Se cayó");
    expect(getRemovalReason(REMOVAL_OTHER, "a".repeat(141))).toBe("");
});

test("el reintento conserva el requestId y otra cantidad o motivo sacan uno nuevo", () => {
    const getRequestId = createRequestIds();
    const line = getLine({ quantity: 3 });
    const first = getRequestId(getRemovalContent(line, 1, "No hay"));
    expect(getRequestId(getRemovalContent(line, 1, "No hay"))).toBe(first);
    expect(getRequestId(getRemovalContent(line, 2, "No hay"))).not.toBe(first);
    expect(getRequestId(getRemovalContent(line, 1, "Se marcó por error"))).not.toBe(first);
});

test("un combo y lo que va por peso se quitan sin cantidad", () => {
    expect(getRemovalContent(getLine({ quantity: 3 }), 2, "No hay")).toEqual({ reason: "No hay", quantity: 2 });
    expect(getRemovalContent(getLine({ quantity: 1.5 }), 1, "No hay")).toEqual({ reason: "No hay" });
    const combo = { comboId: 1, comboName: "Tarde", groupKey: "a", comboPrice: 5 };
    expect(getRemovalContent(getLine({ quantity: 2, combo }), 1, "No hay")).toEqual({ reason: "No hay" });
});

test("solo una respuesta clara del API permite cambiar los datos", () => {
    expect(isUncertainFailure(new NetworkError())).toBe(true);
    expect(isUncertainFailure(new HttpError(502, "x"))).toBe(true);
    expect(isUncertainFailure(new SyntaxError("x"))).toBe(true);
    expect(isUncertainFailure(new HttpError(409, "x"))).toBe(false);
});

test("avisa cuando lo que queda ya está pagado", () => {
    const matcha = getLine({ quantity: 3 });
    const croissant = getLine({ id: 2, unitPrice: 4 });
    const ticket = getTicket([matcha, croissant], 14.5, 11);
    expect(willCloseAfterRemoval(ticket, 1, 1)).toBe(true);
    expect(willCloseAfterRemoval(ticket, 1, 2)).toBe(false);
    expect(willCloseAfterRemoval(getTicket([matcha, croissant], 14.5, 4), 1)).toBe(true);
    expect(willCloseAfterRemoval(getTicket([matcha, croissant], 14.5, 0), 1, 1)).toBe(false);
    expect(willCloseAfterRemoval(getTicket([matcha, { ...croissant, sentAt: null }], 14.5, 11), 1, 1)).toBe(false);
});

test("un combo cuenta con todas sus partes y vaciar la cuenta no la cierra", () => {
    const combo = { comboId: 1, comboName: "Tarde", groupKey: "a", comboPrice: 6 };
    const parts = [getLine({ id: 1, unitPrice: 4, combo }), getLine({ id: 2, unitPrice: 2, combo })];
    expect(willCloseAfterRemoval(getTicket([...parts, getLine({ id: 3, unitPrice: 5 })], 11, 5), 1)).toBe(true);
    expect(willCloseAfterRemoval(getTicket(parts, 6, 6), 1)).toBe(false);
});
