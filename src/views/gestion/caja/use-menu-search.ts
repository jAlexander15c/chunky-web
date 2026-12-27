import { useInventoryRevision } from "@/helpers/inventory-live";
import { useEffect, useMemo, useState } from "react";

import { fetchItemsByCategoryCached } from "@/helpers";
import { normalizeSearchText } from "@/helpers/search-picker";
import type { IItem } from "@/interfaces";

/** Todas las palabras escritas tienen que aparecer en el nombre (sin tildes ni mayúsculas). */
export const isNameMatch = (name: string, query: string) => {
    const text = normalizeSearchText(name);
    return normalizeSearchText(query)
        .split(/\s+/)
        .filter(Boolean)
        .every((word) => text.includes(word));
};

/**
 * Busca por nombre en todo el menú, no solo en la categoría abierta. Los productos de cada
 * categoría se piden (con caché) la primera vez que se escribe algo. Al cambiar de cuenta
 * (`ticketId`) la búsqueda empieza vacía.
 */
export const useMenuSearch = (categories: { id: string }[], extraItems: IItem[], ticketId?: number) => {
    const [query, setQuery] = useState("");
    const [searchedTicketId, setSearchedTicketId] = useState(ticketId);
    if (ticketId !== searchedTicketId) {
        setSearchedTicketId(ticketId);
        setQuery("");
    }
    const [pool, setPool] = useState<IItem[]>([]);
    const revision = useInventoryRevision(Boolean(query));
    const isSearching = normalizeSearchText(query).length > 0;

    useEffect(() => {
        if (!isSearching) return;
        let cancelled = false;
        const load = async () => {
            const lists = await Promise.all(
                categories.map((category) => fetchItemsByCategoryCached(category.id).catch(() => [] as IItem[]))
            );
            if (!cancelled) setPool(lists.flat());
        };
        void load();
        return () => {
            cancelled = true;
        };
    }, [isSearching, categories, revision]);

    const matches = useMemo(() => {
        if (!isSearching) return [];
        const seen = new Set<string>();
        return [...extraItems, ...pool].filter((item) => {
            if (seen.has(item.id) || !isNameMatch(item.item_name, query)) return false;
            seen.add(item.id);
            return true;
        });
    }, [isSearching, extraItems, pool, query]);

    return { query, setQuery, isSearching, matches };
};
