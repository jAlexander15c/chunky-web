import type { Transition, Variants } from "motion/react";

/**
 * Tiempos y curvas de las animaciones en un solo lugar.
 * "ops" es /admin y /gestion: rápido y sobrio, el equipo lo usa en hora pico.
 * "web" es el sitio del cliente: con más carácter (un poco de rebote).
 */
export type MotionSurface = "ops" | "web";

interface IMotionPreset {
    /** Entrada de algo pequeño: una fila, un aviso, un número (segundos). */
    enter: number;
    /** Salida: siempre más corta que la entrada, lo que se va no debe hacer esperar. */
    exit: number;
    /** Distancia en px que recorre algo al entrar (sube desde abajo). */
    rise: number;
    /** Curva de entrada y salida. */
    ease: [number, number, number, number];
    /** Resorte para reacomodar listas (layout). */
    layout: Transition;
}

/** Curva de salida suave que ya usaban el precio, el botón del carrito y los sellos. */
export const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];
/** Con un poco de rebote: la que ya usaba la entrada del menú. */
export const EASE_SPRINGY: [number, number, number, number] = [0.34, 1.56, 0.64, 1];

export const MOTION: Record<MotionSurface, IMotionPreset> = {
    // Equipo: casi imperceptible, sin rebote; diez pedidos seguidos no deben sentirse lentos
    ops: { enter: 0.18, exit: 0.12, rise: 6, ease: EASE_OUT, layout: { type: "spring", stiffness: 600, damping: 45 } },
    // Cliente: entra con un leve rebote, como la entrada del menú
    web: { enter: 0.28, exit: 0.16, rise: 12, ease: EASE_SPRINGY, layout: { type: "spring", stiffness: 420, damping: 32 } },
};

/** Algo que aparece subiendo un poco y desaparece sin moverse tanto. */
export const getFadeRise = (surface: MotionSurface): Variants => {
    const preset = MOTION[surface];
    return {
        hidden: { opacity: 0, y: preset.rise },
        shown: { opacity: 1, y: 0, transition: { duration: preset.enter, ease: preset.ease } },
        gone: { opacity: 0, y: preset.rise / 2, transition: { duration: preset.exit, ease: EASE_OUT } },
    };
};

/**
 * Fila de una lista viva: entra subiendo y sale achicándose un poco.
 * La lista usa AnimatePresence mode="popLayout": la que sale deja su lugar al instante y
 * las demás se reacomodan con el resorte (sin animar la altura, que es lo caro).
 */
export const getListItem = (surface: MotionSurface): Variants => {
    const preset = MOTION[surface];
    return {
        hidden: { opacity: 0, y: preset.rise },
        shown: { opacity: 1, y: 0, scale: 1, transition: { duration: preset.enter, ease: preset.ease } },
        gone: { opacity: 0, scale: 0.96, transition: { duration: preset.exit, ease: EASE_OUT } },
    };
};
