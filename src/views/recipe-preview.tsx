import { useInventoryRevision } from "@/helpers/inventory-live";
import { useEffect, useState } from "react";
import { HttpError } from "@/helpers/getHttp";
import { previewRecipe, type IIntermediateInput } from "@/helpers/inventory";
import { getIntermediateUnitLabel } from "@/helpers/elaborados";

interface IPreviewProps {
    token: string;
    scope: "gestion" | "admin";
    draft: Pick<IIntermediateInput, "ingredients" | "yieldQuantity">;
    label: string;
    batch?: boolean;
    variantId?: string;
    options?: { id: string; name: string }[];
}

export const RecipePreview = ({ token, scope, draft, label, batch, variantId, options }: IPreviewProps) => {
    const revision = useInventoryRevision();
    const [optionIds, setOptionIds] = useState<string[]>([]);
    const [result, setResult] = useState<Awaited<ReturnType<typeof previewRecipe>> | null>(null);
    const [error, setError] = useState("");
    const { ingredients, yieldQuantity } = draft;
    const ready = ingredients.length > 0 && Number(yieldQuantity) > 0 && ingredients.every((i) => Number(i.quantity) > 0);
    useEffect(() => {
        if (!ready) return;
        const controller = new AbortController();
        const timer = window.setTimeout(() => {
            setResult(null);
            setError("");
            previewRecipe(token, scope, {
                ingredients, yieldQuantity, quantity: batch ? yieldQuantity : "1", variantId, optionIds,
            }, controller.signal)
                .then((value) => { if (!controller.signal.aborted) setResult(value); })
                .catch((reason) => {
                    if (!controller.signal.aborted) setError(reason instanceof HttpError ? reason.message : "No pudimos calcular el consumo.");
                });
        }, 250);
        return () => { window.clearTimeout(timer); controller.abort(); };
    }, [token, scope, ready, ingredients, yieldQuantity, batch, variantId, optionIds, options, revision]);
    if (!ready) return <p className="ropt-hint">Completa el rendimiento y las cantidades para ver el descuento.</p>;
    return (
        <details className="recipe-preview">
            <summary>{label} se descuenta…</summary>
            {options?.length ? (
                <fieldset>
                    <legend>Probar opciones</legend>
                    {options.map((option) => (
                        <label key={option.id}>
                            <input type="checkbox" checked={optionIds.includes(option.id)}
                                onChange={(event) => setOptionIds(event.target.checked ? [...optionIds, option.id] : optionIds.filter((id) => id !== option.id))} />
                            {option.name}
                        </label>
                    ))}
                </fieldset>
            ) : null}
            {result ? <>
                <ul>{result.consumption.map((line, index) => (
                    <li key={index}><span>{line.name}</span><b>{line.quantity} {getIntermediateUnitLabel(line.unit)}</b></li>
                ))}</ul>
                <small>Alcanza para {result.maximum} {batch ? (result.maximum === "1" ? "tanda" : "tandas") : (result.maximum === "1" ? "unidad" : "unidades")} · Limita {result.limitingIngredient}</small>
            </> : <p>{error || "Calculando…"}</p>}
        </details>
    );
};
