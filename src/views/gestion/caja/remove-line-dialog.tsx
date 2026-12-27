import { useRef, useState } from "react";

import { DialogHead } from "@/components/dialog-head";
import { HttpError, createRequestIds, formatQuantity } from "@/helpers";
import type { ITicketLine } from "@/helpers";
import {
    REMOVAL_OTHER,
    REMOVAL_REASONS,
    REMOVAL_REASON_MAX,
    canChooseRemovalQuantity,
    getRemovalContent,
    getRemovalReason,
    isUncertainFailure,
} from "@/helpers/ticket-removal";
import type { IRemovalContent } from "@/helpers/ticket-removal";
import { useModalLock } from "@/hooks/useModalLock";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";

interface IRemoveLineDialogProps {
    /** En un combo, su primera línea con el nombre del combo. */
    line: ITicketLine;
    /** ¿Quitar esa cantidad deja la cuenta ya pagada? */
    willClose: (quantity?: number) => boolean;
    /** `requestId` es el mismo mientras no cambien la cantidad ni el motivo: un reintento no quita dos veces. */
    onRemove: (content: IRemovalContent, requestId: string) => Promise<void>;
    /** Con `isUncertain` se cerró sin saber si se quitó: hay que releer la cuenta. */
    onClose: (isUncertain: boolean) => void;
}

/** Quitar algo que ya está en cocina: pide el motivo y queda registrado con quién lo hizo. */
export const RemoveLineDialog = ({ line, willClose, onRemove, onClose }: IRemoveLineDialogProps) => {
    const [quantity, setQuantity] = useState(1);
    const [choice, setChoice] = useState("");
    const [other, setOther] = useState("");
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);
    // Tras un corte solo se repite lo mismo: con otros datos se podría quitar dos veces
    const [isUncertain, setIsUncertain] = useState(false);
    const [getRequestId] = useState(createRequestIds);
    // El estado llega un render tarde: esto frena el segundo toque
    const isBusy = useRef(false);

    const canChoose = canChooseRemovalQuantity(line);
    const units = canChoose ? quantity : line.quantity;
    const reason = getRemovalReason(choice, other);
    const isFrozen = isSending || isUncertain;
    const content = getRemovalContent(line, quantity, reason);

    const submit = async () => {
        if (!reason || isBusy.current) return;
        isBusy.current = true;
        setIsSending(true);
        setError("");
        try {
            await onRemove(content, getRequestId(content));
        } catch (requestError) {
            const isUnknown = isUncertainFailure(requestError);
            setIsUncertain(isUnknown);
            setError(!isUnknown && requestError instanceof HttpError
                ? requestError.message
                : "No sabemos si se quitó. Toca Quitar otra vez: si ya estaba, no se repite. Si cancelas, revisa la cuenta.");
        } finally {
            isBusy.current = false;
            setIsSending(false);
        }
    };

    const close = () => onClose(isUncertain);
    const dialog = useRef<HTMLDivElement>(null);
    useUnsavedChanges(dialog, quantity !== 1 || Boolean(choice), isSending);
    useModalLock(dialog, isSending ? undefined : close);

    return (
        <div className="ges-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={`Quitar ${line.name}`}>
            <div className="ges-modal__panel">
                <DialogHead onClose={close} disabled={isSending}>Quitar {line.name}</DialogHead>

                {canChoose && line.quantity > 1 ? (
                    <div className="ges-field">
                        <span id="caja-quitar-cuantos">¿Cuántos?</span>
                        <div className="ges-qty" role="group" aria-labelledby="caja-quitar-cuantos">
                            <button type="button" aria-label="Uno menos" disabled={isFrozen || quantity <= 1} onClick={() => setQuantity(quantity - 1)}>−</button>
                            <b aria-live="polite">{quantity} de {line.quantity}</b>
                            <button type="button" aria-label="Uno más" disabled={isFrozen || quantity >= line.quantity} onClick={() => setQuantity(quantity + 1)}>+</button>
                        </div>
                    </div>
                ) : line.combo ? (
                    <p className="ges-field__hint">
                        {line.quantity > 1 ? `Se quitan los ${formatQuantity(line.quantity)} combos completos.` : "Se quita el combo completo."}
                    </p>
                ) : null}

                <div className="ges-field" role="group" aria-label="Motivo">
                    <span>Motivo</span>
                    <div className="ges-waste__reasons">
                        {REMOVAL_REASONS.map((one) => (
                            <button key={one} type="button" className="ges-waste__reason" aria-pressed={choice === one} disabled={isFrozen} onClick={() => setChoice(one)}>
                                {one}
                            </button>
                        ))}
                    </div>
                </div>

                {choice === REMOVAL_OTHER ? (
                    <label className="ges-field">
                        <span>¿Qué pasó?</span>
                        <input
                            id="caja-quitar-motivo"
                            type="text"
                            autoFocus
                            autoComplete="off"
                            maxLength={REMOVAL_REASON_MAX}
                            disabled={isFrozen}
                            value={other}
                            onChange={(event) => setOther(event.target.value)}
                        />
                    </label>
                ) : null}

                <p className="ges-note">Si ya se preparó, anótalo después en Inventario como «Se dañó».</p>
                {willClose(content.quantity) ? (
                    <p className="ges-warning ges-warning--inline" role="status">
                        Lo que queda ya está pagado: la cuenta se cerrará. Si vas a agregar otra cosa, agrégala primero.
                    </p>
                ) : null}
                {error ? <p className="ges-error" role="alert">{error}</p> : null}

                <div className="ges-modal__acts">
                    <button type="button" className="ges-btn" data-discard-close="true" onClick={close} disabled={isSending}>Cancelar</button>
                    <button type="button" className="ges-btn ges-btn--danger" onClick={() => void submit()} disabled={isSending || !reason}>
                        {isSending ? "Quitando…" : `Quitar ${formatQuantity(units)}`}
                    </button>
                </div>
            </div>
        </div>
    );
};
