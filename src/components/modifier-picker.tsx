import { useId, useState } from "react";
import type { ReactNode } from "react";
import { PiCaretDownBold, PiCheckBold, PiMinusBold, PiPlusBold } from "react-icons/pi";

import { capitalizeFirst, formatPrice, getInitialOpenModifierIds, getModifierSummary, getOpenIdsAfterPick, hasModifierChoice, isCollapsibleModifier, isOptionAvailable, isRepeatableModifier, isSingleOptionModifier, MAX_MODIFIER_REPEAT, setRepeatedOption, toCartModifier } from "@/helpers";
import type { ICartModifier, IModifier, IModifierOption } from "@/helpers";

interface IModifierPickerProps {
    modifiers: IModifier[];
    chosen: ICartModifier[];
    onChange: (next: ICartModifier[]) => void;
    /** El equipo ve por qué no está (apagada o sin insumo); el cliente solo ve "Agotado". */
    showSoldOutReason?: boolean;
    /** Cada grupo pide una opcion (la pasta en la Caja); quien lo usa no deja agregar sin ellas. */
    isEveryGroupRequired?: boolean;
    /** "matcha": la hoja del Matcha Latte (papel crema, filas con el precio a la derecha). Sin él, el estilo de siempre. */
    theme?: "matcha";
}

const getSoldOutLabel = (option: IModifierOption, showReason: boolean) =>
    showReason && option.isManuallyDisabled ? "Apagado manualmente" : showReason && option.isOutOfStock ? "Sin insumo" : "Agotado";

const getExtraLabel = (option: IModifierOption) => (option.price > 0 ? `+${formatPrice(option.price)}` : "");

/** En la hoja de matcha el precio siempre se lee: lo que no cuesta dice "Incluida". */
const getMatchaPriceLabel = (option: IModifierOption) => (option.price > 0 ? `+${formatPrice(option.price)}` : "Incluida");

/**
 * Modificadores de Loyverse: todos opcionales. Uno con una sola opcion se muestra como casilla;
 * con varias, se elige una (tocar la elegida la quita). Loyverse no distingue obligatorios.
 * Las opciones agotadas se ven, tachadas y con "Agotado", pero no se pueden elegir.
 * Los repetibles (Endulzante) eligen una opción y la cuentan con − / + hasta MAX_MODIFIER_REPEAT.
 */
