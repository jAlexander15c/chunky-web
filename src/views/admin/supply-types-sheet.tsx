import { FormError } from "./form-error";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

import { FullSheet } from "@/components";
import {
    HttpError,
    SUPPLY_CATEGORY_LABEL,
    createSupplySubcategory,
    deleteSupplySubcategory,
    fetchSupplySubcategories,
    renameSupplySubcategory,
} from "@/helpers";
import type { ISupplySubcategory, SupplyCategory } from "@/helpers";

import { SUPPLY_CATEGORIES } from "./inventory-helpers";
import { getTypesSheetTitle } from "./supply-types";

/* ============ Administrar tipos de insumo ============ */

interface ISupplyTypesSheetProps {
    token: string;
    /** Categoría con la que abre la hoja. */
    category: SupplyCategory;
    onSessionExpired: () => void;
    /** Al cerrar: hay que volver a pedir tipos e insumos. */
    onClose: () => void;
}

export const SupplyTypesSheet = ({ token, category: initialCategory, onSessionExpired, onClose }: ISupplyTypesSheetProps) => {
    const [category, setCategory] = useState<SupplyCategory>(initialCategory);
    const [types, setTypes] = useState<ISupplySubcategory[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [newName, setNewName] = useState("");
    const [editingId, setEditingId] = useState<number | null>(null);
    const [editingName, setEditingName] = useState("");
    const [deletingId, setDeletingId] = useState<number | null>(null);
    const [isSending, setIsSending] = useState(false);

    const handleError = useCallback(
        (requestError: unknown, fallback: string) => {
            if (requestError instanceof HttpError && requestError.status === 401) {
                onSessionExpired();
                return;
            }
            setError(requestError instanceof HttpError ? requestError.message : fallback);
        },
        [onSessionExpired]
    );

    const loadTypes = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const data = await fetchSupplySubcategories(token, signal);
                setTypes(data.subcategories);
            } catch (requestError) {
                if (signal?.aborted) return;
                handleError(requestError, "No pudimos cargar los tipos.");
            } finally {
                if (!signal?.aborted) setIsLoading(false);
            }
        },
        [token, handleError]
    );

    useEffect(() => {
        const controller = new AbortController();
        void loadTypes(controller.signal);
        return () => controller.abort();
    }, [loadTypes]);

    const categoryTypes = types.filter((type) => type.category === category);

    const changeCategory = (next: SupplyCategory) => {
        setCategory(next);
        setError("");
        setEditingId(null);
        setDeletingId(null);
        setNewName("");
    };

    /** Corre un cambio y vuelve a pedir la lista: el orden y los conteos los manda el API. */
    const runChange = async (change: () => Promise<unknown>, fallback: string) => {
        setIsSending(true);
        setError("");
        try {
            await change();
            await loadTypes();
            return true;
        } catch (requestError) {
            handleError(requestError, fallback);
            return false;
        } finally {
            setIsSending(false);
        }
    };

    const addType = async (event: FormEvent) => {
        event.preventDefault();
        const name = newName.trim();
        if (name.length < 2) {
            setError("El nombre del tipo necesita al menos dos letras.");
            return;
        }
        if (await runChange(() => createSupplySubcategory(token, category, name), "No pudimos agregar el tipo.")) setNewName("");
    };

    const saveName = async (event: FormEvent, type: ISupplySubcategory) => {
        event.preventDefault();
        const name = editingName.trim();
        if (name.length < 2) {
            setError("El nombre del tipo necesita al menos dos letras.");
            return;
        }
        if (name === type.name) {
            setEditingId(null);
            return;
        }
        if (await runChange(() => renameSupplySubcategory(token, type.id, name), "No pudimos cambiar el nombre.")) setEditingId(null);
    };

    const removeType = async (type: ISupplySubcategory) => {
        if (await runChange(() => deleteSupplySubcategory(token, type.id), "No pudimos borrar el tipo.")) setDeletingId(null);
    };

    return (
        <FullSheet
            title={getTypesSheetTitle(category)}
            onClose={onClose}
            footer={() => (
                <form className="adm-types__add" onSubmit={addType}>
                    <label htmlFor="adm-type-new" className="adm-sr-only">Nuevo tipo</label>
                    <input
                        id="adm-type-new"
                        className="adm-form__input"
                        type="text"
                        autoComplete="off"
                        maxLength={40}
                        value={newName}
                        placeholder="Nuevo tipo, ej. Frutos secos"
                        onChange={(event) => setNewName(event.target.value)}
                    />
                    <button type="submit" className="adm-btn adm-btn--solid" disabled={isSending || newName.trim() === ""}>
                        Agregar
                    </button>
                </form>
            )}
        >
            {() => (
                <div className="adm-types">
                    <div className="adm-chips" role="group" aria-label="Categoría">
                        {SUPPLY_CATEGORIES.map((option) => (
                            <button
                                key={option}
                                type="button"
                                className="adm-chip"
                                aria-pressed={category === option}
                                onClick={() => changeCategory(option)}
                            >
                                {SUPPLY_CATEGORY_LABEL[option]}
                            </button>
                        ))}
                    </div>

                    <p className="adm-note">
                        Cada categoría tiene sus propios tipos. Al borrar uno, sus insumos quedan "Sin tipo".
                    </p>

                    {error ? <FormError fieldId={error === "El nombre del tipo necesita al menos dos letras." ? editingId !== null ? "adm-type-" + editingId : "adm-type-new" : undefined} className="adm-error">{error}</FormError> : null}

                    {isLoading ? (
                        <p className="adm-empty">Cargando los tipos…</p>
                    ) : categoryTypes.length === 0 ? (
                        <p className="adm-empty">Todavía no hay tipos de {SUPPLY_CATEGORY_LABEL[category].toLowerCase()}. Agrega el primero abajo.</p>
                    ) : (
                        <ul className="adm-types__list">
                            {categoryTypes.map((type) => (
                                <li key={type.id} className="adm-types__row">
                                    {editingId === type.id ? (
                                        <form className="adm-types__edit" onSubmit={(event) => void saveName(event, type)}>
                                            <label htmlFor={`adm-type-${type.id}`} className="adm-sr-only">Nombre del tipo</label>
                                            <input
                                                id={`adm-type-${type.id}`}
                                                className="adm-form__input"
                                                type="text"
                                                autoFocus
                                                maxLength={40}
                                                value={editingName}
                                                onChange={(event) => setEditingName(event.target.value)}
                                            />
                                            <button type="submit" className="adm-btn adm-btn--sm adm-btn--solid" disabled={isSending}>Guardar</button>
                                            <button type="button" className="adm-btn adm-btn--sm" onClick={() => setEditingId(null)} disabled={isSending}>
                                                Cancelar
                                            </button>
                                        </form>
                                    ) : deletingId === type.id ? (
                                        <div className="adm-types__confirm" role="alert">
                                            <p>
                                                ¿Borrar «{type.name}»?{" "}
                                                {type.supplyCount === 0
                                                    ? "No tiene insumos."
                                                    : type.supplyCount === 1
                                                      ? "Su insumo queda sin tipo."
                                                      : `Sus ${type.supplyCount} insumos quedan sin tipo.`}
                                            </p>
                                            <div className="adm-types__btns">
                                                <button type="button" className="adm-btn adm-btn--sm adm-btn--danger" onClick={() => void removeType(type)} disabled={isSending}>
                                                    Borrar
                                                </button>
                                                <button type="button" className="adm-btn adm-btn--sm" onClick={() => setDeletingId(null)} disabled={isSending}>
                                                    Cancelar
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <span className="adm-types__name">
                                                {type.name}
                                                <small>{type.supplyCount}</small>
                                            </span>
                                            <span className="adm-types__btns">
                                                <button
                                                    type="button"
                                                    className="adm-btn adm-btn--sm"
                                                    aria-label={`Renombrar ${type.name}`}
                                                    onClick={() => {
                                                        setEditingId(type.id);
                                                        setEditingName(type.name);
                                                        setDeletingId(null);
                                                        setError("");
                                                    }}
                                                >
                                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                        <path d="M4 20h4L19 9l-4-4L4 16z" />
                                                        <path d="M13.5 6.5l4 4" />
                                                    </svg>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="adm-btn adm-btn--sm"
                                                    aria-label={`Borrar ${type.name}`}
                                                    onClick={() => {
                                                        setDeletingId(type.id);
                                                        setEditingId(null);
                                                        setError("");
                                                    }}
                                                >
                                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                        <path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15" />
                                                    </svg>
                                                </button>
                                            </span>
                                        </>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </FullSheet>
    );
};
