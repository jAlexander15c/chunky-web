import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useRef, useState } from "react";

import { HttpError } from "@/helpers/getHttp";
import { compatibleUnits, saveOptionRules } from "@/helpers/inventory";
import { getEffectiveOptionRules } from "@/helpers/recipe-option-rules";
import type { IOptionRule, IOptionRuleInput, IOptionRuleOverride } from "@/helpers/inventory";
import type { IModifier, IModifierOption } from "@/helpers/modifiers";

import { SearchPicker } from "@/components/search-picker";
import type { IPickerOption } from "@/helpers/search-picker";
import { useModalLock } from "@/hooks/useModalLock";
import { getPickLabel, getPickable } from "@/helpers/discontinued";

import "./recipe-options.css";

/** Lo mínimo de un insumo que necesitan las reglas. */
export interface IRuleSupply {
    id: number;
    name: string;
    unit: string;
    /** Con fecha, el insumo ya no se usa: no se ofrece para reglas nuevas. */
    discontinuedAt?: string | null;
}

type RuleMode = "none" | "add" | "swap";

interface IAddRow {
    supplyId: number | "";
    quantity: string;
    unit: string;
}

interface ISwapRow {
    replacesSupplyId: number | "";
    supplyId: number | "";
    /** Vacía = la misma cantidad de cada receta. */
    quantity: string;
    unit: string;
}

const getRuleMode = (rules: IOptionRule[]): RuleMode =>
    rules.length === 0 ? "none" : rules.some((rule) => rule.replacesSupplyId !== null) ? "swap" : "add";

/** "Leche entera → Leche de almendra, misma cantidad" o "18 g Café en grano". */
const getRuleSummary = (rule: IOptionRule) =>
    rule.replacesSupplyId !== null
        ? `${rule.replacesName ?? "Insumo"} → ${rule.name}, ${rule.quantity ? `${rule.quantity} ${rule.unit}` : "misma cantidad"}`
        : `${rule.quantity} ${rule.unit} ${rule.name}`;

interface IOptionRuleModalProps {
    token: string;
    scope: "admin" | "gestion";
    variantId: string;
    modifier: IModifier;
    option: IModifierOption;
    rules: IOptionRule[];
    supplies: IRuleSupply[];
    /** Los insumos de la receta abierta van primero en "Quita de la receta". */
    recipeSupplyIds: number[];
    onSaved: (rules: IOptionRule[]) => void;
    onClose: () => void;
}

