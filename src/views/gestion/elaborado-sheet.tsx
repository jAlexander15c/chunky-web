import { useEffect, useId, useState } from "react";

import { FullSheet, OpsSkeleton } from "@/components";
import { HttpError } from "@/helpers";
import type { ISupplyStatus } from "@/helpers";
import { getIntermediateUnitLabel } from "@/helpers/elaborados";
import { INTERMEDIATE_UNITS, createIntermediate, fetchSupplyRecipe, saveSupplyRecipe } from "@/helpers/inventory";
import type { IIntermediateInput } from "@/helpers/inventory";

import { RecipePreview } from "../recipe-preview";
import { RecipeIngredients } from "./recipe-ingredients";
import type { IRecipeIngredient } from "./recipe-ingredients";

interface IElaboradoForm {
    preparationMode: "MADE_TO_ORDER" | "BATCH";
    name: string;
    unit: string;
    yieldQuantity: string;
    minStock: string;
    shelfLifeDays: string;
    ingredients: IRecipeIngredient[];
}

const BLANK: IElaboradoForm = { preparationMode: "BATCH", name: "", unit: "g", yieldQuantity: "", minStock: "0", shelfLifeDays: "", ingredients: [] };

const decimalInput = (value: string) => value.replace(",", ".");

/** Lo que el formulario manda al API, o el primer problema que lo impide. */
const getInput = (form: IElaboradoForm): IIntermediateInput | string => {
    if (form.name.trim().length < 2) return "Escribe el nombre de la preparación.";
    if (!(Number(form.yieldQuantity) > 0)) return "Escribe cuánto rinde la receta.";
    if (!form.ingredients.length) return "Agrega al menos un ingrediente.";
    if (form.ingredients.some((entry) => !(Number(entry.quantity) > 0))) return "Cada ingrediente necesita una cantidad.";
    const days = form.preparationMode === "BATCH" && form.shelfLifeDays.trim() ? Number(form.shelfLifeDays) : null;
    if (days !== null && !(Number.isInteger(days) && days >= 1)) return "Los días que dura son un número entero.";
    return {
        preparationMode: form.preparationMode,
        name: form.name.trim(),
        unit: form.unit,
        yieldQuantity: form.yieldQuantity,
        minStock: form.preparationMode === "BATCH" ? form.minStock.trim() || "0" : "0",
        shelfLifeDays: days,
        ingredients: form.ingredients.map(({ inventoryItemId, quantity, unit }) => ({ inventoryItemId, quantity, unit })),
    };
};

interface IElaboradoSheetProps {
    token: string;
    /** Sin id se crea uno nuevo. */
    supplyId: number | null;
    supplies: ISupplyStatus[];
    onSaved: (id: number) => Promise<void> | void;
    onClose: () => void;
}

