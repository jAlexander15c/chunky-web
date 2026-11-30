import { useEffect, useState } from "react";

/** Debajo de este ancho la caja es de una columna: la cuenta va en una hoja y Cobrar en una barra fija. */
const COMPACT_QUERY = "(max-width: 899px)";

export const useIsCompact = () => {
    const [isCompact, setIsCompact] = useState(() => window.matchMedia?.(COMPACT_QUERY).matches ?? false);

    useEffect(() => {
        const query = window.matchMedia?.(COMPACT_QUERY);
        if (!query) return;
        const update = () => setIsCompact(query.matches);
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
    }, []);

    return isCompact;
};
