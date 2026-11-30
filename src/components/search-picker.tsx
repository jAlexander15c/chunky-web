import { useId, useMemo, useState } from "react";

import { DEFAULT_PICKER_LIMIT, getPickerMatches } from "@/helpers/search-picker";
import type { IPickerOption } from "@/helpers/search-picker";

import "./search-picker.css";

interface ISearchPickerProps<T> {
    label: string;
    options: IPickerOption<T>[];
    /** Lo elegido; `null` muestra la búsqueda. */
    value: T | null;
    onChange: (value: T | null) => void;
    placeholder?: string;
    /** Cuántas opciones se ven a la vez. */
    limit?: number;
    isLoading?: boolean;
    emptyText?: string;
    /** Sin "Cambiar": lo elegido viene fijo desde afuera. */
    isLocked?: boolean;
    autoFocus?: boolean;
}

/**
 * Elegir uno entre muchos sin desplegar la lista completa: se busca, se ven pocas opciones
 * y al elegir queda una ficha con "Cambiar". Así el botón del diálogo no se va hasta abajo.
 */
export const SearchPicker = <T,>({
    label,
    options,
    value,
    onChange,
    placeholder = "Buscar…",
    limit = DEFAULT_PICKER_LIMIT,
    isLoading = false,
    emptyText = "Nada coincide con lo que escribiste.",
    isLocked = false,
    autoFocus = false,
}: ISearchPickerProps<T>) => {
    const [search, setSearch] = useState("");
    const inputId = useId();
    const matches = useMemo(() => getPickerMatches(options, search, limit), [options, search, limit]);
    const chosen = value === null ? undefined : options.find((option) => option.id === value);
    const hiddenCount = search.trim() === "" ? Math.max(0, options.length - matches.length) : 0;

    if (chosen) {
        return (
            <div className="spick">
                <span className="spick__label">{label}</span>
                <div className="spick__chosen">
                    <span>
                        <b>{chosen.label}</b>
                        {chosen.detail ? <small>{chosen.detail}</small> : null}
                    </span>
                    {!isLocked ? (
                        <button
                            type="button"
                            className="spick__change"
                            onClick={() => {
                                setSearch("");
                                onChange(null);
                            }}
                        >
                            Cambiar
                        </button>
                    ) : null}
                </div>
            </div>
        );
    }

    return (
        <div className="spick">
            <label className="spick__label" htmlFor={inputId}>
                {label}
            </label>
            <input
                id={inputId}
                className="spick__input"
                type="search"
                placeholder={placeholder}
                autoComplete="off"
                autoFocus={autoFocus}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
            />
            <ul className="spick__options" aria-label={label}>
                {isLoading ? (
                    <li className="spick__empty">Cargando…</li>
                ) : matches.length === 0 ? (
                    <li className="spick__empty">{emptyText}</li>
                ) : (
                    matches.map((option) => (
                        <li key={String(option.id)}>
                            <button
                                type="button"
                                className="spick__option"
                                onClick={() => {
                                    // En modo "agregar" el valor vuelve a null: la búsqueda queda limpia para el siguiente
                                    setSearch("");
                                    onChange(option.id);
                                }}
                            >
                                <span>
                                    {option.label}
                                    {option.detail ? <small>{option.detail}</small> : null}
                                </span>
                                {option.hint ? <small>{option.hint}</small> : null}
                            </button>
                        </li>
                    ))
                )}
                {hiddenCount > 0 ? <li className="spick__more">Escribe para ver {hiddenCount} más</li> : null}
            </ul>
        </div>
    );
};
