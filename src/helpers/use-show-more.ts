import { useState } from "react";

/** Cuántos se agregan con cada "Ver más". */
export const SHOW_MORE_STEP = 20;

/**
 * Carga por partes de una lista que crece (pedidos entregados, productos…): se pintan los
 * primeros y el resto con "Ver más". Si cambia el filtro, `resetKey` vuelve al principio.
 */
export const useShowMore = <T>(items: T[], resetKey: unknown = null, step = SHOW_MORE_STEP) => {
    const [limit, setLimit] = useState(step);
    const [lastKey, setLastKey] = useState(resetKey);
    // Ajuste durante el render (patrón de React) en vez de un efecto: no pinta la lista larga ni un instante
    if (lastKey !== resetKey) {
        setLastKey(resetKey);
        setLimit(step);
    }
    return {
        visible: items.slice(0, limit),
        hiddenCount: Math.max(0, items.length - limit),
        showMore: () => setLimit((current) => current + step),
    };
};
