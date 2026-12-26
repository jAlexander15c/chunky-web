import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";

/** Un solo aviso accesible para los formularios del tablero. */
export const FormError = ({ children, fieldId, id, className = "adm-gate__error" }: { children: ReactNode; fieldId?: string; id?: string; className?: string }) => {
    const generatedId = useId();
    const errorId = id ?? generatedId;
    const alert = useRef<HTMLParagraphElement>(null);
    useEffect(() => {
        if (!children || !fieldId) return;
        const field = document.getElementById(fieldId);
        if (!field) return;
        const previous = field.getAttribute("aria-describedby");
        const previousInvalid = field.getAttribute("aria-invalid");
        field.setAttribute("aria-invalid", "true");
        field.setAttribute("aria-describedby", [previous, errorId].filter(Boolean).join(" "));
        field.focus();
        return () => {
            if (previousInvalid) field.setAttribute("aria-invalid", previousInvalid);
            else field.removeAttribute("aria-invalid");
            if (previous) field.setAttribute("aria-describedby", previous);
            else field.removeAttribute("aria-describedby");
        };
    }, [children, fieldId, errorId]);
    return children ? <p ref={alert} id={errorId} className={className} role="alert">{children}</p> : null;
};
