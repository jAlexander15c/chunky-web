import type { KeyboardEvent } from "react";

/** A qué pestaña lleva cada tecla; null si la tecla no es de las pestañas. */
export const getNextTabIndex = (key: string, current: number, count: number) => {
    if (count === 0) return null;
    if (key === "ArrowRight") return (current + 1) % count;
    if (key === "ArrowLeft") return (current - 1 + count) % count;
    if (key === "Home") return 0;
    if (key === "End") return count - 1;
    return null;
};

/** Flechas, Inicio y Fin en un `role="tablist"`: enfocan y abren la pestaña. */
export const handleTabKeys = (event: KeyboardEvent<HTMLElement>) => {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
    const current = tabs.indexOf(event.target as HTMLButtonElement);
    const next = current < 0 ? null : getNextTabIndex(event.key, current, tabs.length);
    if (next === null) return;
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
};
