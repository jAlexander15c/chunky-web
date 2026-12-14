import { useInventoryRevision } from "@/helpers/inventory-live";
import { useCallback, useEffect, useState } from "react";

import {
    HttpError,
    changeGestionModifierAvailability,
    fetchGestionModifierAvailability,
    formatCash,
    isOptionAvailable,
} from "@/helpers";
import type { IModifier } from "@/helpers";
import { OpsEmpty, OpsSkeleton } from "@/components";

interface IGestionOpcionesProps {
    token: string;
    onSessionExpired: () => void;
    /** Para mostrar en la pestaña cuántas hay agotadas. */
    onSoldOutCountChange?: (count: number) => void;
}

const countSoldOut = (modifiers: IModifier[]) =>
    modifiers.reduce((sum, modifier) => sum + modifier.options.filter((option) => !isOptionAvailable(option)).length, 0);

/**
 * Opciones de modificador agotadas (ej. se acabó la leche de avena).
 * Se guardan en nuestra base.
 * No se prenden solas al día siguiente.
 */
export const GestionOpciones = ({ token, onSessionExpired, onSoldOutCountChange }: IGestionOpcionesProps) => {
    const [modifiers, setModifiers] = useState<IModifier[]>([]);
    const [pendingIds, setPendingIds] = useState<string[]>([]);
    const [error, setError] = useState("");
    const [isLoading, setIsLoading] = useState(true);

    const revision = useInventoryRevision();
    const handleRequestError = useCallback(
        (requestError: unknown, fallback: string) => {
            if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
            setError(requestError instanceof HttpError ? requestError.message : fallback);
        },
        [onSessionExpired]
    );

    useEffect(() => {
        const controller = new AbortController();

        const loadModifiers = async () => {
            try {
                const data = await fetchGestionModifierAvailability(token, controller.signal);
                setModifiers([...data.modifiers].sort((a, b) => a.name.localeCompare(b.name, "es")));
                setError("");
            } catch (requestError) {
                if (controller.signal.aborted) return;
                handleRequestError(requestError, "No pudimos cargar las opciones.");
            } finally {
                setIsLoading(false);
            }
        };

        void loadModifiers();
        return () => controller.abort();
    }, [token, handleRequestError, revision]);

    useEffect(() => {
        onSoldOutCountChange?.(countSoldOut(modifiers));
    }, [modifiers, onSoldOutCountChange]);

    const setOptionLocally = (optionId: string, isAvailable: boolean) =>
        setModifiers((current) =>
            current.map((modifier) => ({
                ...modifier,
                options: modifier.options.map((option) => (option.id === optionId ? { ...option, isAvailable, isManuallyDisabled: !isAvailable } : option)),
            }))
        );

    // Se cambia en pantalla al instante y se deshace si el API no lo acepta
    const toggleOption = async (modifierName: string, optionId: string, optionName: string, isAvailable: boolean) => {
        if (pendingIds.includes(optionId)) return;

        setError("");
        setPendingIds((current) => [...current, optionId]);
        setOptionLocally(optionId, !isAvailable);

        try {
            await changeGestionModifierAvailability(token, optionId, !isAvailable);
        } catch (requestError) {
            setOptionLocally(optionId, isAvailable);
            handleRequestError(requestError, `No pudimos cambiar ${modifierName} ${optionName}. Quedó como estaba; intenta de nuevo.`);
        } finally {
            setPendingIds((current) => current.filter((id) => id !== optionId));
        }
    };

    return (
        <main className="ges-main">
            <p className="ges-avail-hint">
                Las opciones con receta siguen el inventario. Si apagas una manualmente, seguirá apagada hasta que la actives.
            </p>

            {error ? <p className="ges-error" role="alert">{error}</p> : null}

            {isLoading ? (
                <OpsSkeleton label="Cargando…" />
            ) : modifiers.length === 0 ? (
                <OpsEmpty title="No hay modificadores en esta tienda." />
            ) : (
                modifiers.map((modifier) => (
                    <section key={modifier.id} className="ges-avail-group" aria-labelledby={`ges-mod-${modifier.id}`}>
                        <h3 id={`ges-mod-${modifier.id}`} className="ges-avail-group__title">{modifier.name}</h3>
                        <ul className="ges-avail-list">
                            {modifier.options.map((option) => {
                                const isAvailable = isOptionAvailable(option);
                                const isPending = pendingIds.includes(option.id);

                                return (
                                    <li key={option.id} className={`ges-avail${isAvailable ? "" : " is-off"}`}>
                                        <div className="ges-avail__body">
                                            <div className="ges-avail__name">{option.name}</div>
                                            {option.isManuallyDisabled ? (
                                                <div className="ges-avail__meta">Apagado manualmente · actívalo cuando quieras ofrecerlo</div>
                                            ) : option.isOutOfStock ? (
                                                <div className="ges-avail__meta">Sin insumo · vuelve al comprar o contar</div>
                                            ) : option.price > 0 ? (
                                                <div className="ges-avail__meta">+{formatCash(option.price)}</div>
                                            ) : null}
                                        </div>
                                        <label className={`ges-check${isPending ? " is-busy" : ""}`}>
                                            <span className="ges-check__label">{isAvailable ? "Disponible" : option.isManuallyDisabled ? "Apagado manualmente" : option.isOutOfStock ? "Sin insumo" : "Agotado"}</span>
                                            <input
                                                id={`ges-option-${option.id}`}
                                                type="checkbox"
                                                checked={isAvailable}
                                                aria-label={`${modifier.name} ${option.name} disponible`}
                                                aria-busy={isPending}
                                                // Se apagó sola por falta de insumo: prenderla a mano no la devuelve
                                                disabled={isPending || option.isOutOfStock}
                                                onChange={() => void toggleOption(modifier.name, option.id, option.name, isAvailable)}
                                            />
                                        </label>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                ))
            )}
        </main>
    );
};
