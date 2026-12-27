import { useLayoutEffect, useRef } from "react";
import type { TicketEdit } from "./ticket-preview";
import { AnimatePresence } from "motion/react";

import { LiveItem } from "@/components";
import { formatCash, formatModifierOptions, formatQuantity } from "@/helpers";
import type { ITicketLine, ITicketRemovedLine } from "@/helpers";
import { TicketLinePricing } from "../ticket-pricing";
import { ComboTicketRow } from "./combo-ticket-row";
import { getTicketRows } from "./helpers";
import { RemovedLines } from "./removed-lines";

interface ITicketLinesProps {
    lines: ITicketLine[];
    pending: ITicketLine[];
    sent: ITicketLine[];
    removed?: ITicketRemovedLine[];
    isDelivered: boolean;
    isLocked: boolean;
    isWorking: boolean;
    target?: number | null;
    lastEdit?: TicketEdit;
    tableNumber: number | null;
    onChangeQuantity: (lineId: number, quantity: number) => void;
    onMove: (line: ITicketLine) => void;
    /** Quitar lo ya enviado. Sin él (API anterior) no se ofrece. */
    onRemove?: (line: ITicketLine) => void;
    onNote: (line: ITicketLine) => void;
}

/** Lo que lleva la cuenta: primero lo que falta enviar a cocina, luego lo ya enviado. */
export const TicketLines = ({ lines, pending, sent, removed, isDelivered, tableNumber, isLocked, isWorking, target, lastEdit, onChangeQuantity, onMove, onRemove, onNote }: ITicketLinesProps) => {
    const touched = useRef<HTMLElement>(null);
    useLayoutEffect(() => {
        const row = touched.current;
        if (!row || !lastEdit) return;
        const list = row.closest(".ges-ticket__list");
        if (list && list.scrollHeight > list.clientHeight) {
            const bounds = list.getBoundingClientRect();
            const rect = row.getBoundingClientRect();
            if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom - bounds.bottom;
            else if (rect.top < bounds.top) list.scrollTop -= bounds.top - rect.top;
        }
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        row.animate?.([
            { backgroundColor: "var(--sky)", translate: "-5px 0" },
            { backgroundColor: "transparent", translate: "0 0" },
        ], { duration: 360, easing: "ease-out" });
    }, [lastEdit]);

    // El ID local cambia al guardar. Mantener la misma fila evita animar dos veces el mismo toque.
    const occurrences = new Map<string, number>();
    const rowKey = (parts: ITicketLine[]) => {
        const key = JSON.stringify(parts.map((line) => [line.combo?.comboId, line.variantId, line.note,
            line.modifiers.map((option) => option.modifierOptionId).sort()]));
        const index = occurrences.get(key) ?? 0;
        occurrences.set(key, index + 1);
        return key + index;
    };

    return (
        <div className="ges-ticket__list">
            {lines.length === 0 ? (
                <p className="ges-empty">Toca un producto para agregarlo.</p>
            ) : (
                <>
                    {pending.length > 0 ? (
                        <>
                            <p className="ges-grp is-pend">Por enviar a cocina</p>
                            {/* Lo que se toca entra a la cuenta; al enviar a cocina pasa al grupo de abajo */}
                            <AnimatePresence initial={false} mode="popLayout">
                            {getTicketRows(pending).map((row) => {
                                if ("lines" in row) {
                                    return (
                                        <LiveItem key={rowKey(row.lines)} ref={row.lines[0].id === target ? touched : null} surface="ops">
                                        <ComboTicketRow
                                            combo={row.combo}
                                            lines={row.lines}
                                            isSent={false}
                                            isLocked={isLocked}
                                            isWorking={isWorking}
                                            canMove={tableNumber !== null}
                                            onQuantity={(quantity) => onChangeQuantity(row.lines[0].id, quantity)}
                                            onMove={() => onMove({ ...row.lines[0], name: `Combo ${row.combo.comboName}` })}
                                            onNote={onNote}
                                        />
                                        </LiveItem>
                                    );
                                }
                                const { line } = row;
                                return (
                                <LiveItem surface="ops" className="ges-tl" key={rowKey([line])} ref={line.id === target ? touched : null}>
                                    <TicketLinePricing line={line} />
                                    <small>
                                        <button
                                            type="button"
                                            aria-label={`Quitar uno de ${line.name}`}
                                            disabled={isWorking || line.id < 0}
                                            onClick={() => onChangeQuantity(line.id, line.quantity - 1)}
                                        >
                                            −
                                        </button>
                                        <em>{formatQuantity(line.quantity)}</em>
                                        <button
                                            type="button"
                                            aria-label={`Agregar uno de ${line.name}`}
                                            disabled={isWorking || line.id < 0}
                                            onClick={() => onChangeQuantity(line.id, line.quantity + 1)}
                                        >
                                            +
                                        </button>
                                        {line.modifiers.length > 0
                                            ? formatModifierOptions(line.modifiers)
                                            : `× ${formatCash(line.unitPrice)}`}
                                        <span className="ges-tl__acts">
                                            <button
                                                type="button"
                                                className={`ges-tl__move${line.note ? " has-note" : ""}`}
                                                disabled={isLocked}
                                            onClick={() => onNote(line)}
                                            >
                                                Nota
                                            </button>
                                            {tableNumber !== null ? (
                                                <button type="button" className="ges-tl__move" disabled={isLocked} onClick={() => onMove(line)}>
                                                    Pasar a…
                                                </button>
                                            ) : null}
                                        </span>
                                    </small>
                                    {line.note ? <p className="ges-tl__note">{line.note}</p> : null}
                                </LiveItem>
                                );
                            })}
                            </AnimatePresence>
                        </>
                    ) : null}

                    {sent.length > 0 ? (
                        <>
                            <p className="ges-grp">{isDelivered ? "Entregado · pendiente de pago" : "Ya está en cocina"}</p>
                            <AnimatePresence initial={false} mode="popLayout">
                            {getTicketRows(sent).map((row) => {
                                if ("lines" in row) {
                                    return (
                                        <LiveItem key={row.combo.groupKey} surface="ops">
                                        <ComboTicketRow
                                            combo={row.combo}
                                            lines={row.lines}
                                            isSent
                                            isLocked={isLocked}
                                            canMove={tableNumber !== null}
                                            onQuantity={() => undefined}
                                            onMove={() => onMove({ ...row.lines[0], name: `Combo ${row.combo.comboName}` })}
                                            onRemove={onRemove ? () => onRemove({ ...row.lines[0], name: `Combo ${row.combo.comboName}` }) : undefined}
                                            onNote={onNote}
                                        />
                                        </LiveItem>
                                    );
                                }
                                const { line } = row;
                                return (
                                <LiveItem surface="ops" className="ges-tl is-sent" key={line.id}>
                                    <TicketLinePricing line={line} />
                                    <small>
                                        <em>{formatQuantity(line.quantity)}</em> × {formatCash(line.unitPrice)}
                                        {line.modifiers.length > 0 ? ` · ${formatModifierOptions(line.modifiers)}` : ""}
                                        <span className="ges-tl__acts">
                                            {tableNumber !== null ? (
                                                <button type="button" className="ges-tl__move" disabled={isLocked} onClick={() => onMove(line)}>
                                                    Pasar a…
                                                </button>
                                            ) : null}
                                            {onRemove ? (
                                                <button type="button" className="ges-tl__move is-remove" aria-label={`Quitar ${line.name}`} disabled={isLocked} onClick={() => onRemove(line)}>
                                                    Quitar
                                                </button>
                                            ) : null}
                                        </span>
                                    </small>
                                    {line.note ? <p className="ges-tl__note">{line.note}</p> : null}
                                </LiveItem>
                                );
                            })}
                            </AnimatePresence>
                        </>
                    ) : null}
                </>
            )}
            <RemovedLines lines={removed} />
        </div>
    );
};