const OptionRuleModal = ({
    token,
    scope,
    variantId,
    modifier,
    option,
    rules,
    supplies,
    recipeSupplyIds,
    onSaved,
    onClose,
}: IOptionRuleModalProps) => {
    const swapRule = rules.find((rule) => rule.replacesSupplyId !== null);
    const [mode, setMode] = useState<RuleMode>(getRuleMode(rules));
    const [adds, setAdds] = useState<IAddRow[]>(() => {
        const existing = rules.filter((rule) => rule.replacesSupplyId === null);
        return existing.length
            ? existing.map((rule) => ({ supplyId: rule.supplyId, quantity: rule.quantity ?? "", unit: rule.unit }))
            : [{ supplyId: "", quantity: "", unit: "" }];
    });
    const [swap, setSwap] = useState<ISwapRow>({
        replacesSupplyId: swapRule?.replacesSupplyId ?? "",
        supplyId: swapRule?.supplyId ?? "",
        quantity: swapRule?.quantity ?? "",
        unit: swapRule?.unit ?? "",
    });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const supplyById = (id: number | "") => supplies.find((supply) => supply.id === id);
    const inRecipe = supplies.filter((supply) => recipeSupplyIds.includes(supply.id));
    const others = supplies.filter((supply) => !recipeSupplyIds.includes(supply.id));

    // Para buscar el insumo: primero los de esta receta, con su grupo en el detalle
    // Lo descontinuado no se ofrece, salvo lo que esta opción ya tiene elegido
    const chosenIds = new Set<number | "">([...adds.map((row) => row.supplyId), swap.replacesSupplyId, swap.supplyId]);
    const pickerOptions: IPickerOption<number>[] = getPickable([...inRecipe, ...others], (supply) => chosenIds.has(supply.id)).map((supply) => ({
        id: supply.id,
        label: getPickLabel(supply.name, supply),
        detail: `${recipeSupplyIds.includes(supply.id) ? "En esta receta" : "Otro insumo"} · ${supply.unit === "unit" ? "u" : supply.unit}`,
    }));

    const getInputs = (): IOptionRuleInput[] => {
        if (mode === "none") return [];
        if (mode === "swap") {
            if (!swap.replacesSupplyId || !swap.supplyId) throw new Error("Elige qué insumo sale y cuál entra.");
            return [
                {
                    supplyId: swap.supplyId,
                    replacesSupplyId: swap.replacesSupplyId,
                    quantity: swap.quantity.trim() || null,
                    unit: swap.unit || supplyById(swap.supplyId)?.unit,
                },
            ];
        }
        const rows = adds.filter((row) => row.supplyId !== "");
        if (!rows.length) throw new Error("Elige al menos un insumo para sumar.");
        if (rows.some((row) => !row.quantity.trim())) throw new Error("Indica cuánto suma cada insumo.");
        return rows.map((row) => ({
            supplyId: row.supplyId as number,
            quantity: row.quantity.trim(),
            unit: row.unit || supplyById(row.supplyId)?.unit,
        }));
    };

    const save = async () => {
        setError("");
        let inputs: IOptionRuleInput[];
        try {
            inputs = getInputs();
        } catch (validation) {
            setError((validation as Error).message);
            return;
        }
        setBusy(true);
        try {
            const result = await saveOptionRules(token, scope, option.id, inputs, variantId);
            onSaved(result.rules);
            onClose();
        } catch (requestError) {
            setError(requestError instanceof HttpError ? requestError.message : "No pudimos guardar la opción.");
        } finally {
            setBusy(false);
        }
    };

    const swapTarget = supplyById(swap.supplyId);

    const dialog = useRef<HTMLDivElement>(null);
    const [initial] = useState(() => JSON.stringify({ mode, adds, swap }));
    useUnsavedChanges(dialog, JSON.stringify({ mode, adds, swap }) !== initial, busy);
    useModalLock(dialog, busy ? undefined : onClose);

    return (
        <div className="ropt-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={`${modifier.name} · ${option.name}`}>
            <div className="ropt-modal__panel">
                <h3>
                    {modifier.name} · {option.name}
                </h3>
                <p className="ropt-hint">Los cambios que guardes aquí solo se aplican a este producto.</p>
                <div className="ropt-seg" role="radiogroup" aria-label="Qué hace esta opción">
                    {(
                        [
                            ["none", "Nada"],
                            ["add", "Suma"],
                            ["swap", "Cambia"],
                        ] as [RuleMode, string][]
                    ).map(([id, label]) => (
                        <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)}>
                            {label}
                        </button>
                    ))}
                </div>

                {mode === "none" ? (
                    <p className="ropt-hint">Esta opción no cambia la receta. Se vende sin descontar nada extra.</p>
                ) : null}

                {mode === "add" ? (
                    <div className="ropt-rows">
                        {adds.map((row, index) => {
                            const supply = supplyById(row.supplyId);
                            const update = (next: Partial<IAddRow>) =>
                                setAdds((current) => current.map((entry, n) => (n === index ? { ...entry, ...next } : entry)));
                            return (
                                <div key={index} className="ropt-row">
                                    <div className="ropt-field--grow">
                                        <SearchPicker
                                            label="Insumo o preparación"
                                            options={pickerOptions}
                                            value={row.supplyId === "" ? null : row.supplyId}
                                            limit={5}
                                            onChange={(id) => update({ supplyId: id ?? "", unit: id === null ? "" : supplyById(id)?.unit ?? "" })}
                                        />
                                    </div>
                                    <label className="ropt-field ropt-field--qty">
                                        <span>Cantidad</span>
                                        <input
                                            inputMode="decimal"
                                            value={row.quantity}
                                            placeholder="18"
                                            onChange={(event) => update({ quantity: event.target.value.replace(",", ".") })}
                                        />
                                    </label>
                                    <label className="ropt-field ropt-field--unit">
                                        <span>Unidad</span>
                                        <select value={row.unit} disabled={!supply} onChange={(event) => update({ unit: event.target.value })}>
                                            {supply ? compatibleUnits(supply.unit).map((unit) => <option key={unit} value={unit}>{unit === "unit" ? "u" : unit}</option>) : <option>—</option>}
                                        </select>
                                    </label>
                                    {adds.length > 1 ? (
                                        <button
                                            type="button"
                                            className="ropt-remove"
                                            aria-label="Quitar este insumo"
                                            onClick={() => setAdds((current) => current.filter((_, n) => n !== index))}
                                        >
                                            ×
                                        </button>
                                    ) : null}
                                </div>
                            );
                        })}
                        <button
                            type="button"
                            className="ropt-add"
                            onClick={() => setAdds((current) => [...current, { supplyId: "", quantity: "", unit: "" }])}
                        >
                            + Sumar otro insumo
                        </button>
                    </div>
                ) : null}

                {mode === "swap" ? (
                    <div className="ropt-rows">
                        <SearchPicker
                            label="Quita de la receta"
                            options={pickerOptions}
                            value={swap.replacesSupplyId === "" ? null : swap.replacesSupplyId}
                            limit={5}
                            onChange={(id) => setSwap({ ...swap, replacesSupplyId: id ?? "" })}
                        />
                        <SearchPicker
                            label="Pone en su lugar"
                            options={pickerOptions}
                            value={swap.supplyId === "" ? null : swap.supplyId}
                            limit={5}
                            onChange={(id) => setSwap({ ...swap, supplyId: id ?? "", unit: id === null ? "" : supplyById(id)?.unit ?? "" })}
                        />
                        <div className="ropt-row">
                            <label className="ropt-field ropt-field--grow">
                                <span>Cantidad</span>
                                <input
                                    inputMode="decimal"
                                    value={swap.quantity}
                                    placeholder="La misma de cada receta"
                                    onChange={(event) => setSwap({ ...swap, quantity: event.target.value.replace(",", ".") })}
                                />
                            </label>
                            {swap.quantity.trim() && swapTarget ? (
                                <label className="ropt-field ropt-field--unit">
                                    <span>Unidad</span>
                                    <select value={swap.unit} onChange={(event) => setSwap({ ...swap, unit: event.target.value })}>
                                        {compatibleUnits(swapTarget.unit).map((unit) => (
                                            <option key={unit} value={unit}>{unit === "unit" ? "u" : unit}</option>
                                        ))}
                                    </select>
                                </label>
                            ) : null}
                        </div>
                        <p className="ropt-hint">
                            Elige el mismo insumo en ambos campos para cambiar solo su cantidad. La cantidad indicada reemplaza la de la receta.
                            Vacía, conserva la misma cantidad que trae cada receta. Si un producto no lleva el insumo que se quita,
                            esta opción no descuenta nada en ese producto.
                        </p>
                    </div>
                ) : null}

                {error ? (
                    <p className="ropt-error" role="alert">
                        {error}
                    </p>
                ) : null}
                <div className="ropt-modal__acts">
                    <button type="button" className="ropt-btn" disabled={busy} data-discard-close="true" onClick={onClose}>
                        Cancelar
                    </button>
                    <button type="button" className="ropt-btn ropt-btn--solid" disabled={busy} onClick={() => void save()}>
                        {busy ? "Guardando…" : "Guardar opción"}
                    </button>
                </div>
            </div>
        </div>
    );
};

