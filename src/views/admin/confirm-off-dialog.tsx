import { useRef } from "react";

import { useModalLock } from "@/hooks/useModalLock";

interface IConfirmOffDialogProps {
    title: string;
    /** Qué deja de ver el cliente. */
    detail: string;
    confirmLabel: string;
    isSaving: boolean;
    onConfirm: () => void;
    onClose: () => void;
}

/** Apagar algo que el cliente ve en la web pide confirmación; prenderlo no. */
export const ConfirmOffDialog = ({ title, detail, confirmLabel, isSaving, onConfirm, onClose }: IConfirmOffDialogProps) => {
    const dialog = useRef<HTMLDivElement>(null);
    useModalLock(dialog, isSaving ? undefined : onClose);

    return (
        <div className="adm-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={title}>
            <div className="adm-modal__panel">
                <h3 className="script">{title}</h3>
                <ul className="adm-pasta__list">
                    <li>{detail}</li>
                    <li>Los pedidos ya creados no cambian.</li>
                </ul>
                <div className="adm-modal__actions">
                    <button type="button" className="adm-btn" onClick={onClose} disabled={isSaving}>Cancelar</button>
                    <button type="button" className="adm-btn adm-btn--solid" onClick={onConfirm} disabled={isSaving}>
                        {isSaving ? "Apagando…" : confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
};
