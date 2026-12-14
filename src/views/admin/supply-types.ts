import type { ISupplyStatus, ISupplySubcategory, SupplyCategory } from "@/helpers";

/* ============ Tipos de insumo (subcategorías) ============ */

export const NO_TYPE_LABEL = "Sin tipo";

/** Filtro de tipo: todos, uno en concreto o los que no tienen. */
export type SupplyTypeFilter = number | "todos" | "sin-tipo";

/** Etiqueta de la fila de tipos: en alimento se dice "Tipo de alimento"; en las otras, "Tipo". */
export const getTypeFilterLabel = (category: SupplyCategory) => (category === "alimento" ? "Tipo de alimento" : "Tipo");

export const getTypesSheetTitle = (category: SupplyCategory) => (category === "alimento" ? "Tipos de alimento" : "Tipos");

/** Cuántos insumos hay por tipo y cuántos sin tipo, con lo que está cargado. */
export const countSuppliesByType = (supplies: ISupplyStatus[]) => {
    const byId = new Map<number, number>();
    let none = 0;
    supplies.forEach((supply) => {
        if (supply.subcategoryId == null) {
            none += 1;
            return;
        }
        byId.set(supply.subcategoryId, (byId.get(supply.subcategoryId) ?? 0) + 1);
    });
    return { byId, none };
};

export const filterSuppliesByType = (supplies: ISupplyStatus[], filter: SupplyTypeFilter) => {
    if (filter === "todos") return supplies;
    if (filter === "sin-tipo") return supplies.filter((supply) => supply.subcategoryId == null);
    return supplies.filter((supply) => supply.subcategoryId === filter);
};

export interface ISupplyGroup {
    key: string;
    label: string;
    supplies: ISupplyStatus[];
}

/**
 * Agrupa por tipo sin cambiar el orden de adentro. Los grupos siguen el orden de `subcategories`
 * (el del API); los tipos que esa lista no trae van por nombre y "Sin tipo" va al final.
 */
export const groupSuppliesByType = (supplies: ISupplyStatus[], subcategories: ISupplySubcategory[]): ISupplyGroup[] => {
    const groups = new Map<string, ISupplyGroup>();
    let noType: ISupplyGroup | undefined;

    supplies.forEach((supply) => {
        if (supply.subcategoryId == null) {
            noType ??= { key: "sin-tipo", label: NO_TYPE_LABEL, supplies: [] };
            noType.supplies.push(supply);
            return;
        }
        const key = `tipo-${supply.subcategoryId}`;
        const known = subcategories.find((subcategory) => subcategory.id === supply.subcategoryId);
        const group = groups.get(key) ?? { key, label: known?.name ?? supply.subcategoryName ?? NO_TYPE_LABEL, supplies: [] };
        group.supplies.push(supply);
        groups.set(key, group);
    });

    const position = (key: string) => subcategories.findIndex((subcategory) => `tipo-${subcategory.id}` === key);
    const ordered = [...groups.values()].sort((a, b) => {
        const posA = position(a.key);
        const posB = position(b.key);
        if (posA !== -1 && posB !== -1) return posA - posB;
        if (posA !== -1) return -1;
        if (posB !== -1) return 1;
        return a.label.localeCompare(b.label, "es");
    });

    return noType ? [...ordered, noType] : ordered;
};

export interface ISupplyPageGroup extends ISupplyGroup {
    /** Cuántos tiene el grupo en total, no solo en esta página. */
    total: number;
}

/**
 * La página `page` de la lista de grupos puesta en fila: cada grupo lleva solo sus filas de esa página,
 * así un grupo que sigue en la página siguiente repite su encabezado.
 */
export const getGroupedPage = (groups: ISupplyGroup[], page: number, pageSize: number): ISupplyPageGroup[] => {
    const start = (page - 1) * pageSize;
    const end = start + pageSize;
    const result: ISupplyPageGroup[] = [];
    let offset = 0;

    groups.forEach((group) => {
        const from = Math.max(start - offset, 0);
        const to = Math.min(end - offset, group.supplies.length);
        if (from < to) result.push({ ...group, supplies: group.supplies.slice(from, to), total: group.supplies.length });
        offset += group.supplies.length;
    });

    return result;
};
