/* ============ Lo que ya no se usa / ya no se prepara ============ */

/** Insumos, productos de inventario y productos del menú comparten la marca; null o ausente = en uso. */
export interface IDiscontinuable {
    discontinuedAt?: string | null;
}

/** Receta activa que usa un insumo recién descontinuado: solo sirve para avisar. */
export interface IDiscontinuedRecipeRef {
    id: string;
    name: string;
    kind: "producto" | "elaborado";
}

export const SUPPLY_DISCONTINUED_LABEL = "Ya no se usa";
export const PRODUCT_DISCONTINUED_LABEL = "Ya no se prepara";

export const isDiscontinued = (item: IDiscontinuable) => Boolean(item.discontinuedAt);

export const getInUse = <T extends IDiscontinuable>(items: T[]) => items.filter((item) => !isDiscontinued(item));

export const getDiscontinuedOnly = <T extends IDiscontinuable>(items: T[]) => items.filter(isDiscontinued);

export const countDiscontinued = (items: IDiscontinuable[]) => items.filter(isDiscontinued).length;

/** Los descontinuados van al final sin alterar el orden de cada grupo. */
export const sortDiscontinuedLast = <T extends IDiscontinuable>(items: T[]) => [
    ...items.filter((item) => !isDiscontinued(item)),
    ...items.filter(isDiscontinued),
];

const MONTHS_SHORT = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sept.", "oct.", "nov.", "dic."];
const PANAMA_OFFSET_MS = 5 * 60 * 60 * 1000;

/** "desde el 2 de dic." con el día de Panamá (UTC-5, sin horario de verano). Cadena vacía si la fecha no sirve. */
export const formatDiscontinuedSince = (value: string | null | undefined) => {
    if (!value) return "";
    const time = new Date(value).getTime();
    if (Number.isNaN(time)) return "";
    const local = new Date(time - PANAMA_OFFSET_MS);
    return `desde el ${local.getUTCDate()} de ${MONTHS_SHORT[local.getUTCMonth()]}`;
};

/**
 * Lo que un selector puede ofrecer: lo que está en uso, más lo descontinuado que ya estaba elegido
 * (para que se vea y se pueda quitar).
 */
export const getPickable = <T extends IDiscontinuable>(items: T[], isSelected: (item: T) => boolean) =>
    items.filter((item) => !isDiscontinued(item) || isSelected(item));

/** Nombre para un selector: lo descontinuado que sigue elegido lo dice ("ya no se prepara" en productos). */
export const getPickLabel = (name: string, item: IDiscontinuable, reason = "ya no se usa") =>
    isDiscontinued(item) ? `${name} (${reason})` : name;

/** "Lo usa la receta de "X" (y 2 más)." para el aviso al descontinuar un insumo; null si no hay recetas. */
export const getRecipesNotice = (recipes: IDiscontinuedRecipeRef[]) => {
    if (recipes.length === 0) return null;
    const rest = recipes.length - 1;
    const more = rest === 0 ? "" : rest === 1 ? " (y 1 más)" : ` (y ${rest} más)`;
    return `Lo usa la receta de "${recipes[0].name}"${more}. La receta sigue igual; revísala si ya no lo lleva.`;
};
