import { formatCash, formatModifierOptions, formatQuantity, getTicketLineTotal } from "@/helpers";
import type { ITicketLine } from "@/helpers";

interface IComboTicketRowProps {
    combo: NonNullable<ITicketLine["combo"]>;
    lines: ITicketLine[];
    isSent: boolean;
    canMove: boolean;
    isLocked: boolean;
    isWorking?: boolean;
    onQuantity: (quantity: number) => void;
    onMove: () => void;
    /** Solo en lo ya enviado: quita el combo completo, con motivo. */
    onRemove?: () => void;
    onNote: (line: ITicketLine) => void;
}

/** Un combo en la cuenta: la cantidad, quitar y pasar a otra cuenta van por el grupo entero. */
export const ComboTicketRow = ({ combo, lines, isSent, canMove, isLocked, isWorking, onQuantity, onMove, onRemove, onNote }: IComboTicketRowProps) => {
    const quantity = lines[0].quantity;
    const total = lines.reduce((sum, line) => sum + getTicketLineTotal(line), 0);

    return (
        <div className={`ges-tl ges-tl--combo${isSent ? " is-sent" : ""}`}>
            <b>{formatQuantity(quantity)} × Combo {combo.comboName}</b>
            <span className="ges-tl__price">{formatCash(total)}</span>
            <ul className="ges-tl__parts">
                {lines.map((line) => (
                    <li key={line.id}>
                        {line.name}
                        {line.modifiers.length > 0 ? ` · ${formatModifierOptions(line.modifiers)}` : ""}
                        {line.note ? <em> · Nota: {line.note}</em> : null}
                        {!isSent ? (
                            <button type="button" className={`ges-tl__part-note${line.note ? " has-note" : ""}`} disabled={isLocked} onClick={() => onNote(line)}>
                                Nota
                            </button>
                        ) : null}
                    </li>
                ))}
            </ul>
            <small>
                {!isSent ? (
                    <>
                        <button type="button" aria-label={`Quitar un combo ${combo.comboName}`} disabled={isWorking || lines[0].id < 0} onClick={() => onQuantity(quantity - 1)}>
                            −
                        </button>
                        <em>{formatQuantity(quantity)}</em>
                        <button type="button" aria-label={`Agregar un combo ${combo.comboName}`} disabled={isWorking || lines[0].id < 0} onClick={() => onQuantity(quantity + 1)}>
                            +
                        </button>
                    </>
                ) : (
                    <em>{formatQuantity(quantity)}</em>
                )}
                × {formatCash(combo.comboPrice)}
                <span className="ges-tl__acts">
                    {canMove ? (
                        <button type="button" className="ges-tl__move" disabled={isLocked} onClick={onMove}>
                            Pasar a…
                        </button>
                    ) : null}
                    {onRemove ? (
                        <button type="button" className="ges-tl__move is-remove" aria-label={`Quitar combo ${combo.comboName}`} disabled={isLocked} onClick={onRemove}>
                            Quitar
                        </button>
                    ) : null}
                </span>
            </small>
        </div>
    );
};
