import { getTicketLineSubtotal } from "@/helpers/gestion";
import type { ITicket, ITicketLine } from "@/helpers/gestion";
import { getComboPricing, getItemPrice } from "@/helpers/order";
import type { ICartModifier } from "@/helpers/modifiers";
import type { IComboChoice, IPublicCombo } from "@/helpers/combos";
import type { IItem } from "@/interfaces";

export type TicketEdit = { lines: ITicketLine[] } | { lineId: number; delta: number };

export const previewProduct = (id: number, item: IItem, modifiers: ICartModifier[], note: string | null): ITicketLine => ({
    id, variantId: item.variants[0].variant_id, name: item.item_name, quantity: 1,
    unitPrice: getItemPrice(item), modifiers, note, sentAt: null, addedByName: "",
    discount: 0, freeQuantity: 0, promoName: null, promoLabel: null,
});

export const previewCombo = (id: number, combo: IPublicCombo, choices: IComboChoice[], note: string | null) => {
    const { total } = getComboPricing(combo, choices, new Map());
    return choices.map(({ item, modifiers }, index) => ({
        ...previewProduct(id - index, item, modifiers, index === 0 ? note : null),
        // La fila muestra el precio del grupo una sola vez. El reparto definitivo lo hace Caja.
        unitPrice: index === 0 ? total : 0,
        combo: { comboId: combo.id, comboName: combo.name, groupKey: String(id), comboPrice: total },
    }));
};

const optionKey = (line: ITicketLine) => line.modifiers.map((one) => one.modifierOptionId).sort().join(",");

const applyEdit = (lines: ITicketLine[], edit: TicketEdit) => {
    if ("lines" in edit) {
        const added = edit.lines[0];
        const match = !added.combo && lines.find((line) =>
            !line.sentAt && !line.combo && line.variantId === added.variantId &&
            line.note === added.note && optionKey(line) === optionKey(added));
        if (!match) return { lines: [...lines, ...edit.lines], target: added.id };
        return { lines: lines.map((line) => line === match ? { ...line, quantity: line.quantity + 1 } : line), target: match.id };
    }
    const source = lines.find((line) => line.id === edit.lineId && !line.sentAt);
    if (!source) return { lines, target: null };
    const quantity = source.quantity + edit.delta;
    const next = lines.flatMap((line) => {
        if (line !== source && (!source.combo || line.combo?.groupKey !== source.combo.groupKey)) return [line];
        if (quantity <= 0) return [];
        return [{ ...line, quantity, freeQuantity: Math.min(line.freeQuantity, quantity),
            discount: Math.min(line.discount, getTicketLineSubtotal({ ...line, quantity })) }];
    });
    return { lines: next, target: quantity > 0 ? source.id : null };
};

// Sobre la última respuesta se vuelven a aplicar solo los toques que faltan por confirmar.
export const previewTicket = (ticket: ITicket, edits: TicketEdit[]) => {
    if (!edits.length) return { ticket, target: null };
    let result: { lines: ITicketLine[]; target: number | null } = { lines: ticket.lines, target: null };
    for (const edit of edits) result = applyEdit(result.lines, edit);
    const subtotal = result.lines.reduce((sum, line) => sum + Math.round(getTicketLineSubtotal(line) * 100), 0) / 100;
    const discount = result.lines.reduce((sum, line) => sum + Math.round(line.discount * 100), 0) / 100;
    const total = Math.round((subtotal - discount) * 100) / 100;
    return { ticket: { ...ticket, lines: result.lines, subtotal, discount, total }, target: result.target };
};
