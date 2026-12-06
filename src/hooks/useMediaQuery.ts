import { useCallback, useSyncExternalStore } from "react";

/** La misma consulta para el render inicial y los cambios de tamaño, sin un primer frame móvil. */
export const useMediaQuery = (query: string) => {
    const subscribe = useCallback((onChange: () => void) => {
        const media = window.matchMedia(query);
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
    }, [query]);
    const getSnapshot = useCallback(() => window.matchMedia(query).matches, [query]);
    return useSyncExternalStore(subscribe, getSnapshot, () => false);
};
