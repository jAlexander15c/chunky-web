import type { ReactNode } from "react";

import "./dialog-head.css";

interface IDialogHeadProps {
    children: ReactNode;
    /** La misma salida que "Cancelar": no agrega otra forma de cerrar con otra lógica. */
    onClose: () => void;
    disabled?: boolean;
    /** Algo junto al título, como el estado del pago. */
    aside?: ReactNode;
}

/** Cabecera de las hojas cortas del equipo: el mismo título y ✕ que FullSheet. */
export const DialogHead = ({ children, onClose, disabled, aside }: IDialogHeadProps) => (
    <div className="dlg-head">
        <h3>{children}</h3>
        {aside}
        <button type="button" className="dlg-head__close" aria-label="Cerrar" data-discard-close="true" disabled={disabled} onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
            </svg>
        </button>
    </div>
);
