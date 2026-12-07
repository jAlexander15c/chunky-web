import { forwardRef } from "react";
import type { ReactNode, Ref } from "react";
import { motion } from "motion/react";

import { MOTION, getListItem } from "@/helpers";
import type { MotionSurface } from "@/helpers";

const variantsBySurface: Record<MotionSurface, ReturnType<typeof getListItem>> = {
    ops: getListItem("ops"),
    web: getListItem("web"),
};

interface ILiveItemProps {
    /** "li" dentro de una <ul>; "div" en una grilla. */
    as?: "li" | "div";
    surface: MotionSurface;
    className?: string;
    children: ReactNode;
}

/**
 * Elemento de una lista que cambia sola (carrito, tickets de cocina, cuentas de caja).
 * Va dentro de <AnimatePresence initial={false} mode="popLayout">: al abrir la pantalla no se anima nada,
 * solo lo que llega, lo que se va y lo que se reacomoda. El contenedor necesita position: relative.
 * forwardRef porque popLayout mide al elemento que sale.
 */
export const LiveItem = forwardRef<HTMLElement, ILiveItemProps>(({ as = "div", surface, className, children }, ref) => {
    const shared = {
        className,
        layout: "position" as const,
        transition: { layout: MOTION[surface].layout },
        variants: variantsBySurface[surface],
        initial: "hidden",
        animate: "shown",
        exit: "gone",
    };
    return as === "li"
        ? <motion.li ref={ref as Ref<HTMLLIElement>} {...shared}>{children}</motion.li>
        : <motion.div ref={ref as Ref<HTMLDivElement>} {...shared}>{children}</motion.div>;
});

LiveItem.displayName = "LiveItem";
