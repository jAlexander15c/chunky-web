import { NETWORK_ERROR_MESSAGE } from "@/helpers/getHttp";
import { useRef, useState } from "react";
import { HttpError, addTicketCombo, addTicketLine, changeTicketLine, fetchTicket } from "@/helpers";
import type { ICartModifier, IComboChoice, IPublicCombo, ITicket } from "@/helpers";
import { applyTicketReply } from "@/helpers/ticket-closing";
import type { IItem } from "@/interfaces";
import { previewCombo, previewProduct, previewTicket } from "./ticket-preview";
import type { TicketEdit } from "./ticket-preview";

const saveEdit = (token: string, ticket: ITicket, edit: TicketEdit) => {
    if ("lineId" in edit) {
        const current = ticket.lines.find((line) => line.id === edit.lineId && !line.sentAt);
        if (!current) throw new HttpError(409, "La cuenta cambió. Revisa la cantidad.");
        return changeTicketLine(token, ticket.id, current.id, current.quantity + edit.delta);
    }
    const first = edit.lines[0];
    const choices = edit.lines.map((line) => ({
        variantId: line.variantId,
        modifierOptionIds: line.modifiers.map((one) => one.modifierOptionId),
    }));
    return first.combo
        ? addTicketCombo(token, ticket.id, { comboId: first.combo.comboId, choices, quantity: 1, note: first.note })
        : addTicketLine(token, ticket.id, { ...choices[0], quantity: 1, note: first.note });
};

/** `onPaid` avisa que la cuenta quedó cobrada y devuelve la que se abre después, o null para volver a las mesas. */
export const useTicketEdits = (
    token: string,
    onSessionExpired: () => void,
    setError: (message: string) => void,
    onPaid: (ticket: ITicket) => Promise<ITicket | null>
) => {
    const [confirmed, setTicket] = useState<ITicket | null>(null);
    const [edits, setEdits] = useState<TicketEdit[]>([]);
    const queue = useRef<TicketEdit[]>([]);
    const nextId = useRef(-1);
    const preview = confirmed && previewTicket(confirmed, edits);

    /** El único punto por donde entra una respuesta que cambia la cuenta. False: llegó cobrada y ya se cerró. */
    const applyTicket = (next: ITicket) => applyTicketReply(next, setTicket, async (paid) => {
        const following = await onPaid(paid);
        // Los toques que quedaban eran de la cuenta que se cerró
        queue.current = [];
        setEdits([]);
        setTicket(following);
    });

    // Se dibuja cada toque de inmediato. Una sola escritura en vuelo mantiene el orden de las respuestas.
    const enqueue = async (edit: TicketEdit) => {
        if (!confirmed) return;
        queue.current.push(edit);
        setEdits([...queue.current]);
        if (queue.current.length > 1) return;
        setError("");
        let current = confirmed;
        while (queue.current.length) {
            const first = queue.current[0];
            try {
                current = (await saveEdit(token, current, first)).ticket;
                if (!(await applyTicket(current))) return;
            } catch (error) {
                if (error instanceof HttpError && error.status === 401) {
                    queue.current = [];
                    setEdits([]);
                    onSessionExpired();
                    return;
                }
                if (error instanceof HttpError && error.status >= 400 && error.status < 500) {
                    const name = "lines" in first ? first.lines[0].combo?.comboName ?? first.lines[0].name : "Cantidad";
                    setError(name + " · " + error.message);
                } else {
                    // Si se perdió la respuesta, repetir el POST podría agregarlo dos veces.
                    try {
                        current = (await fetchTicket(token, current.id)).ticket;
                        if (!(await applyTicket(current))) return;
                        setError(error instanceof HttpError ? error.message : NETWORK_ERROR_MESSAGE);
                    } catch (reloadError) {
                        queue.current = [];
                        setTicket(null);
                        setEdits([]);
                        if (reloadError instanceof HttpError && reloadError.status === 401) onSessionExpired();
                        else setError("No pudimos confirmar los últimos cambios. Vuelve a abrir la cuenta para revisarla.");
                        return;
                    }
                }
            }
            queue.current.shift();
            setEdits([...queue.current]);
        }
    };

    const addProduct = (item: IItem, modifiers: ICartModifier[] = [], note: string | null = null) => {
        void enqueue({ lines: [previewProduct(nextId.current--, item, modifiers, note)] });
    };
    const addCombo = (combo: IPublicCombo, choices: IComboChoice[], note: string | null) => {
        const lines = previewCombo(nextId.current, combo, choices, note);
        nextId.current -= lines.length;
        void enqueue({ lines });
    };
    const changeQuantity = (lineId: number, quantity: number) => {
        const line = preview?.ticket.lines.find((one) => one.id === lineId);
        if (line && lineId > 0) void enqueue({ lineId, delta: quantity - line.quantity });
    };

    return {
        ticket: preview?.ticket ?? null, setTicket, applyTicket, addProduct, addCombo, changeQuantity,
        lastEdit: edits.at(-1), target: preview?.target, isSaving: edits.length > 0,
    };
};
