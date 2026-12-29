import { FormError } from "./admin/form-error";
import { useInventoryRevision } from "@/helpers/inventory-live";
import { RecipeDialog } from "./inventory-recipe-dialog";
import { availabilityLabel, expirationLabel } from "@/helpers/inventory";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
    HttpError,
    createMenuCategory,
    createMenuItem,
    createMenuModifier,
    cropMenuImage,
    deleteMenuCategory,
    deleteMenuItem,
    deleteMenuModifier,
    discontinueMenuItem,
    fetchMenu,
    formatUsd,
    getCategoryColorHex,
    isOptionAvailable,
    restoreMenuItem,
    updateMenuCategory,
    updateMenuItem,
    updateMenuModifier,
    uploadMenuCategoryImage,
    uploadMenuItemImage,
} from "@/helpers";
import type { CategoryColor, IMenuCategory, IMenuItem, IMenuModifierOptionInput, IModifier, IPhotoFrame } from "@/helpers";
import { NO_CATEGORY_ID, getErrorMessage, getProductCountLabel, getMenuCategoryImageUrl } from "./admin/menu-helpers";
import type { INotice, MenuDialog } from "./admin/menu-helpers";
import { CategoryDialog } from "./admin/menu-category-dialog";
import { ItemDialog } from "./admin/menu-item-dialog";
import type { IItemDraft } from "./admin/menu-item-dialog";
import { ModifierDialog } from "./admin/menu-modifier-dialog";
import { OpsEmpty, OpsSkeleton } from "@/components";
import { ShowMoreButton } from "@/components/show-more";
import { normalizeSearchText } from "@/helpers/search-picker";
import { useShowMore } from "@/helpers/use-show-more";
import { PRODUCT_DISCONTINUED_LABEL, getInUse, isDiscontinued, sortDiscontinuedLast } from "@/helpers/discontinued";

/** Los primeros que se ven al abrir una categoría; el resto con "Ver más". */
const FIRST_ITEMS = 8;

/** Los productos de una categoría abierta. Lo recién creado va primero: así se ve aunque la lista sea larga. */
const CategoryItems = ({ items, recentIds, resetKey, renderItem }: {
    items: IMenuItem[];
    recentIds: string[];
    resetKey: string;
    renderItem: (item: IMenuItem) => ReactNode;
}) => {
    const ordered = [...items.filter((item) => recentIds.includes(item.id)), ...items.filter((item) => !recentIds.includes(item.id))];
    const { visible, hiddenCount, showMore } = useShowMore(ordered, resetKey, undefined, FIRST_ITEMS);

    return (
        <>
            <ul className="adm-menu-items">{visible.map(renderItem)}</ul>
            <ShowMoreButton hiddenCount={hiddenCount} onClick={showMore} />
        </>
    );
};

/* ============ Sección ============ */

/**
 * Crear, editar y eliminar categorías y productos sin salir del tablero. Todo se guarda en nuestra base,
 * así que aparece en el POS y en la web (cuando se renueva el catálogo).
 */
