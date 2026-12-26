import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useUnsavedChanges, confirmUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useModalLock } from "@/hooks/useModalLock";
import { getModalHistory } from "@/helpers/modal-history";

import "./full-sheet.css";

/** La salida visual puede seguir montada mientras su entrada de historial ya se consumió. */
const createSheetExit = () => {
    let timer: number | undefined;
    let onClose = () => undefined as void;
    const cancel = () => window.clearTimeout(timer);
    const finish = () => { cancel(); onClose(); };
    return {
        finish,
        cancel,
        setOnClose: (next: () => void) => { onClose = next; },
        start: () => { timer = window.setTimeout(finish, 260); },
    };
};

interface IFullSheetProps {
    title: string;
    isDirty?: boolean;
    isBusy?: boolean;
    onClose: () => void;
    /** Recibe `close`: cierra la hoja y después corre `after` (ej. ir a la sección elegida). */
    children: (close: (after?: () => void) => void) => ReactNode;
    /** Botones fijos abajo (Guardar, Agregar…): siempre a la vista aunque la lista sea larga. */
    footer?: (close: (after?: () => void) => void) => ReactNode;
}

/**
 * Hoja a pantalla completa para elegir una opción en el teléfono, en lugar de deslizar de lado.
 * La usan el tablero y gestión. Se cierra con ✕, con Escape o con el botón atrás del teléfono.
 */
export const FullSheet = ({ title, onClose, children, footer, isDirty = false, isBusy = false }: IFullSheetProps) => {
    const closeButton = useRef<HTMLButtonElement>(null);
    const sheet = useRef<HTMLDivElement>(null);
    useUnsavedChanges(sheet, isDirty, isBusy);
    // Fondo quieto e inerte; Escape cierra por el historial (closeRef) aunque el foco se haya perdido,
    // por ejemplo al borrar la fila enfocada. Va antes del efecto de abrir para que recuerde el botón
    // que abrió la hoja y no el ✕
    const closeRef = useRef<() => void>(() => undefined);
    useModalLock(sheet, () => closeRef.current());
    // onClose puede llegar nuevo en cada render (flecha en línea): el efecto de abrir no debe repetirse
    // por eso, o le roba el foco al campo que se está escribiendo y sube la hoja al inicio
    const [exit] = useState(createSheetExit);
    useEffect(() => { exit.setOnClose(onClose); }, [exit, onClose]);
    const [isClosing, setIsClosing] = useState(false);
    const [sheetElement, setSheetElement] = useState<HTMLDivElement | null>(null);
    const setSheet = useCallback((element: HTMLDivElement | null) => {
        sheet.current = element; setSheetElement(element);
    }, []);
    const close = (after?: () => void) => {
        if (isClosing || (sheetElement && !confirmUnsavedChanges(sheetElement))) return;
        const history = getModalHistory();
        if (after) history.afterClose(after);
        history.release(sheetElement);
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return exit.finish();
        setIsClosing(true);
        exit.start();
    };
    useEffect(() => { closeRef.current = () => close(); });
    useEffect(() => {
        closeButton.current?.focus();
        return exit.cancel;
    }, [exit]);

    return (
        <div
            ref={setSheet}
            className={`fsheet${isClosing ? " is-closing" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onAnimationEnd={(event) => {
                // Las animaciones de adentro (esqueletos, precios) también avisan: solo cuenta la salida de la hoja
                if (event.target === event.currentTarget && event.animationName === "fsheet-out") exit.finish();
            }}
        >
            <div className="fsheet__head">
                <h2>{title}</h2>
                <button ref={closeButton} type="button" className="fsheet__close" aria-label="Cerrar" onClick={() => close()}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                        <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                </button>
            </div>
            <div className="fsheet__body">{children(close)}</div>
            {footer ? <div className="fsheet__foot">{footer(close)}</div> : null}
        </div>
    );
};

/** Flecha del botón que abre una hoja. */
export const SheetChevron = () => (
    <svg className="fsheet-select__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9l6 6 6-6" />
    </svg>
);

export interface ISheetOption<T> {
    id: T;
    label: string;
    /** Número junto a la opción (cuántos hay en esa categoría, el total de una cuenta…). */
    count?: ReactNode;
}

interface ISheetSelectProps<T> {
    /** Lo que se elige: "Categoría", "Cuenta"… Va sobre el valor y como título de la hoja. */
    label: string;
    value: T;
    options: ISheetOption<T>[];
    onChange: (value: T) => void;
    /** Una acción al final de la lista, como "+ Cuenta". */
    action?: { label: string; disabled?: boolean; onSelect: () => void };
    className?: string;
}

/**
 * En el teléfono reemplaza una fila de pestañas que no cabe: un botón con lo elegido que abre
 * la lista a pantalla completa. En pantallas anchas no se ve (la fila lleva `fsheet-wide`).
 */
export const SheetSelect = <T,>({ label, value, options, onChange, action, className = "" }: ISheetSelectProps<T>) => {
    const [isOpen, setIsOpen] = useState(false);
    const closeSheet = useCallback(() => setIsOpen(false), []);
    const current = options.find((option) => option.id === value);

    return (
        <>
            <button type="button" className={`fsheet-select ${className}`} aria-haspopup="dialog" onClick={() => setIsOpen(true)}>
                <span className="fsheet-select__text">
                    <small>{label}</small>
                    <span>
                        {current?.label ?? "Elegir"}
                        {current?.count !== undefined ? <em>{current.count}</em> : null}
                    </span>
                </span>
                <SheetChevron />
            </button>

            {isOpen ? (
                <FullSheet title={label} onClose={closeSheet}>
                    {(close) => (
                        <div className="fsheet__choices">
                            {options.map((option) => (
                                <button
                                    key={String(option.id)}
                                    type="button"
                                    className="fsheet__choice"
                                    aria-current={option.id === value}
                                    onClick={() => close(() => onChange(option.id))}
                                >
                                    <span>{option.label}</span>
                                    {option.count !== undefined ? <small>{option.count}</small> : null}
                                </button>
                            ))}
                            {action ? (
                                <button
                                    type="button"
                                    className="fsheet__choice is-action"
                                    disabled={action.disabled}
                                    onClick={() => close(action.onSelect)}
                                >
                                    {action.label}
                                </button>
                            ) : null}
                        </div>
                    )}
                </FullSheet>
            ) : null}
        </>
    );
};
