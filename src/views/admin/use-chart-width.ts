import { useEffect, useState } from "react";

/**
 * Ancho del viewBox de una gráfica SVG: el de la pantalla cuando es más angosta que el diseño,
 * para que la letra de los ejes se quede en 12px en vez de encogerse con el dibujo.
 */
export const useChartWidth = (designWidth: number) => {
    const [node, setNode] = useState<SVGSVGElement | null>(null);
    const [measured, setMeasured] = useState(designWidth);

    useEffect(() => {
        if (!node || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(([entry]) => {
            if (entry.contentRect.width > 0) setMeasured(Math.round(entry.contentRect.width));
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, [node]);

    return [setNode, Math.min(designWidth, measured)] as const;
};

/** Cuántas etiquetas del eje x caben: unos 70px cada una, sin pasar del máximo. */
export const getLabelCount = (width: number, max: number) => Math.min(max, Math.max(2, Math.floor(width / 70)));
