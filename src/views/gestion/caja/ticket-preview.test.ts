import { expect, test } from "vitest";
import type { IItem } from "@/interfaces";
import type { IPublicCombo } from "@/helpers/combos";
import type { ITicket, ITicketLine } from "@/helpers/gestion";
import { previewCombo, previewProduct, previewTicket } from "./ticket-preview";

const item = (name: string, price: number) => ({
    item_name: name, variants: [{ variant_id: name, default_price: price, stores: [] }],
}) as unknown as IItem;
const coffee = item("Café", 3);
const extra = { modifierId: "leche", modifierOptionId: "avena", name: "Leche", option: "Avena", price: 0.5 };
const shot = { ...extra, modifierOptionId: "shot", price: 1 };
const getTicket = (lines: ITicketLine[]) => ({ id: 1, lines, paidAmount: 1 }) as ITicket;
const add = (id: number) => ({ lines: [previewProduct(id, coffee, [], null)] });

test("cada toque aparece antes de recibir la respuesta y se descuenta de la cola una sola vez", () => {
    const initial = getTicket([]);
    const taps = [add(-1), add(-2), add(-3)];
    const projected = previewTicket(initial, taps);
    expect(initial.lines).toEqual([]);
    expect(projected.ticket.lines).toHaveLength(1);
    expect(projected.ticket.lines[0].quantity).toBe(3);
    expect(projected.ticket.total).toBe(9);
    const confirmed = getTicket(add(8).lines);
    expect(previewTicket(confirmed, taps.slice(1)).ticket.total).toBe(9);
    // El segundo fue rechazado, el tercero sigue pendiente.
    expect(previewTicket(confirmed, taps.slice(2)).ticket.total).toBe(6);
    expect(previewTicket(confirmed, []).ticket).toBe(confirmed);
});

test("respeta notas, opciones repetidas y líneas enviadas, sin mezclar otra ronda", () => {
    const sent = { ...add(3).lines[0], sentAt: "ayer" };
    const edits = [add(-1), ...[[shot, extra], [extra, shot], [shot, extra, shot]].map((options, i) => ({
        lines: [previewProduct(-2 - i, coffee, options, null)],
    })), { lines: [previewProduct(-5, coffee, [], "Sin hielo")] }];
    const { ticket } = previewTicket(getTicket([sent]), edits);
    expect(ticket.lines.map((line) => line.quantity)).toEqual([1, 1, 2, 1, 1]);
    expect(ticket.lines[0]).toBe(sent);
    expect(ticket.total).toBe(23.5);
});

test("la cantidad parte del último valor confirmado y conserva los descuentos y pagos del servidor", () => {
    const initial = getTicket([{ ...add(8).lines[0], quantity: 2, discount: 3, freeQuantity: 1 }]);
    const { ticket } = previewTicket(initial, [{ lineId: 8, delta: 1 }, { lineId: 8, delta: 1 }]);
    expect(ticket).toMatchObject({ subtotal: 12, discount: 3, total: 9, paidAmount: 1 });
    expect(initial.lines[0].quantity).toBe(2);
    expect(previewTicket(initial, [{ lineId: 8, delta: -2 }]).ticket.lines).toEqual([]);
});

test("el combo suma sus extras una vez, se mantiene separado del café suelto y se cambia en grupo", () => {
    const combo = { id: 3, name: "Merienda", discountPercent: 10, slots: [{}, {}] } as IPublicCombo;
    const lines = previewCombo(-1, combo, [{ item: coffee, modifiers: [extra] }, { item: item("Galleta", 2), modifiers: [] }], "Para llevar");
    const { ticket } = previewTicket(getTicket(add(1).lines), [{ lines }]);
    expect(ticket.total).toBe(8);
    expect(ticket.lines.map((line) => line.note)).toEqual([null, "Para llevar", null]);
    expect(previewTicket(ticket, [{ lineId: -1, delta: 1 }]).ticket.total).toBe(13);
});
