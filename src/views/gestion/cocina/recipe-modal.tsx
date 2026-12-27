import { useEffect, useRef, useState } from "react";

import { OpsSkeleton } from "@/components";
import { HttpError } from "@/helpers";
import { fetchRecipeView } from "@/helpers/inventory";
import type { IRecipeView } from "@/helpers/inventory";
import { useModalLock } from "@/hooks/useModalLock";
import { getLineDetails } from "./helpers";
import type { KitchenLine } from "./helpers";
import { DialogHead } from "@/components/dialog-head";

/** "Ver receta": lo que lleva la línea con sus opciones, ya multiplicado. Solo lectura. */
export const KitchenRecipeModal = ({ token, line, onClose }: { token: string; line: KitchenLine; onClose: () => void }) => {
    const [recipe, setRecipe] = useState<IRecipeView | null>(null);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        fetchRecipeView(token, line.variantId ?? "", line.modifierOptionIds ?? [], line.quantity, controller.signal)
            .then((data) => setRecipe(data.recipe))
            .catch((requestError) => {
                if (!controller.signal.aborted)
                    setError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar la receta.");
            });
        return () => controller.abort();
    }, [token, line]);

    const details = getLineDetails(line);

    const dialog = useRef<HTMLDivElement>(null);
    useModalLock(dialog, onClose);

    return (
        <div className="ges-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={`Receta de ${line.name}`} onClick={onClose}>
            <div className="ges-modal__panel kit-recipe" onClick={(event) => event.stopPropagation()}>
                <DialogHead onClose={onClose}>
                    {line.quantity}× {line.name}
                </DialogHead>
                {details ? <p className="kit-recipe__sub">{details}</p> : null}
                {error ? <p className="ges-error" role="alert">{error}</p> : null}
                {!recipe && !error ? <OpsSkeleton label="Cargando…" /> : null}
                {recipe?.lines.map((entry) => (
                    <div key={entry.supplyId} className="kit-recipe__row">
                        <b>{entry.name}</b>
                        <strong>
                            {entry.quantity} {entry.unit}
                        </strong>
                        {entry.replaces ? (
                            <small>En lugar de {entry.replaces}</small>
                        ) : entry.fromOptions !== "0" && entry.fromRecipe !== "0" ? (
                            <small>
                                {entry.fromRecipe} {entry.unit} de la receta + {entry.fromOptions} {entry.unit} de las opciones
                            </small>
                        ) : entry.fromOptions !== "0" ? (
                            <small>Por las opciones</small>
                        ) : null}
                    </div>
                ))}
                {recipe?.removed.map((entry) => (
                    <p key={entry.name} className="kit-recipe__removed">
                        {entry.name} {entry.quantity} {entry.unit}
                    </p>
                ))}
                <button type="button" className="ges-btn ges-btn--block" onClick={onClose}>
                    Cerrar
                </button>
            </div>
        </div>
    );
};