export const ModifierPicker = ({ modifiers, chosen, onChange, showSoldOutReason = false, isEveryGroupRequired = false, theme }: IModifierPickerProps) => {
    const isMatcha = theme === "matcha";
    const baseId = useId();
    // Grupos plegables abiertos. Se recalcula solo cuando cambia la lista de grupos (llegan después de abrir la hoja)
    const modifiersKey = modifiers.map((modifier) => modifier.id).join("|");
    const [openState, setOpenState] = useState(() => ({ key: modifiersKey, ids: getInitialOpenModifierIds(modifiers, chosen, isEveryGroupRequired) }));
    let openIds = openState.ids;
    if (openState.key !== modifiersKey) {
        openIds = getInitialOpenModifierIds(modifiers, chosen, isEveryGroupRequired);
        setOpenState({ key: modifiersKey, ids: openIds });
    }
    const toggleOpen = (modifierId: string) =>
        setOpenState({ key: modifiersKey, ids: openIds.includes(modifierId) ? openIds.filter((id) => id !== modifierId) : [...openIds, modifierId] });

    const getChosenOptionId = (modifierId: string) =>
        chosen.find((entry) => entry.modifierId === modifierId)?.modifierOptionId;

    const getRepeatCount = (modifier: IModifier, option: IModifierOption) =>
        chosen.filter((entry) => entry.modifierId === modifier.id && entry.modifierOptionId === option.id).length;

    const toggleOption = (modifier: IModifier, option: IModifierOption) => {
        const withoutModifier = chosen.filter((entry) => entry.modifierId !== modifier.id);
        const wasChosen = getChosenOptionId(modifier.id) === option.id;
        const next = wasChosen ? withoutModifier : [...withoutModifier, toCartModifier(modifier, option)];
        onChange(next);
        // Elegir en un grupo plegable lo cierra (y abre el siguiente sin elegir); quitar la elección no
        if (!isMatcha && !wasChosen && isCollapsibleModifier(modifier)) {
            setOpenState({ key: modifiersKey, ids: getOpenIdsAfterPick(modifiers, next, openIds, modifier.id, isEveryGroupRequired) });
        }
    };

    /** La opción queda N veces (N entradas idénticas); elegir otra opción del mismo modificador reemplaza las anteriores. */
    const setRepeatCount = (modifier: IModifier, option: IModifierOption, count: number) =>
        onChange(setRepeatedOption(chosen, modifier, option, count));

    const renderCounts = (modifier: IModifier) => (
        <div className={isMatcha ? "mx-sweets" : "modifier-counts"}>
            {modifier.options.map((option) => {
                const count = getRepeatCount(modifier, option);
                const isSoldOut = !isOptionAvailable(option);
                const canAdd = count < MAX_MODIFIER_REPEAT && !(isSoldOut && count === 0);
                const priceLabel = isMatcha ? getMatchaPriceLabel(option) : getExtraLabel(option);
                return (
                    <div key={option.id} className={isMatcha ? "mx-sweet" : `modifier-count ${count > 0 ? "modifier-count--on" : ""}`}>
                        <span className={isMatcha ? "mx-sweet__name" : "modifier-count__name"}>
                            {isSoldOut ? <s>{option.name}</s> : option.name}
                            {isSoldOut ? (
                                <small>{getSoldOutLabel(option, showSoldOutReason)}</small>
                            ) : (
                                priceLabel && <small>{option.price > 0 ? `${priceLabel} cada una` : priceLabel}</small>
                            )}
                        </span>
                        <div className={isMatcha ? "mx-step" : "stepper stepper--sm"} role="group" aria-label={`Cantidad de ${option.name}`}>
                            <button
                                type="button"
                                className={isMatcha ? "mx-step__button" : "stepper__button"}
                                onClick={() => setRepeatCount(modifier, option, count - 1)}
                                disabled={count === 0}
                                aria-label={`Quitar ${option.name}`}
                            >
                                <PiMinusBold aria-hidden />
                            </button>
                            <span className={isMatcha ? "mx-step__value" : "stepper__value"} aria-live="polite">{count}</span>
                            <button
                                type="button"
                                className={isMatcha ? "mx-step__button" : "stepper__button"}
                                onClick={() => setRepeatCount(modifier, option, count + 1)}
                                disabled={!canAdd}
                                aria-label={`Agregar ${option.name}`}
                            >
                                <PiPlusBold aria-hidden />
                            </button>
                        </div>
                    </div>
                );
            })}
        </div>
    );

    const renderChips = (modifier: IModifier) => {
        const chosenOptionId = getChosenOptionId(modifier.id);
        return (
            <div className="opts__chips">
                {modifier.options.map((option) => {
                    const isChecked = chosenOptionId === option.id;
                    const isSoldOut = !isOptionAvailable(option);
                    return (
                        <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={isChecked}
                            aria-disabled={(!isChecked && isSoldOut) || undefined}
                            disabled={!isChecked && isSoldOut}
                            className={`opt-chip ${isChecked ? "opt-chip--on" : ""} ${isSoldOut ? "opt-chip--sold" : ""}`}
                            onClick={() => toggleOption(modifier, option)}
                        >
                            {isChecked && <PiCheckBold aria-hidden />}
                            {isSoldOut ? <s>{option.name}</s> : option.name}
                            {isSoldOut ? (
                                <span className="opt-chip__sold">{getSoldOutLabel(option, showSoldOutReason)}</span>
                            ) : (
                                option.price > 0 && <small>{getExtraLabel(option)}</small>
                            )}
                        </button>
                    );
                })}
            </div>
        );
    };

    /** Grupo plegable (más de 3 opciones): cabecera con lo elegido y el cuerpo que se abre y se cierra. */
    const renderAccordion = (modifier: IModifier, body: ReactNode) => {
        const isOpen = openIds.includes(modifier.id);
        const summary = getModifierSummary(modifier, chosen);
        const isMissing = isEveryGroupRequired && !hasModifierChoice(modifier, chosen);
        const panelId = `${baseId}-${modifier.id}`;
        return (
            <div key={modifier.id} className={`opts__group opts__group--acc ${isOpen ? "opts__group--open" : ""}`} role="group" aria-label={modifier.name}>
                <button type="button" className="opts__head" aria-expanded={isOpen} aria-controls={panelId} onClick={() => toggleOpen(modifier.id)}>
                    {summary && <span className="opts__ok" aria-hidden><PiCheckBold /></span>}
                    <span className="opts__head-name">{modifier.name}</span>
                    {isMissing ? (
                        <span className="opts__need">Falta</span>
                    ) : (
                        <span className="opts__head-val">
                            {summary ? `${summary.text}${summary.price > 0 ? ` · +${formatPrice(summary.price)}` : ""}` : isEveryGroupRequired ? "Ninguna" : "Opcional"}
                        </span>
                    )}
                    <PiCaretDownBold className="opts__chev" aria-hidden />
                </button>
                <div id={panelId} className="opts__panel" hidden={!isOpen}>{body}</div>
            </div>
        );
    };

    return (
        <>
            {modifiers.map((modifier) => {
                const chosenOptionId = getChosenOptionId(modifier.id);

                if (isRepeatableModifier(modifier)) {
                    if (!isMatcha && isCollapsibleModifier(modifier)) return renderAccordion(modifier, renderCounts(modifier));
                    return (
                        <fieldset key={modifier.id} className={isMatcha ? "mx-group" : "opts__group"}>
                            <legend className={isMatcha ? "mx-group__title" : "opts__legend"}>
                                {isMatcha ? capitalizeFirst(modifier.name.trim()) : modifier.name}
                                {isMatcha ? <small>{`hasta ${MAX_MODIFIER_REPEAT}`}</small> : <span>{`hasta ${MAX_MODIFIER_REPEAT}`}</span>}
                            </legend>
                            {renderCounts(modifier)}
                        </fieldset>
                    );
                }

                if (isSingleOptionModifier(modifier)) {
                    const option = modifier.options[0];
                    const isChecked = chosenOptionId === option.id;
                    const isSoldOut = !isOptionAvailable(option);

                    if (isMatcha) {
                        return (
                            <div key={modifier.id} className="mx-group mx-group--check">
                                <button
                                    type="button"
                                    role="checkbox"
                                    aria-checked={isChecked}
                                    disabled={!isChecked && isSoldOut}
                                    className="mx-row"
                                    onClick={() => toggleOption(modifier, option)}
                                >
                                    <span className="mx-row__name">
                                        <span className="mx-dot mx-dot--box" aria-hidden>{isChecked && <PiCheckBold />}</span>
                                        <span className="mx-row__script">{isSoldOut ? <s>{option.name}</s> : option.name}</span>
                                    </span>
                                    <span className="mx-row__price">{isSoldOut ? getSoldOutLabel(option, showSoldOutReason) : getMatchaPriceLabel(option)}</span>
                                </button>
                            </div>
                        );
                    }

                    return (
                        <label key={modifier.id} className={`modifier-check ${isChecked ? "modifier-check--on" : ""}`}>
                            <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={!isChecked && isSoldOut}
                                onChange={() => toggleOption(modifier, option)}
                            />
                            <span className="modifier-check__box" aria-hidden>
                                <PiCheckBold />
                            </span>
                            <span className="modifier-check__name">{modifier.name} {option.name}</span>
                            {isSoldOut ? <span className="modifier-check__price">{getSoldOutLabel(option, showSoldOutReason)}</span> : option.price > 0 && <span className="modifier-check__price">{getExtraLabel(option)}</span>}
                        </label>
                    );
                }

                if (isMatcha) {
                    return (
                        <div key={modifier.id} className="mx-group">
                            <h3 className="mx-group__title">
                                {capitalizeFirst(modifier.name.trim())}
                                <small>elige una</small>
                            </h3>
                            <div className="mx-rows" role="radiogroup" aria-label={modifier.name}>
                                {modifier.options.map((option) => {
                                    const isChecked = chosenOptionId === option.id;
                                    const isSoldOut = !isOptionAvailable(option);
                                    return (
                                        <button
                                            key={option.id}
                                            type="button"
                                            role="radio"
                                            aria-checked={isChecked}
                                            disabled={!isChecked && isSoldOut}
                                            className="mx-row"
                                            onClick={() => toggleOption(modifier, option)}
                                        >
                                            <span className="mx-row__name">
                                                <span className="mx-dot" aria-hidden />
                                                {isSoldOut ? <s>{option.name}</s> : option.name}
                                            </span>
                                            <span className="mx-row__price">{isSoldOut ? getSoldOutLabel(option, showSoldOutReason) : getMatchaPriceLabel(option)}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    );
                }

                if (isCollapsibleModifier(modifier)) return renderAccordion(modifier, renderChips(modifier));

                return (
                    <fieldset key={modifier.id} className="opts__group">
                        <legend className="opts__legend">
                            {modifier.name}
                            <span>{isEveryGroupRequired ? "elige una" : "elige una, opcional"}</span>
                        </legend>
                        {renderChips(modifier)}
                    </fieldset>
                );
            })}
        </>
    );
};
