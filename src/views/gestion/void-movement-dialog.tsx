import { useRef, useState } from "react";

import { DialogHead } from "@/components/dialog-head";
import { HttpError, NetworkError } from "@/helpers";
import { useModalLock } from "@/hooks/useModalLock";

interface IVoidMovementDialogProps {
    /** "Compra · Leche entera" */
    title: string;
    /** Qué pasa con el inventario al anular. */
    explanation: string;
    onVoid: () => Promise<void>;
    onClose: () => void;
}

/** Anular un registro propio de hoy: queda tachado y el inventario vuelve atrás. Repetirlo no lo anula dos veces. */
export const VoidMovementDialog = ({ title, explanation, onVoid, onClose }: IVoidMovementDialogProps) => {
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);
    // El estado llega un render tarde: esto frena el segundo toque
    const isBusy = useRef(false);

    const submit = async () => {
        if (isBusy.current) return;
        isBusy.current = true;
        setIsSending(true);
        setError("");
        try {
            await onVoid();
        } catch (requestError) {
            setError(requestError instanceof HttpError && !(requestError instanceof NetworkError)
                ? requestError.message
                : "Se cortó la conexión y no sabemos si se anuló. Toca «Sí, anular» otra vez: si ya estaba, no se repite.");
        } finally {
            isBusy.current = false;
            setIsSending(false);
        }
    };

    const dialog = useRef<HTMLDivElement>(null);
    useModalLock(dialog, isSending ? undefined : onClose);

    return (
        <div className="ges-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={`Anular ${title}`}>
            <div className="ges-modal__panel">
                <DialogHead onClose={onClose} disabled={isSending}>¿Anular {title}?</DialogHead>
                <p className="ges-note">{explanation}</p>
                {error ? <p className="ges-error" role="alert">{error}</p> : null}
                <div className="ges-modal__acts">
                    <button type="button" className="ges-btn" onClick={onClose} disabled={isSending}>Cancelar</button>
                    <button type="button" className="ges-btn ges-btn--danger" onClick={() => void submit()} disabled={isSending}>
                        {isSending ? "Anulando…" : "Sí, anular"}
                    </button>
                </div>
            </div>
        </div>
    );
};
