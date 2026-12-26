import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { getModalHistory } from "@/helpers/modal-history";
import { confirmUnsavedChanges } from "./useUnsavedChanges";

/** Lo mínimo del DOM que hace falta para saber qué queda afuera del modal (así se prueba sin navegador). */
export interface IModalNode {
    parentElement: IModalNode | null;
    children: ArrayLike<IModalNode>;
}

/**
 * Todo lo que está afuera del modal: sus hermanos en cada nivel, subiendo hasta `stopAt` (body).
 * No se usa portal: los modales toman sus colores del contenedor (.gestion, .admin), así que
 * se marcan los hermanos en lugar de mover el modal.
 */
export const getOutsideNodes = <T extends IModalNode>(modal: T, stopAt: T): T[] => {
    const outside: T[] = [];
    let current: IModalNode = modal;
    while (current !== stopAt && current.parentElement) {
        const parent: IModalNode = current.parentElement;
        for (const sibling of Array.from(parent.children)) if (sibling !== current) outside.push(sibling as T);
        current = parent;
    }
    return outside;
};

// La página de atrás se bloquea con el primer modal y se suelta con el último, no con cada uno
let lockCount = 0;
let overflowBeforeLock = "";

const lockPageScroll = () => {
    if (lockCount++ === 0) {
        overflowBeforeLock = document.body.style.overflow;
        document.body.style.overflow = "hidden";
    }
};

const unlockPageScroll = () => {
    if (--lockCount === 0) document.body.style.overflow = overflowBeforeLock;
};

/**
 * Cuántos modales abiertos piden que cada elemento esté inerte. Con dos modales uno encima del otro,
 * cerrar el de arriba no debe soltar lo que el de abajo sigue tapando.
 */
const inertCount = new Map<Element, number>();

const addInert = (element: Element) => {
    const count = inertCount.get(element) ?? 0;
    // Ya venía inerte por otra razón: no es nuestro, no se toca
    if (count === 0 && element.hasAttribute("inert")) return;
    if (count === 0) element.setAttribute("inert", "");
    inertCount.set(element, count + 1);
};

const removeInert = (element: Element) => {
    const count = inertCount.get(element);
    if (count === undefined) return;
    if (count > 1) {
        inertCount.set(element, count - 1);
        return;
    }
    inertCount.delete(element);
    element.removeAttribute("inert");
};

/** Modales abiertos, de abajo hacia arriba: Escape cierra solo el de arriba. */
const modalStack: symbol[] = [];

/**
 * El elemento con foco y el que lo tuvo antes. Un campo con autoFocus se enfoca antes de que corra
 * el efecto del modal: entonces el botón que lo abrió es el anterior, no el actual.
 */
let focusedNow: Element | null = null;
let focusedBefore: Element | null = null;
let isFocusTracked = false;

const trackFocus = () => {
    if (isFocusTracked) return;
    isFocusTracked = true;
    focusedNow = document.activeElement;
    document.addEventListener("focusin", (event) => {
        if (event.target === focusedNow) return;
        focusedBefore = focusedNow;
        focusedNow = event.target as Element;
    });
};

// Se escucha desde que se carga el módulo para saber quién tenía el foco antes del primer modal
if (typeof document !== "undefined") trackFocus();

/** El botón que abrió el modal: el foco actual si sigue afuera, o el anterior si un campo del modal ya lo tomó. */
const getOpener = (modal: HTMLElement) => {
    const candidate = modal.contains(document.activeElement) ? focusedBefore : document.activeElement;
    return candidate instanceof HTMLElement && !modal.contains(candidate) ? candidate : null;
};

/**
 * Con el modal abierto solo se puede usar el modal: la página de atrás no se desplaza,
 * Tab no llega a sus botones y Escape cierra (si se pasa `onClose`).
 * El foco entra al modal al abrir y vuelve al botón que lo abrió al cerrar.
 */
export const useModalLock = (ref: RefObject<HTMLElement | null>, onClose?: () => void, isOpen = true) => {
    // onClose suele llegar nuevo en cada render (flecha en línea): no debe volver a correr el efecto
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        const modal = ref.current;
        if (!isOpen || !modal) return;

        const id = Symbol("modal");
        modalStack.push(id);
        const opener = getOpener(modal);

        const outside = getOutsideNodes<Element>(modal, document.body);
        outside.forEach(addInert);
        lockPageScroll();
        const requestClose = () => {
            if (!onCloseRef.current || !confirmUnsavedChanges(modal)) return false;
            onCloseRef.current();
            return true;
        };
        const removeHistory = getModalHistory().register(requestClose, modal);

        // Un campo con autoFocus ya tiene el foco; si no, entra al contenedor sin abrir el teclado del teléfono
        if (!modal.contains(document.activeElement)) {
            if (!modal.hasAttribute("tabindex")) modal.setAttribute("tabindex", "-1");
            modal.focus({ preventScroll: true });
        }

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || modalStack[modalStack.length - 1] !== id || !onCloseRef.current) return;
            event.stopPropagation();
            requestClose();
        };
        document.addEventListener("keydown", onKeyDown);
        const onBackdrop = (event: MouseEvent) => {
            if (event.target === modal && modal.closest(".ges-shell") && !modal.classList.contains("fsheet") && modalStack.at(-1) === id) requestClose();
        };
        modal.addEventListener("click", onBackdrop);

        return () => {
            document.removeEventListener("keydown", onKeyDown);
            modal.removeEventListener("click", onBackdrop);
            removeHistory();
            modalStack.splice(modalStack.indexOf(id), 1);
            outside.forEach(removeInert);
            unlockPageScroll();
            // Vuelve al botón que lo abrió, si sigue en la página
            if (opener?.isConnected) opener.focus({ preventScroll: true });
        };
    }, [ref, isOpen]);
};