/** Crear o editar un insumo elaborado: su unidad, cuánto rinde una tanda y qué lleva. */
export const ElaboradoSheet = ({ token, supplyId, supplies, onSaved, onClose }: IElaboradoSheetProps) => {
    const isNew = supplyId === null;
    const [form, setForm] = useState<IElaboradoForm>(BLANK);
    const [isLoading, setIsLoading] = useState(!isNew);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [baseline, setBaseline] = useState(JSON.stringify(BLANK));

    useEffect(() => {
        if (supplyId === null) return;
        const controller = new AbortController();
        fetchSupplyRecipe(token, supplyId, "gestion", controller.signal)
            .then(({ recipe }) => {
                const next = {
                    preparationMode: recipe.preparationMode,
                    name: recipe.name,
                    unit: recipe.unit,
                    yieldQuantity: recipe.yieldQuantity ?? "",
                    minStock: recipe.minStock,
                    shelfLifeDays: recipe.shelfLifeDays ? String(recipe.shelfLifeDays) : "",
                    ingredients: recipe.ingredients,
                };
                setForm(next);
                setBaseline(JSON.stringify(next));
            })
            .catch((requestError) => {
                if (!controller.signal.aborted)
                    setError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar la preparación.");
            })
            .finally(() => setIsLoading(false));
        return () => controller.abort();
    }, [token, supplyId]);

    const update = (next: Partial<IElaboradoForm>) => {
        setForm((current) => ({ ...current, ...next }));
        setError("");
    };

    const isBatch = form.preparationMode === "BATCH";
    const ingredientOptions = supplies.filter((supply) => supply.id !== supplyId);
    const unitLabel = getIntermediateUnitLabel(form.unit);
    const formId = useId();

    return (
        <FullSheet
            title={isNew ? "Nueva preparación" : form.name || "Preparación"}
            onClose={onClose}
            isDirty={!isLoading && JSON.stringify(form) !== baseline}
            isBusy={busy}
            // El botón va fijo abajo y envía el formulario por su id
            footer={
                isLoading
                    ? undefined
                    : () => (
                          <button type="submit" form={formId} className="ges-btn ges-btn--solid" disabled={busy}>
                              {busy ? "Guardando…" : isNew ? "Guardar y volver" : "Guardar cambios"}
                          </button>
                      )
            }
        >
            {() =>
                isLoading ? (
                    <OpsSkeleton label="Cargando…" />
                ) : (
                    <form
                        id={formId}
                        className="ges-rec-sheet"
                        onSubmit={(event) => {
                            event.preventDefault();
                            const input = getInput(form);
                            if (typeof input === "string") return setError(input);
                            setBusy(true);
                            void (supplyId === null
                                ? createIntermediate(token, input, "gestion")
                                : saveSupplyRecipe(token, supplyId, input, "gestion")
                            )
                                .then(async ({ recipe }) => {
                                    await onSaved(recipe.supplyId);
                                    onClose();
                                })
                                .catch((requestError) =>
                                    setError(requestError instanceof HttpError ? requestError.message : "No pudimos guardar la preparación.")
                                )
                                .finally(() => setBusy(false));
                        }}
                    >
                        <label className="ges-field ges-field--sm">
                            <span>Nombre</span>
                            <input
                                value={form.name}
                                placeholder="Ganache de chocolate"
                                maxLength={80}
                                onChange={(event) => update({ name: event.target.value })}
                            />
                        </label>
                        <fieldset className="ges-field">
                            <legend>¿Cuándo la preparas?</legend>
                            <div className="ges-rec-acts">
                                {(["MADE_TO_ORDER", "BATCH"] as const).map((mode) => (
                                    <button key={mode} type="button" aria-pressed={mode === form.preparationMode}
                                        className={mode === form.preparationMode ? "ges-btn ges-btn--solid" : "ges-btn"}
                                        onClick={() => update({ preparationMode: mode })}>
                                        {mode === "BATCH" ? "Por lote" : "Al pedir"}
                                    </button>
                                ))}
                            </div>
                            <p className="ropt-hint">{isBatch ? "Registra Preparé una vez al guardar el lote. Las ventas descuentan solo lo que usan." : "La venta descuenta los ingredientes. No tienes que registrar Preparé ni contar porciones."}</p>
                        </fieldset>
                        <div className="ges-rec-head">
                            <label className="ges-field ges-field--sm">
                                <span>Se mide en</span>
                                {isNew ? (
                                    <select value={form.unit} onChange={(event) => update({ unit: event.target.value })}>
                                        {INTERMEDIATE_UNITS.map((unit) => (
                                            <option key={unit} value={unit}>
                                                {getIntermediateUnitLabel(unit)}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <p className="ges-rec-static">{unitLabel}</p>
                                )}
                            </label>
                            <label className="ges-field ges-field--sm">
                                <span>Rinde ({unitLabel})</span>
                                <input
                                    inputMode="decimal"
                                    value={form.yieldQuantity}
                                    placeholder="550"
                                    onChange={(event) => update({ yieldQuantity: decimalInput(event.target.value) })}
                                />
                            </label>
                            {isBatch ? <>
                            <label className="ges-field ges-field--sm">
                                <span>Mínimo ({unitLabel})</span>
                                <input
                                    inputMode="decimal"
                                    value={form.minStock}
                                    onChange={(event) => update({ minStock: decimalInput(event.target.value) })}
                                />
                            </label>
                            <label className="ges-field ges-field--sm">
                                <span>Dura (días)</span>
                                <input
                                    inputMode="numeric"
                                    value={form.shelfLifeDays}
                                    placeholder="No vence"
                                    onChange={(event) => update({ shelfLifeDays: event.target.value.replace(/\D/g, "") })}
                                />
                            </label>
                            </> : null}
                        </div>
                        {isNew ? null : (
                            <p className="ropt-hint">La unidad no cambia: la receta y el historial dependen de ella.</p>
                        )}

                        <h3 className="ges-avail-group__title">Ingredientes para {form.yieldQuantity || "…"} {unitLabel}</h3>
                        {form.ingredients.length === 0 ? (
                            <p className="ropt-hint">Agrega los insumos y preparaciones que usas.</p>
                        ) : null}
                        <RecipeIngredients
                            ingredients={form.ingredients}
                            supplies={ingredientOptions}
                            onChange={(ingredients) => update({ ingredients })}
                        />

                        <RecipePreview token={token} scope="gestion" draft={form} batch={isBatch} label={isBatch ? "Al preparar 1 lote" : "Al usar 1 " + unitLabel} />
                        {error ? (
                            <p className="ges-error" role="alert">
                                {error}
                            </p>
                        ) : null}
                    </form>
                )
            }
        </FullSheet>
    );
};
