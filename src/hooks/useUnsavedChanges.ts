import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

const guards = new Map<HTMLElement, () => boolean>();

export const confirmUnsavedChanges = (within?: HTMLElement) => {
    for (const [element, guard] of guards) {
        if (!element.isConnected || (within && !within.contains(element))) continue;
        if (!guard()) return false;
    }
    return true;
};

let navigationSnapshot: { url: string; state: unknown } | undefined;

// Se instala antes del router: si este procesa primero el pop, desmonta el borrador antes de preguntar.
if (typeof window !== "undefined") window.addEventListener("popstate", (event) => {
    if (!navigationSnapshot || window.location.href === navigationSnapshot.url || confirmUnsavedChanges()) return;
    event.stopImmediatePropagation();
    window.history.pushState(navigationSnapshot.state, "", navigationSnapshot.url);
}, true);

/** Bloquea Atrás entre secciones sin almacenar borradores ni datos de clientes. */
export const useUnsavedNavigation = () => {
    useEffect(() => {
        navigationSnapshot = { url: window.location.href, state: window.history.state };
        return () => { navigationSnapshot = undefined; };
    });
};

/** ¿Cambió algo desde que se abrió? Volver a dejarlo igual quita el aviso. */
export const useHasChanges = (values: unknown) => {
    const current = JSON.stringify(values);
    const [initial] = useState(current);
    return current !== initial;
};

/** Botones de salida: `data-discard-close`; FullSheet, Escape y Atrás consultan el guard directamente. */
export const useUnsavedChanges = (ref: RefObject<HTMLElement | null>, isDirty: boolean, isBusy = false) => {
    const current = useRef({ isDirty, isBusy });
    useEffect(() => { current.current = { isDirty, isBusy }; }, [isDirty, isBusy]);
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        let approved = false;
        const guard = () => {
            if (approved) return true;
            if (current.current.isBusy) return false;
            if (!current.current.isDirty) return true;
            approved = window.confirm("¿Salir sin guardar?");
            if (approved) window.setTimeout(() => { approved = false; }, 0);
            return approved;
        };
        guards.set(element, guard);
        const onClick = (event: MouseEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            // Una hoja hija tiene su propio cierre; no descarta el formulario que queda debajo.
            const dialog = target?.closest('[role="dialog"]');
            if (dialog && dialog !== element && element.contains(dialog)) return;
            if (target && [...guards.keys()].some((other) => other !== element && element.contains(other) && other.contains(target))) return;
            const button = target?.closest("button");
            if (button?.getAttribute("data-discard-close") === "true" && !guard()) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        const onUnload = (event: BeforeUnloadEvent) => {
            if (!current.current.isDirty) return;
            event.preventDefault();
            event.returnValue = "";
        };
        element.addEventListener("click", onClick, true);
        window.addEventListener("beforeunload", onUnload);
        return () => {
            guards.delete(element);
            element.removeEventListener("click", onClick, true);
            window.removeEventListener("beforeunload", onUnload);
        };
    });
};
