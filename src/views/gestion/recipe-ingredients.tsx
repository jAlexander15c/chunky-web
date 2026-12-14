import { SUPPLY_CATEGORY_LABEL } from "@/helpers";
import type { ISupplyStatus } from "@/helpers";
import { canUseInRecipe, compatibleUnits, isIntermediate } from "@/helpers/inventory";
import { isDiscontinued } from "@/helpers/discontinued";
import type { IPickerOption } from "@/helpers/search-picker";
import { SearchPicker } from "@/components/search-picker";

export interface IRecipeIngredient {
    inventoryItemId: number;
    name?: string;
    quantity: string;
    unit: string;
    baseUnit?: string;
}

interface IRecipeIngredientsProps<T extends IRecipeIngredient> {
    ingredients: T[];
    /** Lo que se puede agregar. Los elaborados salen en su propio grupo. */
    supplies: ISupplyStatus[];
    onChange: (ingredients: T[]) => void;
}

/** Filas de ingredientes (cantidad y unidad compatible) y el selector para agregar otro. Lo usan productos y elaborados. */
export const RecipeIngredients = <T extends IRecipeIngredient>({ ingredients, supplies, onChange }: IRecipeIngredientsProps<T>) => {
    const supplyOf = (id: number) => supplies.find((supply) => supply.id === id);
    const update = (index: number, next: Partial<IRecipeIngredient>) =>
        onChange(ingredients.map((entry, n) => (n === index ? { ...entry, ...next } : entry)));

    // Lo que se puede agregar, con su grupo (categoría o "Elaborado") para buscarlo también por ahí
    const addableOptions: IPickerOption<number>[] = supplies
        // Gestión ya no recibe lo que no se usa; el filtro cubre cualquier lista que lo traiga
        .filter((supply) => canUseInRecipe(supply) && !ingredients.some((entry) => entry.inventoryItemId === supply.id))
        .map((supply) => ({
            id: supply.id,
            label: supply.name,
            detail: `${isIntermediate(supply) ? (supply.preparationMode === "MADE_TO_ORDER" ? "Al pedir" : "Por tanda") : SUPPLY_CATEGORY_LABEL[supply.category]} · ${supply.unit === "unit" ? "u" : supply.unit}`,
        }));

    return (
        <>
            {ingredients.length ? (
                <ul className="ges-rec-ings">
                    {ingredients.map((ingredient, index) => {
                        const supply = supplyOf(ingredient.inventoryItemId);
                        const name = ingredient.name ?? supply?.name ?? "Insumo";
                        const baseUnit = ingredient.baseUnit ?? supply?.unit ?? ingredient.unit;
                        return (
                            <li key={ingredient.inventoryItemId} className="ges-rec-ing">
                                <b>
                                    {name}
                                    {!supply || !canUseInRecipe(supply) ? <small> · Revisar vínculo en Inventario</small> : null}
                                    {supply && isDiscontinued(supply) ? " (ya no se usa)" : ""}
                                    {supply && isIntermediate(supply) ? <small className="ges-elab-tag">{supply.preparationMode === "MADE_TO_ORDER" ? "Al pedir" : "Por tanda"}</small> : null}
                                </b>
                                <label className="ges-field ges-field--sm ges-rec-ing__qty">
                                    <span className="ges-sr-only">Cantidad de {name}</span>
                                    <input
                                        inputMode="decimal"
                                        value={ingredient.quantity}
                                        onChange={(event) => update(index, { quantity: event.target.value.replace(",", ".") })}
                                    />
                                </label>
                                <label className="ges-field ges-field--sm ges-rec-ing__unit">
                                    <span className="ges-sr-only">Unidad de {name}</span>
                                    <select value={ingredient.unit} onChange={(event) => update(index, { unit: event.target.value })}>
                                        {compatibleUnits(baseUnit).map((unit) => (
                                            <option key={unit} value={unit}>
                                                {unit === "unit" ? "u" : unit === "portion" ? "porciones" : unit}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <button
                                    type="button"
                                    className="ropt-remove"
                                    aria-label={`Quitar ${name}`}
                                    onClick={() => onChange(ingredients.filter((_, n) => n !== index))}
                                >
                                    ×
                                </button>
                            </li>
                        );
                    })}
                </ul>
            ) : null}
            {ingredients.some((entry) => ["u", "unit"].includes(entry.baseUnit ?? entry.unit)) ? (
                <p className="ropt-hint">
                    Lo que se mide en u solo acepta u. Si la receta lo usa en ml o g (ej. leche en cartón), el admin lo cambia en el
                    tablero: Inventario → Editar insumo → Cambiar a ml o g.
                </p>
            ) : null}
            <SearchPicker
                label="Agregar ingrediente"
                placeholder="Busca un insumo o preparación"
                options={addableOptions}
                value={null}
                emptyText="Ningún insumo coincide."
                onChange={(id) => {
                    const supply = id === null ? undefined : supplyOf(id);
                    if (supply)
                        onChange([
                            ...ingredients,
                            { inventoryItemId: supply.id, name: supply.name, quantity: "", unit: supply.unit, baseUnit: supply.unit } as T,
                        ]);
                }}
            />
        </>
    );
};
