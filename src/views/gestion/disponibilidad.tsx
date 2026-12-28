import { useInventoryRevision } from "@/helpers/inventory-live";
import {availabilityLabel,expirationLabel} from "@/helpers/inventory";
import type {ProductAvailability} from "@/helpers/inventory";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
    HttpError,
    changeGestionAvailability,
    fetchGestionAvailability,
    formatCash,
} from "@/helpers";
import type { ISaleAvailability } from "@/helpers";

import { FullSheet, OpsEmpty, OpsFacts, OpsSkeleton, SheetSelect } from "@/components";
import { useMediaQuery } from "@/hooks/useMediaQuery";

import { GestionPager } from "./pager";
import { QuickActivationDialog } from "../quick-activation-dialog";

type StateFilter = "todos" | "disponibles" | "apagados";

const STATE_FILTERS: { id: StateFilter; label: string }[] = [
    { id: "todos", label: "Todos" },
    { id: "disponibles", label: "Disponibles" },
    { id: "apagados", label: "Apagados" },
];

const ALL_CATEGORIES = "todas";

const PAGE_SIZE = 20;

/** Sin tildes ni mayúsculas: "pina" encuentra "Piña". */
const getSearchKey = (value: string) =>
    value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Apagado por falta de insumo (no a mano) y con receta al momento: se puede activar rápido. */
const isQuickActivatable = (product: ISaleAvailability) =>
    !product.isAvailable && product.productionMode === "MADE_TO_ORDER" && product.availabilityMode === "AUTOMATIC";

/** Lo que se puede vender ahora: lotes listos o lo que alcanza a prepararse. null = no lleva cuenta. */
const getSellableCount = (product: ISaleAvailability) => {
    const count = product.productionMode === "BATCH" ? product.usableStock : product.productionMode === "MADE_TO_ORDER" ? product.maxProducible : null;
    return count === null || count === undefined ? null : Number(count);
};

/** Con esto o más ya no hace falta el número exacto en la lista. */
const PLENTY_COUNT = 100;
const LOW_COUNT = 10;

/** La fila del teléfono en pocas palabras; el detalle completo se abre al tocar el nombre. */
const getShortStatus = (product: ISaleAvailability) => {
    const count = getSellableCount(product);
    const missing = product.limitingIngredient ? ` · falta ${product.limitingIngredient}` : "";
    if (!product.isAvailable) return product.availabilityMode === "AUTOMATIC" ? `Agotado${missing}` : "Apagado a mano";
    if (count === null) return "Disponible";
    if (count <= 0) return `Se vende igual${missing}`;
    if (count >= PLENTY_COUNT) return "Hay de sobra";
    return product.productionMode === "BATCH" ? `Quedan ${count}` : `Alcanza para ${count}`;
};

const isRunningLow = (product: ISaleAvailability) => {
    const count = getSellableCount(product);
    return product.isAvailable && count !== null && count > 0 && count < LOW_COUNT;
};

const isInStateFilter = (product: ISaleAvailability, filter: StateFilter) =>
    filter === "todos" || (filter === "disponibles" ? product.isAvailable : !product.isAvailable);

interface IGestionDisponibilidadProps {
    token: string;
    onSessionExpired: () => void;
    canQuickActivate?: boolean;
}

