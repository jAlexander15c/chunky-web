import { handleTabKeys } from "@/helpers/tab-keys";
import { useInventoryRevision } from "@/helpers/inventory-live";
import { useCallback, useEffect, useMemo, useState } from "react";

import { FullSheet, OpsEmpty, OpsSkeleton } from "@/components";
import { HttpError, fetchGestionSupplies, formatQuantity } from "@/helpers";
import type { ISupplyStatus } from "@/helpers";
import { getIntermediateUnitLabel } from "@/helpers/elaborados";
import { RecipePreview } from "../recipe-preview";
import { canUseInRecipe, deleteRecipe, fetchRecipe, fetchRecipeCatalog, isIntermediate, saveRecipe } from "@/helpers/inventory";
import type { IOptionRule, IRecipeCatalog, IRecipeCatalogProduct, ProductAvailability, Recipe } from "@/helpers/inventory";

import { getEffectiveOptionRules, setOptionRuleOverride } from "@/helpers/recipe-option-rules";

import { RecipeOptions } from "../recipe-options";
import { ElaboradoSheet } from "./elaborado-sheet";
import { RecipeIngredients } from "./recipe-ingredients";
import { GestionPager } from "./pager";

/** Recetas de productos del menú, o de los elaborados que se hacen en el local con otros insumos. */
type RecipeKind = "productos" | "elaborados";

type RecipeFilter = "todos" | "con" | "sin";

const FILTERS: { id: RecipeFilter; label: string }[] = [
    { id: "todos", label: "Todos" },
    { id: "con", label: "Con receta" },
    { id: "sin", label: "Sin receta" },
];

const PAGE_SIZE = 20;

/** Sin tildes ni mayúsculas: "cafe" encuentra "Café". */
const getSearchKey = (value: string) =>
    value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const getFullName = (product: IRecipeCatalogProduct) =>
    product.variantName ? `${product.name} (${product.variantName})` : product.name;

const isMadeWithRecipe = (product: IRecipeCatalogProduct) =>
    product.hasRecipe && product.productionMode === "MADE_TO_ORDER";

/** Lo que va por lotes no necesita receta: solo sale en "Todos". */
const isInFilter = (product: IRecipeCatalogProduct, filter: RecipeFilter) =>
    filter === "todos" ||
    (filter === "con" ? isMadeWithRecipe(product) : !isMadeWithRecipe(product) && product.productionMode !== "BATCH");

/** La línea de estado de cada producto en la lista. */
const getProductMeta = (product: IRecipeCatalogProduct) => {
    if (product.productionMode === "BATCH") return `Por lotes · quedan ${product.usableStock ?? 0}`;
    if (!product.hasRecipe) return "Sin receta de insumos · abre para configurar cantidades";
    if (product.availabilityMode === "MANUAL_OFF") return "Apagado a mano";
    const limit = product.limitingIngredient ? ` · limita ${product.limitingIngredient}` : "";
    return product.isAvailable
        ? `Se pueden preparar ${product.maxProducible ?? 0}${limit}`
        : `Apagado: no alcanza${limit.replace(" · limita", " el")}`;
};

const getProductChip = (product: IRecipeCatalogProduct) =>
    product.productionMode === "BATCH"
        ? { label: "Por lotes", tone: "is-idle" }
        : product.hasRecipe
          ? product.isAvailable
              ? { label: "Con receta", tone: "" }
              : { label: "Apagado", tone: "is-off" }
          : { label: "Sin receta", tone: "is-idle" };

const getBlankRecipe = (product: IRecipeCatalogProduct): Recipe => ({
    variantId: product.variantId,
    itemId: product.itemId,
    name: getFullName(product),
    productionMode: "MADE_TO_ORDER",
    availabilityMode: "AUTOMATIC",
    outputSupplyId: null,
    yieldQuantity: "1",
    isPerishable: false,
    shelfLifeDays: null,
    ingredients: [],
});

interface IRecipeSheetProps {
    token: string;
    product: IRecipeCatalogProduct;
    catalog: IRecipeCatalog;
    supplies: ISupplyStatus[];
    onRulesSaved: (optionId: string, rules: IOptionRule[]) => void;
    onCreated: (id: number) => Promise<ISupplyStatus | undefined>;
    onChanged: () => Promise<void>;
    onClose: () => void;
}