export const AdminMenu = ({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) => {
    const [categories, setCategories] = useState<IMenuCategory[]>([]);
    const [items, setItems] = useState<IMenuItem[]>([]);
    const [modifiers, setModifiers] = useState<IModifier[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState<INotice | null>(null);
    const [dialog, setDialog] = useState<MenuDialog | null>(null);
    const [openCategoryId, setOpenCategoryId] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    // Lo creado en esta visita se marca para encontrarlo en la lista
    const [recentIds, setRecentIds] = useState<string[]>([]);

    const revision = useInventoryRevision();
    const load = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const menu = await fetchMenu(token, signal);
                setCategories([...menu.categories].sort((a, b) => a.name.localeCompare(b.name, "es")));
                setItems(menu.items);
                setModifiers([...menu.modifiers].sort((a, b) => a.name.localeCompare(b.name, "es")));
                setError("");
            } catch (requestError) {
                if (signal?.aborted) return;
                if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
                setError(getErrorMessage(requestError, "No pudimos cargar el menú."));
            } finally {
                if (!signal?.aborted) setIsLoading(false);
            }
        },
        [token, onSessionExpired]
    );

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        const timer=window.setInterval(()=>void load(controller.signal),60000);
        return () => {controller.abort();window.clearInterval(timer);};
    }, [load, revision]);

    const itemsByCategory = useMemo(() => {
        const groups = new Map<string, IMenuItem[]>();
        items.forEach((item) => {
            const key = item.categoryId && categories.some((category) => category.id === item.categoryId)
                ? item.categoryId
                : NO_CATEGORY_ID;
            groups.set(key, [...(groups.get(key) ?? []), item]);
        });
        // Lo que ya no se prepara va al final de su categoría
        groups.forEach((group, key) => groups.set(key, sortDiscontinuedLast(group.sort((a, b) => a.name.localeCompare(b.name, "es")))));
        return groups;
    }, [items, categories]);

    // Con búsqueda se ven solo los productos que coinciden, con su categoría abierta
    const searchWords = normalizeSearchText(search).split(/\s+/).filter(Boolean);
    const isSearching = searchWords.length > 0;
    const getVisibleItems = (categoryId: string) => {
        const categoryItems = itemsByCategory.get(categoryId) ?? [];
        if (!isSearching) return categoryItems;
        return categoryItems.filter((item) => searchWords.every((word) => normalizeSearchText(item.name).includes(word)));
    };

    const allGroups = [
        ...categories,
        ...(itemsByCategory.has(NO_CATEGORY_ID) ? [{ id: NO_CATEGORY_ID, name: "Sin categoría", color: "GREY" as const }] : []),
    ];
    const groups = isSearching ? allGroups.filter((category) => getVisibleItems(category.id).length > 0) : allGroups;

    const getModifierUsage = (modifierId: string) => items.filter((item) => item.modifierIds.includes(modifierId)).length;

    const getCategoryName = (categoryId: string) => categories.find((category) => category.id === categoryId)?.name ?? "";

    /** Un 401 cierra la sesión; cualquier otro error vuelve al formulario para mostrarlo ahí. */
    const guardSession = (requestError: unknown): never => {
        if (requestError instanceof HttpError && requestError.status === 401) onSessionExpired();
        throw requestError;
    };

    const finish = async (text: string, tone: INotice["tone"] = "ok") => {
        setDialog(null);
        setNotice({ text, tone });
        await load();
    };

    const saveCategory = async (
        editing: IMenuCategory | null,
        name: string,
        color: CategoryColor,
        photo: File | null,
        photoFrame: IPhotoFrame
    ) => {
        const { category } = editing
            ? await updateMenuCategory(token, editing.id, name, color).catch(guardSession)
            : await createMenuCategory(token, name, color).catch(guardSession);
        if (!editing) setRecentIds((current) => [...current, category.id]);

        // La categoría ya se guardó: si la foto falla no se deshace, solo se avisa
        if (photo) {
            try {
                await uploadMenuCategoryImage(token, category.id, await cropMenuImage(photo, photoFrame));
            } catch (photoError) {
                console.error("[menu] no se pudo subir la foto de la categoría:", photoError);
                return finish(`${category.name} se guardó, pero la foto no subió. Vuelve a intentarlo desde Editar categoría.`, "warn");
            }
        }

        if (editing) return finish(`Listo: guardamos los cambios de ${category.name}.`);
        return finish(`Listo: la categoría ${category.name} ya existe. Ahora agrégale productos.`);
    };

    const removeCategory = async (category: IMenuCategory) => {
        await deleteMenuCategory(token, category.id).catch(guardSession);
        setOpenCategoryId(null);
        return finish(`Eliminamos la categoría ${category.name}.`);
    };

    const saveItem = async (editing: IMenuItem | null, draft: IItemDraft) => {
        const fields = {
            name: draft.name,
            categoryId: draft.categoryId,
            description: draft.description,
            isAvailable: draft.isAvailable,
            modifierIds: draft.modifierIds,
        };
        const { item } = editing
            ? await updateMenuItem(token, editing.id, { ...fields, price: draft.price }).catch(guardSession)
            : await createMenuItem(token, { ...fields, price: draft.price ?? 0 }).catch(guardSession);

        // "Ya no se prepara" tiene su propio endpoint: solo se llama si la casilla cambió
        if (editing && draft.isDiscontinued !== isDiscontinued(editing)) {
            await (draft.isDiscontinued ? discontinueMenuItem(token, editing.id) : restoreMenuItem(token, editing.id)).catch(guardSession);
        }

        // El producto ya se guardó: si la foto falla no se deshace, solo se avisa
        let isPhotoMissing = false;
        if (draft.photo) {
            try {
                await uploadMenuItemImage(token, item.id, await cropMenuImage(draft.photo, draft.photoFrame));
            } catch (photoError) {
                console.error("[menu] no se pudo subir la foto:", photoError);
                isPhotoMissing = true;
            }
        }

        const categoryName = getCategoryName(draft.categoryId);
        setOpenCategoryId(draft.categoryId);
        if (!editing) setRecentIds((current) => [...current, item.id]);

        if (isPhotoMissing) {
            return finish(`${item.name} se guardó en ${categoryName}, pero la foto no subió. Vuelve a intentarlo desde Editar.`, "warn");
        }
        if (editing) return finish(`Listo: guardamos los cambios de ${item.name}. En la web se ven en unos minutos.`);
        return finish(
            draft.isAvailable
                ? `Listo: ${item.name} ya está en ${categoryName}. En la web aparece en unos minutos.`
                : `Listo: ${item.name} quedó en ${categoryName}, oculto en la web.`
        );
    };

    const saveModifier = async (editing: IModifier | null, name: string, options: IMenuModifierOptionInput[]) => {
        if (editing) {
            await updateMenuModifier(token, editing.id, name, options).catch(guardSession);
            return finish(`Listo: guardamos los cambios de ${name}. En la web se ven en unos minutos.`);
        }

        await createMenuModifier(token, name, options).catch(guardSession);
        return finish(`Listo: el modificador ${name} ya existe. Márcalo en los productos que lo lleven.`);
    };

    const removeModifier = async (modifier: IModifier) => {
        await deleteMenuModifier(token, modifier.id).catch(guardSession);
        return finish(`Eliminamos el modificador ${modifier.name}.`);
    };

    const removeItem = async (item: IMenuItem) => {
        await deleteMenuItem(token, item.id).catch(guardSession);
        return finish(`Eliminamos ${item.name}. En la web desaparece en unos minutos.`);
    };

    return (
        <section className="adm-band">

            <div className="adm-create-row">
                <button type="button" className="adm-btn" onClick={() => setDialog({ kind: "category", editing: null })}>
                    + Nueva categoría
                </button>
                <button
                    type="button"
                    className="adm-btn adm-btn--solid"
                    onClick={() => setDialog({ kind: "item", editing: null })}
                    disabled={isLoading || categories.length === 0}
                >
                    + Nuevo producto
                </button>
            </div>
            <p className="adm-note">
                {categories.length === 0 && !isLoading ? "Primero crea una categoría. " : ""}La receta de un producto es la que descuenta inventario.
            </p>

            {notice ? (
                <div className={`adm-menu-notice is-${notice.tone}`} role="status">
                    <p>{notice.text}</p>
                    <button type="button" className="adm-btn adm-btn--sm" onClick={() => setNotice(null)}>Entendido</button>
                </div>
            ) : null}

            {error ? <FormError className="adm-error">{error}</FormError> : null}

            <div className="adm-card adm-menu-list">
                <div className="adm-card-head">
                    <div className="grow">
                        <h3 className="script">Lo que ya hay</h3>
                        <p className="adm-note">Toca una categoría para ver sus productos y editarlos.</p>
                    </div>
                    <input
                        className="adm-search"
                        type="search"
                        placeholder="Buscar producto"
                        aria-label="Buscar producto"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </div>

                {isLoading ? (
                    <OpsSkeleton label="Cargando el menú…" />
                ) : isSearching && groups.length === 0 ? (
                    <OpsEmpty title={`Ningún producto coincide con "${search.trim()}".`} />
                ) : groups.length === 0 ? (
                    <OpsEmpty title="Todavía no hay categorías. Crea la primera con el botón de arriba." />
                ) : (
                    <ul className="adm-menu-cats">
                        {groups.map((category) => {
                            const categoryItems = getVisibleItems(category.id);
                            const isOpen = isSearching || openCategoryId === category.id;
                            const isRealCategory = category.id !== NO_CATEGORY_ID;

                            return (
                                <li key={category.id} className="adm-menu-cat">
                                    <div className="adm-menu-cat__top">
                                    <button
                                        type="button"
                                        className="adm-menu-cat__head"
                                        aria-expanded={isOpen}
                                        onClick={() => setOpenCategoryId(isOpen ? null : category.id)}
                                    >
                                        {isRealCategory && getMenuCategoryImageUrl(category) ? (
                                            <img
                                                className="adm-menu-cat__thumb"
                                                src={getMenuCategoryImageUrl(category)}
                                                alt=""
                                                loading="lazy"
                                                style={{ borderColor: getCategoryColorHex(category.color) }}
                                            />
                                        ) : (
                                            <span className="adm-menu-cat__dot" style={{ background: getCategoryColorHex(category.color) }} />
                                        )}
                                        <span className="adm-menu-cat__info">
                                            <span className="adm-menu-cat__name">{category.name}</span>
                                            {recentIds.includes(category.id) ? <span className="adm-pill is-new">Recién creada</span> : null}
                                        </span>
                                        <span className="adm-menu-cat__count">{getProductCountLabel(getInUse(categoryItems).length)}</span>
                                        <svg className="adm-menu-cat__chev" viewBox="0 0 24 24" aria-hidden><path d="M9 6l6 6-6 6" /></svg>
                                    </button>
                                    {isOpen && isRealCategory ? (
                                        <button
                                            type="button"
                                            className="adm-btn adm-btn--sm adm-menu-cat__edit"
                                            onClick={() => setDialog({ kind: "category", editing: category })}
                                        >
                                            Editar categoría
                                        </button>
                                    ) : null}
                                    </div>

                                    {isOpen ? (
                                        <div className="adm-menu-cat__body">
                                            {categoryItems.length === 0 ? (
                                                <OpsEmpty title="Sin productos todavía." />
                                            ) : (
                                                <CategoryItems
                                                    items={categoryItems}
                                                    recentIds={recentIds}
                                                    resetKey={search}
                                                    renderItem={(item) => (
                                                        <li key={item.id} className={isDiscontinued(item) ? "is-discontinued" : undefined}>
                                                            {item.imageUrl ? (
                                                                <img className="adm-menu-items__thumb" src={item.imageUrl} alt="" loading="lazy" />
                                                            ) : (
                                                                <span className="adm-menu-items__thumb" aria-hidden />
                                                            )}
                                                            <span className="adm-menu-items__info">
                                                                <span className="adm-menu-items__name">{item.name}</span>
                                                                {isDiscontinued(item) ? (
                                                                    <span className="adm-disc-tag">{PRODUCT_DISCONTINUED_LABEL}</span>
                                                                ) : recentIds.includes(item.id) ? (
                                                                    <span className="adm-pill is-new">Recién creado</span>
                                                                ) : (
                                                                    <span className={`adm-pill is-${item.isAvailable ? "ok" : "idle"}`}>
                                                                        {item.isAvailable ? "A la venta" : "Oculto"}
                                                                    </span>
                                                                )}
                                                                {item.variants?.some(v=>v.availability)?<span className="adm-note adm-menu-items__note">{item.variants.filter(v=>v.availability).map(v=>{const a=v.availability!;return <span key={v.variantId}>{item.variantCount>1?v.name+": ":""}{availabilityLabel(a)} · {a.productionMode==="BATCH"?"Stock: "+a.usableStock:"Se pueden preparar: "+a.maxProducible}{a.limitingIngredient?" · Limitado por: "+a.limitingIngredient:""}{a.nextExpiration?" · "+expirationLabel(a.nextExpiration):""}{a.warning?" · "+a.warning:""}</span>;})}</span>:null}
                                                            </span>
                                                            {item.variants?.length?<button type="button" className="adm-btn adm-btn--sm adm-menu-items__action" onClick={()=>setDialog({kind:"recipe",editing:item})}>Receta / Producir lote</button>:null}
                                                            <span className="adm-menu-items__price">
                                                                {item.price === null ? "Precio libre" : `${formatUsd(item.price)}`}
                                                                {item.variantCount > 1 ? <em> y más</em> : null}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                className="adm-btn adm-btn--sm adm-menu-items__action"
                                                                onClick={() => setDialog({ kind: "item", editing: item })}
                                                                aria-label={`Editar ${item.name}`}
                                                            >
                                                                Editar
                                                            </button>
                                                        </li>
                                                    )}
                                                />
                                            )}
                                        </div>
                                    ) : null}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            <div className="adm-card adm-menu-list">
                <div className="adm-card-head">
                    <div className="grow">
                        <h3 className="script">Modificadores</h3>
                        <p className="adm-note">Las opciones agotadas se marcan en Gestión → Inventario → Disponibilidad. La web las muestra como “Agotado”.</p>
                    </div>
                    <button
                        type="button"
                        className="adm-btn adm-btn--solid"
                        onClick={() => setDialog({ kind: "modifier", editing: null })}
                        disabled={isLoading}
                    >
                        Nuevo modificador
                    </button>
                </div>

                {isLoading ? null : modifiers.length === 0 ? (
                    <OpsEmpty title="Todavía no hay modificadores. Crea uno y márcalo en los productos que lo lleven." />
                ) : (
                    <ul className="adm-mods">
                        {modifiers.map((modifier) => {
                            const usedIn = getModifierUsage(modifier.id);
                            return (
                                <li key={modifier.id}>
                                    <span className="adm-mods__main">
                                        <b>{modifier.name}</b>
                                        <span className="adm-mods__chips">
                                            {modifier.options.map((option) => {
                                                const isAvailable = isOptionAvailable(option);
                                                return (
                                                    <span key={option.id} className={`adm-optchip${isAvailable ? "" : " is-off"}`}>
                                                        {option.name}
                                                        {option.price > 0 ? ` +${formatUsd(option.price)}` : ""}
                                                        {isAvailable ? null : <small>agotado</small>}
                                                    </span>
                                                );
                                            })}
                                        </span>
                                    </span>
                                    <span className={`adm-mods__used${usedIn === 0 ? " is-idle" : ""}`}>
                                        {usedIn === 0 ? "sin usar" : `en ${getProductCountLabel(usedIn)}`}
                                    </span>
                                    <button
                                        type="button"
                                        className="adm-btn adm-btn--sm"
                                        onClick={() => setDialog({ kind: "modifier", editing: modifier })}
                                        aria-label={`Editar ${modifier.name}`}
                                    >
                                        Editar
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {dialog?.kind === "recipe" ? (
                <RecipeDialog
                    token={token}
                    item={dialog.editing}
                    onClose={() => setDialog(null)}
                    onChanged={load}
                    modifiers={dialog.editing.modifierIds
                        .map((id) => modifiers.find((modifier) => modifier.id === id))
                        .filter((modifier): modifier is IModifier => Boolean(modifier))}
                    usedBy={Object.fromEntries(
                        modifiers.map((modifier) => [
                            modifier.id,
                            items.filter((entry) => entry.modifierIds.includes(modifier.id)).map((entry) => entry.name),
                        ])
                    )}
                />
            ) : null}
            {dialog?.kind === "category" ? (
                <CategoryDialog
                    editing={dialog.editing}
                    itemCount={dialog.editing ? (itemsByCategory.get(dialog.editing.id)?.length ?? 0) : 0}
                    onSave={(name, color, photo, photoFrame) => saveCategory(dialog.editing, name, color, photo, photoFrame)}
                    onDelete={() => (dialog.editing ? removeCategory(dialog.editing) : Promise.resolve())}
                    onClose={() => setDialog(null)}
                />
            ) : null}
            {dialog?.kind === "item" ? (
                <ItemDialog
                    editing={dialog.editing}
                    categories={categories}
                    modifiers={modifiers}
                    initialCategoryId={openCategoryId && openCategoryId !== NO_CATEGORY_ID ? openCategoryId : ""}
                    onSave={(draft) => saveItem(dialog.editing, draft)}
                    onDelete={() => (dialog.editing ? removeItem(dialog.editing) : Promise.resolve())}
                    onClose={() => setDialog(null)}
                />
            ) : null}
            {dialog?.kind === "modifier" ? (
                <ModifierDialog
                    editing={dialog.editing}
                    itemCount={dialog.editing ? getModifierUsage(dialog.editing.id) : 0}
                    onSave={(name, options) => saveModifier(dialog.editing, name, options)}
                    onDelete={() => (dialog.editing ? removeModifier(dialog.editing) : Promise.resolve())}
                    onClose={() => setDialog(null)}
                />
            ) : null}
        </section>
    );
};
