import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { createRequestIds, getRetrySafeError } from "@/helpers";
import { useModalLock } from "@/hooks/useModalLock";
import { parseAmount, roundMoney } from "./helpers";
import { DialogHead } from "@/components/dialog-head";

interface IMovementDialogProps {
    title: string;
    note: string;
    amountLabel: string;
    reasonPlaceholder: string;
    /** El ajuste puede dejar el fondo en cero; una entrada o salida no puede ser de cero. */
    allowZero?: boolean;
    getPreview?: (amount: number) => ReactNode;
    /** `requestId` es el mismo mientras no cambien el monto ni el motivo: un reintento no se duplica. */
    onSave: (amount: number, reason: string, requestId: string) => Promise<void>;
    onClose: () => void;
}

export const MovementDialog = ({
    title,
    note,
    amountLabel,
    reasonPlaceholder,
    allowZero = false,
    getPreview,
    onSave,
    onClose,
}: IMovementDialogProps) => {
    const [amount, setAmount] = useState("");
    const [reason, setReason] = useState("");
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);
    const [getRequestId] = useState(createRequestIds);

    const parsed = parseAmount(amount);
    const isValidAmount = Number.isFinite(parsed) && (allowZero ? parsed >= 0 : parsed > 0);

    const submit = async () => {
        if (!isValidAmount) {
            setError(allowZero ? "Escribe cuánto hay." : "Escribe un monto mayor que cero.");
            return;
        }
        if (reason.trim().length < 3) {
            setError("Escribe para qué fue.");
            return;
        }

        setIsSending(true);
        setError("");

        try {
            const content = { amount: roundMoney(parsed), reason: reason.trim() };
            await onSave(content.amount, content.reason, getRequestId(content));
        } catch (requestError) {
            setError(getRetrySafeError(requestError));
            setIsSending(false);
        }
    };

    const dialog = useRef<HTMLDivElement>(null);
    useUnsavedChanges(dialog, Boolean(amount || reason), isSending);
    useModalLock(dialog, isSending ? undefined : onClose);

    return (
        <div className="ges-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={title}>
            <div className="ges-modal__panel">
                <DialogHead onClose={onClose} disabled={isSending}>{title}</DialogHead>
                <p className="ges-note">{note}</p>

                <label className="ges-field">
                    <span>{amountLabel}</span>
                    <input
                        id="turno-monto"
                        type="text"
                        inputMode="decimal"
                        autoFocus
                        value={amount}
                        placeholder="0.00"
                        onChange={(event) => setAmount(event.target.value)}
                    />
                </label>

                {getPreview && isValidAmount ? getPreview(roundMoney(parsed)) : null}

                <label className="ges-field">
                    <span>Para qué</span>
                    <input
                        id="turno-motivo"
                        type="text"
                        value={reason}
                        placeholder={reasonPlaceholder}
                        onChange={(event) => setReason(event.target.value)}
                    />
                </label>

                {error ? <p className="ges-error" role="alert">{error}</p> : null}

                <div className="ges-modal__acts">
                    <button type="button" className="ges-btn" data-discard-close="true" onClick={onClose} disabled={isSending}>Cancelar</button>
                    <button type="button" className="ges-btn ges-btn--solid" onClick={() => void submit()} disabled={isSending}>
                        {isSending ? "Guardando…" : "Guardar"}
                    </button>
                </div>
            </div>
        </div>
    );
};
