import { useId, useMemo, useState } from "react";

import { normalizeSearchText } from "@/helpers/search-picker";
import type { IPickerOption } from "@/helpers/search-picker";
import { useShowMore } from "@/helpers/use-show-more";

import { ShowMoreButton } from "./show-more";

import "./checklist-picker.css";

interface IChecklistPickerProps {
    label: string;
    options: IPickerOption<string>[];
    selected: string[];
    onToggle: (id: string) => void;
    placeholder?: string;
    disabled?: boolean;
}

/**
 * Elegir varios entre muchos (productos de una promo, de un hueco de combo) sin desplegar el
 * catálogo entero: lo elegido arriba como fichas, búsqueda, "Solo elegidos" y carga por partes.
 */
export const ChecklistPicker = ({ label, options, selected, onToggle, placeholder = "Buscar…", disabled = false }: IChecklistPickerProps) => {
    const [search, setSearch] = useState("");
    const [isOnlySelected, setIsOnlySelected] = useState(false);
    const inputId = useId();

    const chosen = options.filter((option) => selected.includes(option.id));
    const filtered = useMemo(() => {
        const words = normalizeSearchText(search).split(/\s+/).filter(Boolean);
        return options.filter((option) => {
            if (isOnlySelected && !selected.includes(option.id)) return false;
            const text = normalizeSearchText(`${option.label} ${option.detail ?? ""}`);
            return words.every((word) => text.includes(word));
        });
    }, [options, search, isOnlySelected, selected]);
    const { visible, hiddenCount, showMore } = useShowMore(filtered, `${search}|${isOnlySelected}`);

    return (
        <div className="cpick">
            <label className="cpick__label" htmlFor={inputId}>
                {label}
            </label>
            {chosen.length ? (
                <div className="cpick__tokens" aria-label="Elegidos">
                    {chosen.map((option) => (
                        <button key={option.id} type="button" className="cpick__token" disabled={disabled} aria-label={`Quitar ${option.label}`} onClick={() => onToggle(option.id)}>
                            {option.label}
                            <span aria-hidden="true">×</span>
                        </button>
                    ))}
                </div>
            ) : null}
            <div className="cpick__bar">
                <input
                    id={inputId}
                    className="cpick__input"
                    type="search"
                    placeholder={placeholder}
                    autoComplete="off"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                />
                <button type="button" className="cpick__only" aria-pressed={isOnlySelected} onClick={() => setIsOnlySelected((current) => !current)}>
                    Solo elegidos ({chosen.length})
                </button>
            </div>
            <div className="cpick__list">
                {visible.length === 0 ? <p className="cpick__empty">{isOnlySelected ? "Todavía no eliges ninguno." : "Nada coincide con lo que escribiste."}</p> : null}
                {visible.map((option) => (
                    <label key={option.id} className="cpick__row">
                        <input type="checkbox" checked={selected.includes(option.id)} disabled={disabled} onChange={() => onToggle(option.id)} />
                        <span>{option.label}</span>
                        {option.detail ? <small>{option.detail}</small> : null}
                        {option.hint ? <em>{option.hint}</em> : null}
                    </label>
                ))}
            </div>
            <ShowMoreButton hiddenCount={hiddenCount} onClick={showMore} />
        </div>
    );
};