interface IRecipeOptionsProps {
    token: string;
    scope: "admin" | "gestion";
    variantId: string;
    /** Los modificadores del producto, en el orden del menu. */
    modifiers: IModifier[];
    /** Por modificador, los productos que lo comparten. */
    usedBy?: Record<string, string[]>;
    supplies: IRuleSupply[];
    recipeSupplyIds: number[];
    rules: IOptionRule[];
    ruleOverrides: IOptionRuleOverride[];
    /** Las reglas nuevas de esa opción, ya guardadas. */
    onRulesSaved: (optionId: string, rules: IOptionRule[]) => void;
    /** Por lotes: la receta base ya se gastó al producir, solo cuentan las sumas. */
    isBatch?: boolean;
}

/** La sección "Opciones" del editor de recetas: qué hace cada opción de los modificadores del producto. */
export const RecipeOptions = ({
    token,
    scope,
    variantId,
    modifiers,
    usedBy,
    supplies,
    recipeSupplyIds,
    rules,
    ruleOverrides,
    onRulesSaved,
    isBatch = false,
}: IRecipeOptionsProps) => {
    const [editing, setEditing] = useState<{ modifier: IModifier; option: IModifierOption } | null>(null);

    if (!modifiers.length)
        return <p className="ropt-hint">Este producto no tiene modificadores.</p>;

    return (
        <div className="ropt">
            <p className="ropt-hint">Si un extra usa inventario, entra en Editar y elige qué suma y cuánto.</p>
            {isBatch ? (
                <p className="ropt-hint">
                    Se prepara por lotes: la receta ya se gastó al preparar el lote. Aquí solo cuentan las opciones que suman, como
                    un topping extra.
                </p>
            ) : null}
            {modifiers.map((modifier) => {
                const products = usedBy?.[modifier.id] ?? [];
                return (
                    <section key={modifier.id} className="ropt-mod">
                        <h4>{modifier.name}</h4>
                        {products.length > 1 ? (
                            <p className="ropt-mod__note">Modificador compartido con: {products.join(", ")}.</p>
                        ) : null}
                        <ul className="ropt-list">
                            {modifier.options.map((option) => {
                                const optionRules = getEffectiveOptionRules(rules, ruleOverrides, variantId, option.id);
                                return (
                                    <li key={option.id} className="ropt-opt">
                                        <div className="ropt-opt__body">
                                            <b>{option.name}</b>
                                            <div className="ropt-opt__rules">
                                                {optionRules.length === 0 ? <span className="ropt-chip">Sin descuento adicional</span> : null}
                                                {optionRules.length && !ruleOverrides?.some((entry) => entry.variantId === variantId && entry.optionId === option.id)
                                                    ? <small>Regla compartida</small> : null}
                                                {optionRules.map((rule) => (
                                                    <span key={rule.supplyId} className="ropt-opt__rule">
                                                        <span className={`ropt-chip ${rule.replacesSupplyId !== null ? "is-swap" : "is-add"}`}>
                                                            {rule.replacesSupplyId !== null ? "Cambia" : "Suma"}
                                                        </span>
                                                        {getRuleSummary(rule)}
                                                        {!supplies.some((s) => s.id === rule.supplyId) ? " · Revisar ingrediente" : ""}
                                                        {rule.replacesSupplyId !== null && (isBatch || !recipeSupplyIds.includes(rule.replacesSupplyId)) ? " · No se aplica a esta receta" : ""}
                                                    </span>
                                                ))}
                                                {option.isOutOfStock ? <span className="ropt-chip is-out">Agotada</span> : null}
                                            </div>
                                        </div>
                                        <button type="button" className="ropt-edit" onClick={() => setEditing({ modifier, option })}>
                                            Editar
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                );
            })}
            {editing ? (
                <OptionRuleModal
                    key={`${variantId}:${editing.option.id}`}
                    token={token}
                    variantId={variantId}
                    scope={scope}
                    modifier={editing.modifier}
                    option={editing.option}
                    rules={getEffectiveOptionRules(rules, ruleOverrides, variantId, editing.option.id)}
                    supplies={supplies}
                    recipeSupplyIds={recipeSupplyIds}
                    onSaved={(saved) => onRulesSaved(editing.option.id, saved)}
                    onClose={() => setEditing(null)}
                />
            ) : null}
        </div>
    );
};