export const GestionDisponibilidad = ({ token, onSessionExpired, canQuickActivate = true }: IGestionDisponibilidadProps) => {
    const [products, setProducts] = useState<ISaleAvailability[]>([]);
    const [search, setSearch] = useState("");
    const [categoryId, setCategoryId] = useState(ALL_CATEGORIES);
    const [stateFilter, setStateFilter] = useState<StateFilter>("todos");
    const [page, setPage] = useState(1);
    const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
    const [error, setError] = useState("");
    const [isLoading, setIsLoading] = useState(true);
    const [activating, setActivating] = useState<ISaleAvailability | null>(null);
    const [reloadKey, setReloadKey] = useState(0);
    const isPhone = useMediaQuery("(max-width: 720px)");
    const [openId, setOpenId] = useState<string | null>(null);
    const opened = isPhone ? products.find((product) => product.variantId === openId) : undefined;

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

        const loadProducts = async () => {
            try {
                const data = await fetchGestionAvailability(token, controller.signal);
                setProducts(data.products);
                setError("");
            } catch (requestError) {
                if (controller.signal.aborted) return;
                handleRequestError(requestError, "No pudimos cargar los productos.");
            } finally {
                setIsLoading(false);
            }
        };

        void loadProducts();
        return () => controller.abort();
    }, [token, handleRequestError, revision, reloadKey]);

    const categories = useMemo(() => {
        const byId = new Map<string, { id: string; name: string; count: number }>();
        products.forEach((product) => {
            const id = product.categoryId ?? "";
            const current = byId.get(id) ?? { id, name: product.categoryName, count: 0 };
            byId.set(id, { ...current, count: current.count + 1 });
        });
        return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
    }, [products]);

    // Categoría y búsqueda primero: así cada filtro de estado muestra cuántos quedarían
    const matching = useMemo(() => {
        const key = getSearchKey(search);
        return products.filter(
            (product) =>
                (categoryId === ALL_CATEGORIES || (product.categoryId ?? "") === categoryId) &&
                (!key || getSearchKey(`${product.name} ${product.variantName}`).includes(key))
        );
    }, [products, search, categoryId]);

    const stateCounts = useMemo(
        () =>
            Object.fromEntries(
                STATE_FILTERS.map(({ id }) => [id, matching.filter((product) => isInStateFilter(product, id)).length])
            ) as Record<StateFilter, number>,
        [matching]
    );

    const visible = useMemo(
        () => matching.filter((product) => isInStateFilter(product, stateFilter)),
        [matching, stateFilter]
    );

    const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    const currentPage = Math.min(page, pageCount);
    const pageItems = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    const setAvailabilityLocally = (variantId: string, isAvailable: boolean) =>
        setProducts((current) =>
            current.map((product) => (product.variantId === variantId ? { ...product, isAvailable } : product))
        );

    const setPending = (variantId: string, isPending: boolean) =>
        setPendingIds((current) => {
            const next = new Set(current);
            if (isPending) next.add(variantId);
            else next.delete(variantId);
            return next;
        });

    // Se cambia en pantalla al instante y se deshace si el API no lo acepta
    const toggleAvailability = async (product: ISaleAvailability) => {
        if (pendingIds.has(product.variantId)) return;

        const nextValue = !product.isAvailable;
        setError("");
        setPending(product.variantId, true);
        setAvailabilityLocally(product.variantId, nextValue);

        try {
            const { product: updated } = await changeGestionAvailability(token, product.itemId, product.variantId, nextValue);
            setProducts((current) => current.map((entry) => entry.variantId === product.variantId ? { ...entry, ...updated } : entry));
        } catch (requestError) {
            setAvailabilityLocally(product.variantId, product.isAvailable);
            handleRequestError(requestError, `No pudimos cambiar ${product.name}. Quedó como estaba; intenta de nuevo.`);
        } finally {
            setPending(product.variantId, false);
        }
    };

    const changeFilter = (apply: () => void) => {
        apply();
        setPage(1);
    };

    return (
        <main className="ges-main">
            <div className="ges-avail-filters">
                <label className="ges-sr-only" htmlFor="ges-avail-search">Buscar producto</label>
                <input
                    id="ges-avail-search"
                    className="ges-search"
                    type="search"
                    placeholder="Buscar producto…"
                    autoComplete="off"
                    value={search}
                    onChange={(event) => changeFilter(() => setSearch(event.target.value))}
                />

                <SheetSelect<string>
                    label="Categoría"
                    className="ges-select ges-select--flush"
                    value={categoryId}
                    options={[
                        { id: ALL_CATEGORIES, label: "Todas", count: products.length },
                        ...categories.map((category) => ({ id: category.id, label: category.name, count: category.count })),
                    ]}
                    onChange={(id) => changeFilter(() => setCategoryId(id))}
                />

                <div className="ges-tabs ges-tabs--flush fsheet-wide" role="group" aria-label="Categoría">
                    <button
                        type="button"
                        className="ges-tab"
                        aria-pressed={categoryId === ALL_CATEGORIES}
                        onClick={() => changeFilter(() => setCategoryId(ALL_CATEGORIES))}
                    >
                        Todas
                        <small>{products.length}</small>
                    </button>
                    {categories.map((category) => (
                        <button
                            key={category.id}
                            type="button"
                            className="ges-tab"
                            aria-pressed={categoryId === category.id}
                            onClick={() => changeFilter(() => setCategoryId(category.id))}
                        >
                            {category.name}
                            <small>{category.count}</small>
                        </button>
                    ))}
                </div>

                <div className="ges-avail-states" role="group" aria-label="Estado">
                    {STATE_FILTERS.map((option) => (
                        <button
                            key={option.id}
                            type="button"
                            className="ges-tab"
                            aria-pressed={stateFilter === option.id}
                            onClick={() => changeFilter(() => setStateFilter(option.id))}
                        >
                            {option.label}
                            <small>{stateCounts[option.id]}</small>
                        </button>
                    ))}
                </div>
            </div>

            {error ? <p className="ges-error" role="alert">{error}</p> : null}

            {isLoading ? (
                <OpsSkeleton label="Cargando…" />
            ) : products.length === 0 ? (
                <OpsEmpty title="No hay productos a la venta en esta tienda." />
            ) : pageItems.length === 0 ? (
                <OpsEmpty title="Ningún producto coincide con los filtros." />
            ) : (
                <ul className={`ges-avail-list${isPhone ? " is-short" : ""}`}>
                    {pageItems.map((product) => {
                        const isPending = pendingIds.has(product.variantId);
                        const fullName = product.variantName ? `${product.name} · ${product.variantName}` : product.name;

                        return (
                            <li key={product.variantId} className={`ges-avail${product.isAvailable ? "" : " is-off"}`}>
                                <div className="ges-avail__body">
                                    {isPhone ? (
                                        <button type="button" className="ges-avail__open" aria-haspopup="dialog" onClick={() => setOpenId(product.variantId)}>
                                            <span className="ges-avail__name">
                                                {product.name}
                                                {product.variantName ? <em> · {product.variantName}</em> : null}
                                            </span>
                                            <span className="ges-avail__short">{getShortStatus(product)}</span>
                                        </button>
                                    ) : (
                                    <>
                                    <div className="ges-avail__name">
                                        {product.name}
                                        {product.variantName ? <em> · {product.variantName}</em> : null}
                                    </div>
                                    <div className="ges-avail__meta">
                                        {product.productionMode==="BATCH"?"Stock: "+product.usableStock+" · ":""}
                                        {product.productionMode==="MADE_TO_ORDER"?"Se pueden preparar: "+product.maxProducible+" · ":""}
                                        {product.limitingIngredient?"Limitado por: "+product.limitingIngredient+" · ":""}
                                        {product.nextExpiration?expirationLabel(product.nextExpiration)+" · ":""}
                                        {product.warning?product.warning+" · ":""}
                                        {product.availabilityMode === "MANUAL_ON" ? "Prendido a mano · no se apaga al faltar insumos · " : product.availabilityMode === "AUTOMATIC" ? "Sigue el inventario: se apaga si faltan insumos · " : ""}{product.categoryName}
                                        {product.price !== null ? ` · ${formatCash(product.price)}` : ""}
                                    </div>
                                    </>
                                    )}
                                    {canQuickActivate && isQuickActivatable(product) ? (
                                        <button type="button" className="ges-btn ges-avail__quick" onClick={() => setActivating(product)}>
                                            Activar rápido
                                        </button>
                                    ) : null}
                                </div>
                                {isPhone && isRunningLow(product) ? <span className="ges-avail__low">Queda poco</span> : null}
                                <label className={`ges-check${isPending ? " is-busy" : ""}`}>
                                    <span className="ges-check__label">
                                        {product.availabilityMode ? availabilityLabel(product as ProductAvailability) : product.isAvailable ? "Disponible" : "Apagado"}
                                    </span>
                                    <input
                                        type="checkbox"
                                        checked={product.isAvailable}
                                        aria-label={`${fullName} disponible`}
                                        aria-busy={isPending}
                                        disabled={isPending}
                                        onChange={() => void toggleAvailability(product)}
                                    />
                                </label>
                            </li>
                        );
                    })}
                </ul>
            )}

            <GestionPager page={currentPage} pageCount={pageCount} onChange={setPage} />

            {opened ? (
                <FullSheet title={opened.variantName ? `${opened.name} · ${opened.variantName}` : opened.name} onClose={() => setOpenId(null)}>
                    {() => (
                        <>
                            <OpsFacts
                                items={[
                                    { label: "Estado", value: opened.availabilityMode ? availabilityLabel(opened as ProductAvailability) : opened.isAvailable ? "Disponible" : "Apagado" },
                                    ...(getSellableCount(opened) !== null
                                        ? [{ label: opened.productionMode === "BATCH" ? "Stock" : "Se pueden preparar", value: getSellableCount(opened) }]
                                        : []),
                                    ...(opened.limitingIngredient ? [{ label: "Limitado por", value: opened.limitingIngredient }] : []),
                                    ...(opened.nextExpiration ? [{ label: "Vencimiento", value: expirationLabel(opened.nextExpiration) }] : []),
                                    { label: "Categoría", value: opened.categoryName },
                                    ...(opened.price !== null ? [{ label: "Precio", value: formatCash(opened.price) }] : []),
                                ]}
                            />
                            {opened.warning ? <p className="ges-avail__meta">{opened.warning}</p> : null}
                            {opened.availabilityMode === "MANUAL_ON" ? (
                                <p className="ges-avail__meta">Prendido a mano: no se apaga al faltar insumos.</p>
                            ) : opened.availabilityMode === "AUTOMATIC" ? (
                                <p className="ges-avail__meta">Sigue el inventario: se apaga si faltan insumos.</p>
                            ) : null}
                        </>
                    )}
                </FullSheet>
            ) : null}

            {activating ? (
                <QuickActivationDialog
                    token={token}
                    product={{ variantId: activating.variantId, name: activating.variantName ? `${activating.name} · ${activating.variantName}` : activating.name }}
                    limitingIngredient={activating.limitingIngredient}
                    onSaved={() => setReloadKey((key) => key + 1)}
                    onClose={() => setActivating(null)}
                />
            ) : null}
        </main>
    );
};
