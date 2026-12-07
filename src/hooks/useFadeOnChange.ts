import { useLayoutEffect, useRef } from "react";

import { EASE_OUT, MOTION } from "@/helpers";

/**
 * Fundido corto de una tabla cuando muestra datos de otro filtro o período.
 * Solo anima si llegan datos nuevos y el `context` (período, estado, filtros…) es distinto al que
 * se estaba mostrando: los refrescos automáticos del mismo filtro no parpadean, y mientras carga
 * (datos vacíos) tampoco. Usa element.animate: la tabla no se vuelve a montar (conserva el scroll).
 */
export const useFadeOnChange = <T extends HTMLElement>(data: unknown, context: string) => {
    const ref = useRef<T>(null);
    const lastData = useRef(data);
    const shownContext = useRef(context);

    // Antes de pintar: los datos nuevos no se alcanzan a ver un frame sin el fundido
    useLayoutEffect(() => {
        if (data === lastData.current || data == null) return;
        lastData.current = data;
        if (context === shownContext.current) return;
        shownContext.current = context;
        if (!ref.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        ref.current.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: MOTION.ops.enter * 1000,
            easing: `cubic-bezier(${EASE_OUT.join(", ")})`,
        });
    }, [data, context]);

    return ref;
};