/** La receta de un producto al momento, con lo que hace cada opción de sus modificadores. */
const RecipeSheet = ({ token, product, catalog, supplies, onRulesSaved, onChanged, onCreated, onClose }: IRecipeSheetProps) => {
    const [creating, setCreating] = useState(false);
    const isBatch = product.productionMode === "BATCH";
    const [recipe, setRecipe] = useState<Recipe>(() => getBlankRecipe(product));
    const [availability, setAvailability] = useState<ProductAvailability | null>(null);
    const [isSaved, setIsSaved] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const [baseline, setBaseline] = useState(() => JSON.stringify(getBlankRecipe(product)));
    const [isLoading, setIsLoading] = useState(!isBatch);
    const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const load = useCallback(
        async (signal?: AbortSignal) => {
            const data = await fetchRecipe(token, product.variantId, signal, "gestion");
            if (signal?.aborted) return;
            setRecipe(data.recipe?.ingredients.length ? data.recipe : getBlankRecipe(product));
            setAvailability(data.availability);
            setIsSaved(Boolean(data.recipe?.ingredients.length));
            setBaseline(JSON.stringify(data.recipe?.ingredients.length ? data.recipe : getBlankRecipe(product)));
            setIsDirty(false);
        },
        [token, product]
    );

    useEffect(() => {
        if (isBatch || isDirty) return;
        const controller = new AbortController();
        load(controller.signal)
            .catch((requestError) => {
                if (!controller.signal.aborted)
                    setError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar la receta.");
            })
            .finally(() => setIsLoading(false));
        return () => controller.abort();
    }, [isBatch, isDirty, load]);

    const run = async (work: () => Promise<void>) => {
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await work();
        } catch (requestError) {
            setError(requestError instanceof HttpError ? requestError.message : "No pudimos completar la operación.");
        } finally {
            setBusy(false);
        }
    };

    const update = (next: Partial<Recipe>) => {
        setRecipe((current) => ({ ...current, ...next }));
        setIsDirty(true);
        setNotice("");
    };

    const productModifiers = product.modifierIds
        .map((id) => catalog.modifiers.find((modifier) => modifier.id === id))
        .filter((modifier): modifier is NonNullable<typeof modifier> => Boolean(modifier));

    const usedBy = useMemo(() => {
        const byModifier: Record<string, string[]> = {};
        catalog.products.forEach((entry) =>
            entry.modifierIds.forEach((id) => {
                const names = (byModifier[id] ??= []);
                if (!names.includes(entry.name)) names.push(entry.name);
            })
        );
        return byModifier;
    }, [catalog.products]);

    const save = () =>
        void run(async () => {
            await saveRecipe(
                token,
                product.variantId,
                { ...recipe, itemId: product.itemId, name: getFullName(product), productionMode: "MADE_TO_ORDER" },
                "gestion"
            );
            await load();
            await onChanged();
            setNotice("Receta guardada. Cada venta descuenta estos insumos.");
        });

    const ingredientCount = recipe.ingredients.length;

    return (
        <>
        <FullSheet
            title={`${getFullName(product)} · Receta`}
            isDirty={JSON.stringify(recipe) !== baseline}
            isBusy={busy}
            onClose={onClose}
            // Guardar queda fijo abajo: las opciones de la receta pueden ser largas
            footer={
                isBatch || isLoading
                    ? undefined
                    : () => (
                          <>
                              <span className="fsheet__foot-sum">
                                  <small>{isDirty ? "Sin guardar" : isSaved ? "Guardada" : "Receta nueva"}</small>
                                  <b>
                                      {ingredientCount} ingrediente{ingredientCount === 1 ? "" : "s"}
                                  </b>
                              </span>
                              <button
                                  type="button"
                                  className="ges-btn ges-btn--solid"
                                  disabled={busy || ingredientCount === 0 || !(Number(recipe.yieldQuantity) > 0) || recipe.ingredients.some((i) => !(Number(i.quantity) > 0)) || (isSaved && !isDirty)}
                                  onClick={save}
                              >
                                  {busy ? "Guardando…" : isSaved && !isDirty ? "Guardada" : "Guardar receta"}
                              </button>
                          </>
                      )
            }
        >
            {() => (
                <div className="ges-rec-sheet">
                    {isBatch ? (
                        <p className="ropt-hint">Al vender sale una unidad del lote y se descuentan los extras elegidos. Registra las unidades recibidas en «Llegó un lote».</p>
                    ) : isLoading ? (
                        <OpsSkeleton label="Cargando…" />
                    ) : (
                        <>
                            <div className="ges-rec-head">
                                <div className="ges-field ges-field--sm">
                                    <span>Preparación</span>
                                    <p className="ges-rec-static">Al pedir</p>
                                </div>
                                <label className="ges-field ges-field--sm">
                                    <span>Rinde (unidades)</span>
                                    <input
                                        inputMode="decimal"
                                        value={recipe.yieldQuantity}
                                        onChange={(event) => update({ yieldQuantity: event.target.value.replace(",", ".") })}
                                    />
                                </label>
                            </div>

                            <h3 className="ges-avail-group__title">Ingredientes de {recipe.yieldQuantity || "…"} unidad{recipe.yieldQuantity === "1" ? "" : "es"}</h3>
                            {recipe.ingredients.length === 0 ? (
                                <p className="ropt-hint">Agrega lo que gasta preparar este producto. Cada venta lo descuenta.</p>
                            ) : null}
                            <RecipeIngredients
                                ingredients={recipe.ingredients}
                                supplies={supplies}
                                onChange={(ingredients) => update({ ingredients })}
                            />

                            <button type="button" className="ges-btn" onClick={() => setCreating(true)}>+ Crear preparación</button>
                            <RecipePreview token={token} scope="gestion" draft={recipe} variantId={product.variantId}
                                label={"Al vender 1 " + getFullName(product)}
                                options={productModifiers.flatMap((mod) => mod.options.filter((opt) =>
                                    getEffectiveOptionRules(catalog.rules, catalog.ruleOverrides ?? [], product.variantId, opt.id).length > 0))} />

                            {isSaved && availability && !isDirty ? (
                                <p className={`ges-rec-state${availability.isAvailable ? "" : " is-off"}`}>
                                    {availability.availabilityMode === "AUTOMATIC"
                                        ? `Alcanza para ${availability.maxProducible} sin extras`
                                        : availability.isAvailable ? "Encendido manualmente" : "Apagado manualmente"}
                                    {availability.limitingIngredient ? ` · limita ${availability.limitingIngredient}` : ""}
                                </p>
                            ) : null}

                            {isSaved && !isConfirmingDelete ? (
                                <div className="ges-rec-acts">
                                    <button type="button" className="ges-btn" disabled={busy} onClick={() => setIsConfirmingDelete(true)}>
                                        Quitar receta
                                    </button>
                                </div>
                            ) : null}
                            {isConfirmingDelete ? (
                                <div className="ges-rec-confirm" role="alert">
                                    <p>Sin receta, {product.name} se vende sin descontar insumos. Las reglas de sus opciones se quedan.</p>
                                    <div className="ges-rec-acts">
                                        <button type="button" className="ges-btn" disabled={busy} onClick={() => setIsConfirmingDelete(false)}>
                                            Cancelar
                                        </button>
                                        <button
                                            type="button"
                                            className="ges-btn ges-btn--solid"
                                            disabled={busy}
                                            onClick={() =>
                                                void run(async () => {
                                                    await deleteRecipe(token, product.variantId, "gestion");
                                                    setIsConfirmingDelete(false);
                                                    await load();
                                                    await onChanged();
                                                    setNotice("Receta quitada.");
                                                })
                                            }
                                        >
                                            Quitar receta
                                        </button>
                                    </div>
                                </div>
                            ) : null}
                        </>
                    )}

                    {notice ? <p className="ges-rec-state">{notice}</p> : null}
                    {error ? (
                        <p className="ges-error" role="alert">
                            {error}
                        </p>
                    ) : null}

                    <h3 className="ges-avail-group__title">Opciones</h3>
                    {!isBatch && !isSaved && productModifiers.length ? (
                        <p className="ropt-hint">Guarda la receta del producto para que las ventas descuenten sus opciones.</p>
                    ) : null}
                    <RecipeOptions
                        token={token}
                        scope="gestion"
                        key={product.variantId}
                        variantId={product.variantId}
                        modifiers={productModifiers}
                        usedBy={usedBy}
                        supplies={supplies.filter(canUseInRecipe)}
                        recipeSupplyIds={recipe.ingredients.map((entry) => entry.inventoryItemId)}
                        rules={catalog.rules}
                        ruleOverrides={catalog.ruleOverrides ?? []}
                        onRulesSaved={onRulesSaved}
                        isBatch={isBatch}
                    />
                </div>
            )}
        </FullSheet>
        {creating ? (
            <ElaboradoSheet token={token} supplyId={null} supplies={supplies} onClose={() => setCreating(false)}
                onSaved={async (id) => {
                    const created = await onCreated(id);
                    if (created) update({ ingredients: [...recipe.ingredients, {
                        inventoryItemId: id, name: created.name, quantity: "", unit: created.unit,
                    }] });
                }} />
        ) : null}
        </>
    );
};

