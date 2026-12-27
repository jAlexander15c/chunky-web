import { DialogHead } from "@/components/dialog-head";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import { HttpError } from "@/helpers";
import { previewQuickActivation, quickActivateProduct } from "@/helpers/inventory";
import type { IQuickActivationLine, IQuickActivationOption } from "@/helpers/inventory";
import { useModalLock } from "@/hooks/useModalLock";

/** Lo más común para reponer un día; otro número se escribe a mano. */
const UNIT_CHOICES = [5, 10, 20];
const MAX_UNITS = 99;

const quantityFormatter = new Intl.NumberFormat("es-PA", { maximumFractionDigits: 2 });
const formatQuantity = (value: string, unit: string) => `${quantityFormatter.format(Number(value))} ${unit}`;

/**
 * Activación rápida de un producto que se prepara al momento: se elige cuántos se quieren vender
 * y se registra, como ajuste de conteo, solo lo que falta de cada insumo. El producto vuelve a aparecer.
 */
export const QuickActivationDialog = ({
    token,
    product,
    scope = "gestion",
    limitingIngredient,
    onSaved,
    onClose,
}: {
    token: string;
    product: { variantId: string; name: string };
    scope?: "admin" | "gestion";
    /** El insumo que lo apagó, para explicar por qué no aparece. */
    limitingIngredient?: string | null;
    onSaved: () => Promise<void> | void;
    onClose: () => void;
}) => {
    const [units, setUnits] = useState("10");
    const [optionId, setOptionId] = useState<string | null>(null);
    const [options, setOptions] = useState<IQuickActivationOption[]>([]);
    const [preview, setPreview] = useState<{ key: string; lines: IQuickActivationLine[] } | null>(null);
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);
    // Estable mientras no cambie lo elegido: un reintento tras perder la respuesta no suma dos veces
    const request = useRef<{ key: string; id: string } | null>(null);
    const buttonClass = scope === "gestion" ? "ges-btn" : "adm-btn";

    const amount = Number(units);
    const isAmountValid = Number.isInteger(amount) && amount >= 1 && amount <= MAX_UNITS;
    const optionIds = optionId ? [optionId] : [];
    const optionKey = optionIds.join(",");
    const selectionKey = amount + "|" + optionKey;
    // Solo cuenta la vista previa de lo que está elegido ahora
    const lines = isAmountValid && preview?.key === selectionKey ? preview.lines : null;

    useEffect(() => {
        if (!isAmountValid) return;
        const controller = new AbortController();
        const key = amount + "|" + optionKey;
        previewQuickActivation(token, product.variantId, amount, optionKey ? [optionKey] : [], scope, controller.signal)
            .then((result) => {
                setPreview({ key, lines: result.lines });
                setOptions(result.options);
                setError("");
            })
            .catch((requestError) => {
                if (controller.signal.aborted) return;
                setError(requestError instanceof HttpError ? requestError.message : "No se pudo calcular lo que falta.");
            });
        return () => controller.abort();
    }, [token, product.variantId, amount, isAmountValid, optionKey, scope]);

    const stepUnits = (delta: number) => setUnits(String(Math.min(MAX_UNITS, Math.max(1, (isAmountValid ? amount : 0) + delta))));
    const missing = lines?.filter((line) => Number(line.added) > 0) ?? [];

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!isAmountValid) return setError(`Escribe cuántos quieres poder vender, de 1 a ${MAX_UNITS}.`);
        if (request.current?.key !== selectionKey) request.current = { key: selectionKey, id: crypto.randomUUID() };
        setIsSending(true);
        setError("");
        try {
            await quickActivateProduct(token, product.variantId, amount, optionIds, request.current.id, scope);
            await onSaved();
            onClose();
        } catch (requestError) {
            setError(requestError instanceof HttpError ? requestError.message : "No se pudo activar el producto.");
            setIsSending(false);
        }
    };

    const dialog = useRef<HTMLDivElement>(null);
    useUnsavedChanges(dialog, units !== "10" || optionId !== null, isSending);
    useModalLock(dialog, isSending ? undefined : onClose);

    return (
        <div className="dlg" ref={dialog} role="dialog" aria-modal="true" aria-label={`Activar rápido ${product.name}`}>
            <form className="dlg__panel lot" onSubmit={submit}>
                <DialogHead onClose={onClose} disabled={isSending}>Activar rápido</DialogHead>
                <div className="lot__chosen">
                    <span>
                        <b>{product.name}</b>
                        <small>{limitingIngredient ? `No aparece: según el sistema falta ${limitingIngredient}` : "No aparece en el menú"}</small>
                    </span>
                </div>

                <div className="lot__fields lot__fields--stack">
                    {options.length ? (
                        <div>
                            <span className="lot__label" id="qa-option-label">¿Con qué opción?</span>
                            <div className="qa__options" role="group" aria-labelledby="qa-option-label">
                                <button type="button" className="lot__day" aria-pressed={optionId === null} onClick={() => setOptionId(null)}>
                                    Receta normal
                                </button>
                                {options.map((option) => (
                                    <button key={option.id} type="button" className="lot__day" aria-pressed={optionId === option.id} onClick={() => setOptionId(option.id)}>
                                        {option.name}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : null}
                    <div>
                        <label className="lot__label" htmlFor="qa-units">¿Cuántos quieres poder vender?</label>
                        <div className="lot__stepper">
                            <button type="button" className="lot__step" aria-label="Uno menos" disabled={!isAmountValid || amount <= 1} onClick={() => stepUnits(-1)}>
                                −
                            </button>
                            <input
                                id="qa-units"
                                className="dlg__input"
                                type="text"
                                inputMode="numeric"
                                value={units}
                                onChange={(event) => setUnits(event.target.value.replace(/\D/g, "").slice(0, 2))}
                            />
                            <button type="button" className="lot__step" aria-label="Uno más" disabled={isAmountValid && amount >= MAX_UNITS} onClick={() => stepUnits(1)}>
                                +
                            </button>
                        </div>
                        <div className="qa__presets" role="group" aria-label="Atajos">
                            {UNIT_CHOICES.map((choice) => (
                                <button key={choice} type="button" className="lot__day" aria-pressed={amount === choice} onClick={() => setUnits(String(choice))}>
                                    {choice}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <span className="lot__label">Lo que se registra</span>
                {lines === null ? (
                    <p className="dlg__hint">{isAmountValid ? "Calculando…" : "Elige cuántos."}</p>
                ) : (
                    <ul className="qa__lines" aria-live="polite">
                        {lines.map((line) => {
                            const adds = Number(line.added) > 0;
                            return (
                                <li key={line.supplyId}>
                                    <span>
                                        <b>{line.name}</b>
                                        <small>Hay {formatQuantity(line.available, line.unit)} · necesita {formatQuantity(line.needed, line.unit)}</small>
                                    </span>
                                    <em className={adds ? "qa__tag qa__tag--add" : "qa__tag"}>{adds ? `+ ${formatQuantity(line.added, line.unit)}` : "Alcanza"}</em>
                                </li>
                            );
                        })}
                    </ul>
                )}

                <p className="dlg__hint">Se guarda como ajuste de conteo con tu nombre y se ve en Movimientos. Lo que ya alcanza no se toca.</p>

                {error ? <p className="dlg__error" role="alert">{error}</p> : null}

                <div className="dlg__actions">
                    <button type="button" className={buttonClass} data-discard-close="true" onClick={onClose} disabled={isSending}>
                        Cancelar
                    </button>
                    <button type="submit" className={`${buttonClass} ${buttonClass}--solid`} disabled={isSending || lines === null}>
                        {isSending ? "Guardando…" : missing.length ? `Registrar y prender · ${amount}` : `Prender · ${amount}`}
                    </button>
                </div>
            </form>
        </div>
    );
};
