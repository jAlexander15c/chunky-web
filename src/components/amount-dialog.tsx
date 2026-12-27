import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useRef, useState } from "react";
import type { FormEvent } from "react";

import { HttpError, createRequestIds, getRetrySafeError, parseTypedAmount, roundQuantity, splitInPresentation } from "@/helpers";
import type { IPresentation } from "@/helpers";
import { useModalLock } from "@/hooks/useModalLock";

import "./amount-dialog.css";
import { DialogHead } from "@/components/dialog-head";

interface IAmountDialogProps {
    title: string;
    hint: string;
    unit: string;
    initial?: string;
    confirmLabel: string;
    /** Clase de los botones, para que el diálogo se vea como la pantalla que lo abre. */
    buttonClass?: string;
    /**
     * Con presentación se escribe "3 cartones y 400 ml" en lugar de 3238 ml.
     * `onConfirm` recibe igual el total en la unidad de consumo.
     */
    presentation?: IPresentation | null;
    /** Lo que se pide cuando no se escribió nada: un campo vacío no se guarda como cero. */
    emptyMessage?: string;
    /** Aviso antes de guardar un cero ("De 4 cartones pasa a 0"). */
    zeroWarning?: string;
    /** El API reconoce el reintento por `requestId`: tras un corte se puede guardar otra vez sin duplicar. */
    isRetrySafe?: boolean;
    onConfirm: (amount: number, requestId: string) => Promise<void>;
    onClose: () => void;
}

/**
 * Pide una cantidad y la confirma. Lo usan el tablero y la pantalla de gestión
 * para compras, conteos, mermas y producción.
 */
export const AmountDialog = ({
    title,
    hint,
    unit,
    initial = "",
    confirmLabel,
    buttonClass = "adm-btn",
    presentation,
    emptyMessage = "Escribe una cantidad.",
    zeroWarning,
    isRetrySafe = false,
    onConfirm,
    onClose,
}: IAmountDialogProps) => {
    const initialSplit =
        presentation && initial.trim() ? splitInPresentation(parseTypedAmount(initial), presentation) : null;
    const [amount, setAmount] = useState(initial);
    const [whole, setWhole] = useState(initialSplit ? String(initialSplit.whole) : "");
    const [loose, setLoose] = useState(initialSplit ? String(initialSplit.loose) : "");
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);
    const [getRequestId] = useState(createRequestIds);

    const isEmpty = presentation ? !whole.trim() && !loose.trim() : !amount.trim();

    const getTotal = () => {
        if (isEmpty) return NaN;
        if (!presentation) return parseTypedAmount(amount);
        // Con uno de los dos escrito, el otro en blanco sí es cero
        const count = whole.trim() ? parseTypedAmount(whole) : 0;
        if (!Number.isInteger(count)) return NaN;
        return roundQuantity(count * presentation.size + (loose.trim() ? parseTypedAmount(loose) : 0));
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (isEmpty) {
            setError(emptyMessage);
            return;
        }
        const parsed = getTotal();
        if (!Number.isFinite(parsed) || parsed < 0) {
            setError(
                presentation
                    ? `Escribe ${presentation.plural} enteros y lo suelto en ${unit}.`
                    : "Escribe una cantidad válida."
            );
            return;
        }

        setIsSending(true);
        setError("");

        try {
            await onConfirm(parsed, getRequestId(parsed));
            onClose();
        } catch (requestError) {
            setError(
                isRetrySafe
                    ? getRetrySafeError(requestError)
                    : requestError instanceof HttpError
                      ? requestError.message
                      : "Se cortó la conexión y no sabemos si se guardó. Revisa antes de repetir."
            );
            setIsSending(false);
        }
    };

    const typed = getTotal();
    const total = presentation ? typed : null;

    const dialog = useRef<HTMLDivElement>(null);
    useUnsavedChanges(dialog, presentation ? whole !== (initialSplit ? String(initialSplit.whole) : "") || loose !== (initialSplit ? String(initialSplit.loose) : "") : amount !== initial, isSending);
    useModalLock(dialog, isSending ? undefined : onClose);

    return (
        <div className="dlg" ref={dialog} role="dialog" aria-modal="true" aria-label={title}>
            <form className="dlg__panel" onSubmit={submit}>
                <DialogHead onClose={onClose} disabled={isSending}>{title}</DialogHead>
                <p className="dlg__hint">{hint}</p>

                {presentation ? (
                    <>
                        <div className="dlg__split">
                            <label className="dlg__part">
                                <span>{presentation.plural} enteros</span>
                                <input
                                    id="amount-dialog-whole"
                                    className="dlg__input"
                                    type="text"
                                    inputMode="numeric"
                                    autoFocus
                                    value={whole}
                                    placeholder="0"
                                    onChange={(event) => setWhole(event.target.value)}
                                />
                            </label>
                            <span className="dlg__plus" aria-hidden="true">
                                y
                            </span>
                            <label className="dlg__part">
                                <span>Suelto ({unit})</span>
                                <input
                                    id="amount-dialog-loose"
                                    className="dlg__input"
                                    type="text"
                                    inputMode="decimal"
                                    value={loose}
                                    placeholder="0"
                                    onChange={(event) => setLoose(event.target.value)}
                                />
                            </label>
                        </div>
                        <p className="dlg__total">
                            Cada {presentation.name} trae {presentation.size.toLocaleString("es-PA")} {unit}.
                            {total !== null && Number.isFinite(total) ? ` Total: ${total.toLocaleString("es-PA")} ${unit}.` : ""}
                        </p>
                    </>
                ) : (
                    <div className="dlg__field">
                        <input
                            id="amount-dialog-input"
                            className="dlg__input"
                            type="text"
                            inputMode="decimal"
                            autoFocus
                            value={amount}
                            onChange={(event) => setAmount(event.target.value)}
                            aria-label={`Cantidad en ${unit}`}
                        />
                        <span className="dlg__unit">{unit}</span>
                    </div>
                )}

                {zeroWarning && typed === 0 ? <p className="dlg__total" role="status">{zeroWarning}</p> : null}
                {error ? <p className="dlg__error" role="alert">{error}</p> : null}

                <div className="dlg__actions">
                    <button type="button" className={buttonClass} data-discard-close="true" onClick={onClose} disabled={isSending}>
                        Cancelar
                    </button>
                    <button type="submit" className={`${buttonClass} ${buttonClass}--solid`} disabled={isSending}>
                        {isSending ? "Guardando…" : confirmLabel}
                    </button>
                </div>
            </form>
        </div>
    );
};
