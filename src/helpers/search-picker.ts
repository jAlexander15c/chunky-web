/** Una opción de un selector con búsqueda: lo que se ve y lo que también sirve para encontrarla. */
export interface IPickerOption<T> {
    id: T;
    label: string;
    /** Texto chico bajo el nombre (categoría, unidad…). También se busca en él. */
    detail?: string;
    /** Texto a la derecha (existencias, precio…). No se busca. */
    hint?: string;
}

/** En el teléfono se ven las opciones sin tener que desplazarse dentro del diálogo. */
export const DEFAULT_PICKER_LIMIT = 6;

/** Sin tildes ni mayúsculas: "azucar" encuentra "Azúcar". */
export const normalizeSearchText = (text: string) =>
    text
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLocaleLowerCase("es")
        .trim();

/**
 * Las opciones que coinciden con lo escrito, hasta `limit`. Cada palabra tiene que aparecer
 * en el nombre o en el detalle; primero van las que empiezan con lo escrito.
 */
export const getPickerMatches = <T>(options: IPickerOption<T>[], query: string, limit = DEFAULT_PICKER_LIMIT) => {
    const words = normalizeSearchText(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return options.slice(0, limit);

    const matches = options.filter((option) => {
        const text = normalizeSearchText(`${option.label} ${option.detail ?? ""}`);
        return words.every((word) => text.includes(word));
    });
    const startsWithQuery = (option: IPickerOption<T>) => normalizeSearchText(option.label).startsWith(words[0]);
    return [...matches.filter(startsWithQuery), ...matches.filter((option) => !startsWithQuery(option))].slice(0, limit);
};
