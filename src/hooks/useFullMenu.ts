import { useEffect, useState } from "react";

import { getItems, useCategories } from "@/helpers";
import { useInventoryRevision } from "@/helpers/inventory-live";
import type { IItem } from "@/interfaces";

/** Todo el menú de una vez (elegir un reemplazo, ver la foto de una línea). Se relee si cambia el inventario. */
export const useFullMenu = () => {
    const { categories } = useCategories();
    const revision = useInventoryRevision(true);
    const [items, setItems] = useState<IItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [hasError, setHasError] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        getItems(undefined, { signal: controller.signal })
            .then((response) => {
                setItems(Array.isArray(response) ? response : response.items ?? []);
                setHasError(false);
                setIsLoading(false);
            })
            .catch(() => {
                if (controller.signal.aborted) return;
                setHasError(true);
                setIsLoading(false);
            });
        return () => controller.abort();
    }, [revision, attempt]);

    const retry = () => {
        setIsLoading(true);
        setAttempt((current) => current + 1);
    };

    return { items, categories, isLoading, hasError: hasError && items.length === 0, retry };
};
