import { useEffect, useMemo, useState } from "react";

import { fetchTopProducts } from "@/helpers";
import { useFullMenu } from "@/hooks/useFullMenu";
import type { IItem } from "@/interfaces";

/** Los que caben sin buscar: lo demás está en su categoría. */
const TOP_COUNT = 12;

/** Los más vendidos que hay a la venta. Si no se pueden cargar, `hasTop` es false y Caja abre en la primera categoría. */
export const useTopItems = (token: string, isOnSale: (item: IItem) => boolean) => {
    const { items, isLoading } = useFullMenu();
    const [variantIds, setVariantIds] = useState<string[] | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        fetchTopProducts(token, controller.signal)
            .then(setVariantIds)
            // Es un atajo: si falla no se avisa, quedan las categorías
            .catch(() => { if (!controller.signal.aborted) setVariantIds([]); });
        return () => controller.abort();
    }, [token]);

    const topItems = useMemo(
        () => (variantIds ?? [])
            .map((id) => items.find((item) => item.variants?.[0]?.variant_id === id))
            .filter((item): item is IItem => item !== undefined && isOnSale(item))
            .slice(0, TOP_COUNT),
        [variantIds, items, isOnSale]
    );
    const isTopLoading = variantIds === null || (isLoading && variantIds.length > 0);
    return { topItems, isTopLoading, hasTop: isTopLoading || topItems.length > 0 };
};
