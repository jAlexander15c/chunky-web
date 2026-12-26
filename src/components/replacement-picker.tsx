import { useMemo, useState } from "react";

import { formatChangeDifference, getChangeDifference, getItemModifiers, getItemPrice, getReplacementItems, hasSoldOutSelection, useModifiers } from "@/helpers";
import type { IChangePricing, IReplacementChoice } from "@/helpers";
import { normalizeSearchText } from "@/helpers/search-picker";
import { useFullMenu } from "@/hooks/useFullMenu";
import { ModifierPicker } from "./modifier-picker";
import { ProductPhoto } from "./product-photo";

import "./replacement-picker.css";

/** Cuántos se ven antes de "Ver más": lo parecido primero, sin una lista interminable. */
const FIRST_COUNT = 8;
const MORE_COUNT = 12;

/** Las opciones del producto elegido (leche, extras): todas opcionales, igual que en el menú. */
const ReplacementOptions = ({ choice, onChange }: { choice: IReplacementChoice; onChange: (choice: IReplacementChoice) => void }) => {
    const optionIds = choice.modifiers.map((entry) => entry.modifierOptionId);
    const modifiers = useModifiers({ variantId: choice.item.variants[0].variant_id, optionIds });
    const itemModifiers = getItemModifiers(choice.item, modifiers, optionIds);
    if (itemModifiers.length === 0) return null;

    return (
        <div className="pgrid-options">
            <b>{choice.item.item_name}: opciones</b>
            <ModifierPicker modifiers={itemModifiers} chosen={choice.modifiers} onChange={(next) => onChange({ ...choice, modifiers: next })} />
            {hasSoldOutSelection(choice.modifiers, modifiers) ? <p role="alert">Esa opción se agotó. Elige otra.</p> : null}
        </div>
    );
};

interface IReplacementPickerProps {
    missing: { name: string; variantId: string; categoryId: string | null; quantity: number };
    pricing: IChangePricing;
    value: IReplacementChoice | null;
    onChange: (choice: IReplacementChoice | null) => void;
    isDisabled?: boolean;
}

/** Todo el menú disponible con su foto y cuánto cambia el total. Lo usan el cliente y el equipo. */
export const ReplacementPicker = ({ missing, pricing, value, onChange, isDisabled = false }: IReplacementPickerProps) => {
    const { items, categories, isLoading, hasError, retry } = useFullMenu();
    const [search, setSearch] = useState("");
    const [limit, setLimit] = useState(FIRST_COUNT);

    const { variantId, quantity } = missing;
    // El equipo no manda la categoría: sale del menú
    const categoryId = missing.categoryId ?? items.find((item) => item.variants?.[0]?.variant_id === variantId)?.category_id ?? null;
    const options = useMemo(
        () => getReplacementItems(items, categories, { variantId, categoryId, quantity }),
        [items, categories, variantId, categoryId, quantity]
    );
    const words = normalizeSearchText(search).split(/\s+/).filter(Boolean);
    const matches = words.length
        ? options.filter((item) => words.every((word) => normalizeSearchText(item.item_name).includes(word)))
        : options;
    const visible = matches.slice(0, limit);

    if (isLoading) return <p className="pgrid-note" role="status">Cargando el menú…</p>;
    if (hasError) {
        return (
            <div className="pgrid-note" role="alert">
                <p>No pudimos cargar el menú.</p>
                <button type="button" className="pgrid-more" onClick={retry}>Reintentar</button>
            </div>
        );
    }

    return (
        <div className="pgrid-wrap">
            <input
                type="search"
                className="pgrid-search"
                value={search}
                placeholder="Buscar en todo el menú"
                aria-label="Buscar en todo el menú"
                autoComplete="off"
                onChange={(event) => {
                    setSearch(event.target.value);
                    setLimit(FIRST_COUNT);
                }}
            />
            {/* Arriba y no junto a la foto: así la cuadrícula no se corre bajo el dedo */}
            {value ? <ReplacementOptions key={value.item.id} choice={value} onChange={onChange} /> : null}
            <div className="pgrid" role="group" aria-label={`Productos para cambiar ${missing.name}`}>
                {visible.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        className="pgrid__item"
                        aria-pressed={value?.item.id === item.id}
                        disabled={isDisabled}
                        onClick={() => onChange({ item, modifiers: [] })}
                    >
                        <ProductPhoto name={item.item_name} url={item.image_url} />
                        <b>{item.item_name}</b>
                        <small>{formatChangeDifference(getChangeDifference(pricing, getItemPrice(item)))}</small>
                    </button>
                ))}
            </div>
            {matches.length === 0 ? <p className="pgrid-note">{words.length ? `No encontramos nada con "${search.trim()}".` : "Ahora no hay otro producto disponible."}</p> : null}
            {matches.length > visible.length ? (
                <button type="button" className="pgrid-more" onClick={() => setLimit((current) => current + MORE_COUNT)}>
                    Ver {Math.min(MORE_COUNT, matches.length - visible.length)} más
                </button>
            ) : null}
        </div>
    );
};