interface IGestionRecetasProps {
    token: string;
    onSessionExpired: () => void;
    /** Un elaborado nuevo o editado también cambia la lista de Insumos y "Preparé". */
    onSuppliesChanged?: () => void;
}

/** Gestión → Inventario → Recetas: lo que se prepara en el local y lo que hace cada opción. */
export const GestionRecetas = ({ token, onSessionExpired, onSuppliesChanged }: IGestionRecetasProps) => {
    const revision = useInventoryRevision();
    const [catalog, setCatalog] = useState<IRecipeCatalog | null>(null);
    const [supplies, setSupplies] = useState<ISupplyStatus[]>([]);
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<RecipeFilter>("todos");
    const [page, setPage] = useState(1);
    const [openVariantId, setOpenVariantId] = useState<string | null>(null);
    const [kind, setKind] = useState<RecipeKind>("productos");
    // null: ninguna hoja; "new": crear un elaborado
    const [openElaborado, setOpenElaborado] = useState<number | "new" | null>(null);
    const [error, setError] = useState("");
    const [isLoading, setIsLoading] = useState(true);

    const load = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const [catalogData, suppliesData] = await Promise.all([
                    fetchRecipeCatalog(token, "gestion", signal),
                    fetchGestionSupplies(token, signal),
                ]);
                if (signal?.aborted) return;
                setCatalog(catalogData);
                setSupplies(suppliesData.supplies);
                setError("");
            } catch (requestError) {
                if (signal?.aborted) return;
                if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
                setError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar las recetas.");
            } finally {
                setIsLoading(false);
            }
        },
        [token, onSessionExpired]
    );

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [load, revision]);

    const products = useMemo(() => catalog?.products ?? [], [catalog]);

    const matching = useMemo(() => {
        const key = getSearchKey(search);
        return products.filter((product) => !key || getSearchKey(`${product.name} ${product.variantName} ${product.categoryName}`).includes(key));
    }, [products, search]);

    const counts = useMemo(
        () =>
            Object.fromEntries(FILTERS.map(({ id }) => [id, matching.filter((product) => isInFilter(product, id)).length])) as Record<
                RecipeFilter,
                number
            >,
        [matching]
    );

    const visible = matching.filter((product) => isInFilter(product, filter));
    const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    const currentPage = Math.min(page, pageCount);
    const pageItems = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    const openProduct = products.find((product) => product.variantId === openVariantId);
    const closeSheet = useCallback(() => setOpenVariantId(null), []);
    const closeElaborado = useCallback(() => setOpenElaborado(null), []);

    const elaborados = useMemo(() => {
        const key = getSearchKey(search);
        return supplies.filter((supply) => isIntermediate(supply) && (!key || getSearchKey(supply.name).includes(key)));
    }, [supplies, search]);

    const openKind = (next: RecipeKind) => {
        setKind(next);
        setSearch("");
        setPage(1);
    };

    const kindSwitch = (
        <div className="ges-tabs ges-avail-kind" role="tablist" onKeyDown={handleTabKeys} aria-label="Recetas de">
            {(["productos", "elaborados"] as RecipeKind[]).map((option) => (
                <button
                    key={option}
                    type="button"
                    role="tab"
                    className="ges-tab"
                    aria-selected={kind === option}
                    onClick={() => openKind(option)}
                >
                    {option === "productos" ? "Productos" : "Preparaciones"}
                </button>
            ))}
        </div>
    );

    if (kind === "elaborados")
        return (
            <>
                {kindSwitch}
                <main className="ges-main">
                    <div className="ges-avail-filters">
                        <label className="ges-sr-only" htmlFor="ges-elab-search">
                            Buscar preparación
                        </label>
                        <input
                            id="ges-elab-search"
                            className="ges-search"
                            type="search"
                            placeholder="Buscar preparación…"
                            autoComplete="off"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                        <button type="button" className="ges-btn ges-btn--solid" onClick={() => setOpenElaborado("new")}>
                            + Crear preparación
                        </button>
                    </div>
                    <p className="ropt-hint">
                        Al pedir, la venta descuenta los ingredientes. Por lote, registra «Preparé» cuando lo guardes.
                    </p>

                    {error ? (
                        <p className="ges-error" role="alert">
                            {error}
                        </p>
                    ) : null}

                    {isLoading ? (
                        <OpsSkeleton label="Cargando…" />
                    ) : elaborados.length === 0 ? (
                        <OpsEmpty title={search.trim() ? "Ninguna preparación coincide con la búsqueda." : "Todavía no hay preparaciones. Crea la primera."} />
                    ) : (
                        <ul className="ges-avail-list">
                            {elaborados.map((supply) => {
                                const unit = getIntermediateUnitLabel(supply.unit);
                                const onDemand = supply.preparationMode === "MADE_TO_ORDER";
                                const isLow = !onDemand && supply.state === "comprar";
                                return (
                                    <li key={supply.id}>
                                        <button type="button" className="ges-avail ges-rec-row" onClick={() => setOpenElaborado(supply.id)}>
                                            <span className="ges-avail__body">
                                                <span className="ges-avail__name">{supply.name}</span>
                                                <span className="ges-avail__meta">
                                                    {onDemand ? "Se descuenta al vender" : `Quedan ${formatQuantity(supply.stock)} ${unit} · mínimo ${formatQuantity(supply.minStock)} ${unit}`}
                                                </span>
                                            </span>
                                            <span className={`ges-chip ${isLow ? "is-off" : ""}`}>{onDemand ? "Al pedir" : isLow ? "Preparar" : "Por lote"}</span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}

                    {openElaborado !== null ? (
                        <ElaboradoSheet
                            key={openElaborado}
                            token={token}
                            supplyId={openElaborado === "new" ? null : openElaborado}
                            supplies={supplies}
                            onSaved={async () => {
                                await load();
                                onSuppliesChanged?.();
                            }}
                            onClose={closeElaborado}
                        />
                    ) : null}
                </main>
            </>
        );

    return (
        <>
            {kindSwitch}
            <main className="ges-main">
                <p className="ropt-hint">Variantes del menú de la tienda, incluso las que aún no tienen registro de inventario.</p>
                <div className="ges-avail-filters">
                    <label className="ges-sr-only" htmlFor="ges-rec-search">
                        Buscar producto
                    </label>
                    <input
                        id="ges-rec-search"
                        className="ges-search"
                        type="search"
                        placeholder="Buscar producto…"
                        autoComplete="off"
                        value={search}
                        onChange={(event) => {
                            setSearch(event.target.value);
                            setPage(1);
                        }}
                    />
                    <div className="ges-avail-states" aria-label="Receta">
                        {FILTERS.map((option) => (
                            <button
                                key={option.id}
                                type="button"
                                className="ges-tab"
                                aria-pressed={filter === option.id}
                                onClick={() => {
                                    setFilter(option.id);
                                    setPage(1);
                                }}
                            >
                                {option.label}
                                <small>{counts[option.id]}</small>
                            </button>
                        ))}
                    </div>
                </div>

                {error ? (
                    <p className="ges-error" role="alert">
                        {error}
                    </p>
                ) : null}

                {isLoading ? (
                    <OpsSkeleton label="Cargando…" />
                ) : pageItems.length === 0 ? (
                    <OpsEmpty title={products.length ? "Ningún producto coincide con la búsqueda." : "No hay productos en el menú."} />
                ) : (
                    <ul className="ges-avail-list">
                        {pageItems.map((product) => {
                            const chip = getProductChip(product);
                            return (
                                <li key={product.variantId}>
                                    <button type="button" className="ges-avail ges-rec-row" onClick={() => setOpenVariantId(product.variantId)}>
                                        <span className="ges-avail__body">
                                            <span className="ges-rec-row__cat">{product.categoryName}</span>
                                            <span className="ges-avail__name">
                                                {product.name}
                                                {product.variantName ? <em> · {product.variantName}</em> : null}
                                            </span>
                                            <span className="ges-avail__meta">{getProductMeta(product)}</span>
                                        </span>
                                        <span className={`ges-chip ${chip.tone}`}>{chip.label}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
                <GestionPager page={currentPage} pageCount={pageCount} onChange={setPage} />

                {openProduct && catalog ? (
                    <RecipeSheet
                        key={openProduct.variantId}
                        token={token}
                        product={openProduct}
                        catalog={catalog}
                        supplies={supplies}
                        onRulesSaved={(optionId, rules) =>
                            setCatalog((current) =>
                                current ? {
                                    ...current,
                                    ruleOverrides: setOptionRuleOverride(current.ruleOverrides ?? [], openProduct.variantId, optionId, rules),
                                } : current
                            )
                        }
                        onCreated={async (id) => {
                            const data = await fetchGestionSupplies(token);
                            setSupplies(data.supplies);
                            onSuppliesChanged?.();
                            return data.supplies.find((supply) => supply.id === id);
                        }}
                        onChanged={() => load()}
                        onClose={closeSheet}
                    />
                ) : null}
            </main>
        </>
    );
};
