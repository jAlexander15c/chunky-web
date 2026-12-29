import { FormError } from "./admin/form-error";
import { useInventoryRevision } from "@/helpers/inventory-live";
import { fetchInventoryReceiptFailures } from "@/helpers/inventory";
import type { InventoryReceiptFailure } from "@/helpers/inventory";
import { InventoryBatchDialog } from "./inventory-batch-dialog";
import { SupplyToProductDialog } from "./supply-to-product-dialog";
import { WASTE_REASON_LABEL } from "@/helpers/product-waste";
import type { IWasteMovement } from "@/helpers/product-waste";
import { isIntermediate } from "@/helpers/inventory";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { FullSheet, OpsEmpty, OpsFacts, OpsRow, OpsSkeleton, SheetSelect } from "@/components";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SectionTabs } from "./admin/section-tabs";
import {
    HttpError,
    SUPPLY_CATEGORY_LABEL,
    createSupply,
    fetchMovements,
    fetchProducts,
    fetchSupplies,
    fetchSupplySubcategories,
    formatDayClock,
    formatInPresentation,
    formatQuantity,
    changeSupplyUnit,
    discontinueSupply,
    restoreSupply,
    restoreMenuItem,
    getPresentation,
    getPageSlice,
    getSafePage,
    updateSupply,
} from "@/helpers";
import type { IMovement, IProductStatus, ISupplyStatus, ISupplySubcategory, MovementType, SupplyCategory } from "@/helpers";
import { AdminPagination } from "./admin-pagination";
import { AdminWaste } from "./admin-waste";
import { PurchaseDialog } from "./inventory-purchase-dialog";
import {
    REFRESH_MS,
    TABLE_PAGE_SIZE,
    MOVEMENTS_PAGE_SIZE,
    SEARCH_DEBOUNCE_MS,
    SUPPLY_CATEGORIES,
    MOVEMENT_LABEL,
    MOVEMENT_TYPES,
    getMovementOrigin,
    SUPPLY_SORTS,
    getSortedSupplies,
    getSearchKey,
    useDebouncedValue,
} from "./admin/inventory-helpers";
import type { SupplySort } from "./admin/inventory-helpers";
import { FilterChips, SearchInput } from "./admin/inventory-filters";
import { CoverageRing } from "./admin/inventory-ring";
import { SupplyFormDialog } from "./admin/inventory-supply-form";
import { SupplyTypesSheet } from "./admin/supply-types-sheet";
import {
    NO_TYPE_LABEL,
    countSuppliesByType,
    filterSuppliesByType,
    getGroupedPage,
    getTypeFilterLabel,
    groupSuppliesByType,
} from "./admin/supply-types";
import type { ISupplyPageGroup, SupplyTypeFilter } from "./admin/supply-types";
import { DiscontinuedProductList, DiscontinuedSupplyList, DiscontinuedToggle } from "./admin/discontinued-list";
import { getDiscontinuedOnly, getInUse } from "@/helpers/discontinued";
import type { IDiscontinuedRecipeRef } from "@/helpers/discontinued";
import { getShoppingList } from "./admin/shopping-list";
import { ShoppingListSheet } from "./admin/shopping-list-sheet";

type PendingAction =
    { kind: "edit" | "batches" | "to-product" | "purchase"; supply: ISupplyStatus };

/* ============ Inventario ============ */

interface IAdminInventoryProps {
    token: string;
    onSessionExpired: () => void;
    /** Cambia cuando el tablero leyó recibos nuevos: hay que volver a cargar. */
    refreshKey: number;
    /** Período del encabezado: lo usa la merma. */
    from: string;
    to: string;
}

type InventoryTab = "comprados" | "elaborados" | "productos" | "historial";
type HistoryView = "movimientos" | "merma";
type SupplyCategoryFilter = SupplyCategory | "todos";
type MovementTypeFilter = MovementType | "todos";
type MovementKindFilter = "supply" | "product" | "todos";

interface ISupplyListProps {
    supplies: ISupplyStatus[];
    /** Con grupos, cada uno lleva su encabezado ("Lácteos · 9") y `supplies` no se usa. */
    groups?: ISupplyPageGroup[];
    /** "Insumo" o "Elaborado" en la cabecera de la primera columna. */
    nameLabel: string;
    onEdit: (supply: ISupplyStatus) => void;
    onBatches: (supply: ISupplyStatus) => void;
    /** Abre Historial con los movimientos de este insumo. */
    onHistory: (supply: ISupplyStatus) => void;
}

/** Lo que hay que atender, para la fila corta del teléfono; lo que está bien no lleva etiqueta. */
const renderSupplyTag = (supply: ISupplyStatus) => {
    if (supply.stock <= 0) return <span className="adm-pill is-crit">Se acabó</span>;
    if (supply.state === "comprar" || supply.state === "pedir") {
        return <span className="adm-pill is-warn">{isIntermediate(supply) ? "Por preparar" : "Por comprar"}</span>;
    }
    return null;
};

/** Comprados y Elaborados en el teléfono: dos líneas por insumo; Editar y Lotes van dentro. */
const SupplyRows = ({ supplies, groups, onEdit, onBatches, onHistory }: Omit<ISupplyListProps, "nameLabel">) => {
    const [openId, setOpenId] = useState<number | null>(null);
    const lists = groups ?? [{ key: "todos", label: "", total: 0, supplies }];
    const opened = lists.flatMap((group) => group.supplies).find((supply) => supply.id === openId);
    const quantity = opened ? `${formatQuantity(opened.stock)} ${opened.unit}` : "";
    const presentation = opened ? getPresentation(opened) : null;
    const inPresentation = opened && presentation ? formatInPresentation(opened.stock, presentation, opened.unit) : quantity;

    return (
        <>
            {lists.map((group) => (
                <Fragment key={group.key}>
                    {groups ? <h3 className="adm-rows-group">{group.label} <small>· {group.total}</small></h3> : null}
                    <ul className="ops-rows">
                        {group.supplies.map((supply) => (
                            <li key={supply.id}>
                                <OpsRow
                                    title={supply.name}
                                    detail={isIntermediate(supply) ? "Preparado en el local" : supply.supplier ?? "Sin proveedor"}
                                    aside={<>{formatQuantity(supply.stock)} {supply.unit}{renderSupplyTag(supply)}</>}
                                    onClick={() => setOpenId(supply.id)}
                                />
                            </li>
                        ))}
                    </ul>
                </Fragment>
            ))}
            {opened ? (
                <FullSheet
                    title={opened.name}
                    onClose={() => setOpenId(null)}
                    footer={(close) => (
                        <div className="adm-row-actions">
                            <button type="button" className="adm-btn adm-btn--solid" onClick={() => close(() => onEdit(opened))}>Editar</button>
                            <button type="button" className="adm-btn" onClick={() => close(() => onBatches(opened))}>Lotes</button>
                            <button type="button" className="adm-btn" onClick={() => close(() => onHistory(opened))}>Ver historial</button>
                        </div>
                    )}
                >
                    {() => (
                        <OpsFacts
                            items={[
                                { label: "Quedan", value: quantity },
                                ...(inPresentation !== quantity ? [{ label: "En presentaciones", value: inPresentation }] : []),
                                { label: "Alcanza", value: <CoverageRing supply={opened} /> },
                                { label: isIntermediate(opened) ? "Origen" : "Proveedor", value: isIntermediate(opened) ? "Preparado en el local" : opened.supplier ?? "Sin proveedor" },
                            ]}
                        />
                    )}
                </FullSheet>
            ) : null}
        </>
    );
};

/** Las filas de Comprados y Elaborados son las mismas; cambian el texto bajo el nombre y los filtros. */
const SupplyTable = ({
    supplies,
    groups,
    nameLabel,
    onEdit,
    onBatches,
}: ISupplyListProps) => (
    <div className="adm-scroll">
        <table className="adm-table adm-table--compact adm-table--cards adm-inv-table">
            <thead>
                <tr>
                    <th>{nameLabel}</th>
                    <th className="num">Quedan</th>
                    <th>Alcanza</th>
                    <th aria-label="Acciones" />
                </tr>
            </thead>
            <tbody>
                {(groups ?? [{ key: "todos", label: "", total: 0, supplies }]).map((group) => (
                    <Fragment key={group.key}>
                        {groups ? (
                            <tr className="adm-group-row">
                                <td colSpan={4}>
                                    {group.label}
                                    <small>· {group.total}</small>
                                </td>
                            </tr>
                        ) : null}
                        {group.supplies.map((supply) => (
                    <tr key={supply.id}>
                        <td className="adm-name">
                            {supply.name}
                            {isIntermediate(supply) ? <em>Preparado en el local</em> : supply.supplier ? <em>{supply.supplier}</em> : null}
                        </td>
                        <td className="num adm-card-qty" data-label="Quedan">
                            {formatQuantity(supply.stock)} {supply.unit}
                            {getPresentation(supply) ? (
                                <small className="adm-qty-pres">{formatInPresentation(supply.stock, getPresentation(supply)!, supply.unit)}</small>
                            ) : null}
                        </td>
                        <td data-label="Alcanza">
                            <CoverageRing supply={supply} />
                        </td>
                        <td className="adm-actions">
                            <button
                                type="button"
                                className="adm-btn adm-btn--sm"
                                aria-label={`Editar ${supply.name}`}
                                onClick={() => onEdit(supply)}
                            >
                                Editar
                            </button>
                            <button
                                type="button"
                                className="adm-btn adm-btn--sm"
                                aria-label={`Lotes de ${supply.name}`}
                                onClick={() => onBatches(supply)}
                            >
                                Lotes
                            </button>
                        </td>
                    </tr>
                        ))}
                    </Fragment>
                ))}
            </tbody>
        </table>
    </div>
);

/** Cuánto queda de lo hecho hoy: barra neutra, sin colores de estado. Lo que se prepara al pedir no lleva cuenta. */
const getProductProgress = (product: IProductStatus) => {
    if (product.productionMode === "MADE_TO_ORDER") return { mode: "Al momento", note: "Se prepara al pedir", percent: null };
    if (product.productionMode !== "BATCH" && !product.isTracked) return { mode: null, note: "Sin control de stock", percent: null };
    const percent = product.producedToday > 0 ? Math.max(0, Math.min(100, (product.stock / product.producedToday) * 100)) : 0;
    return { mode: product.productionMode === "BATCH" ? "Por tanda" : null, note: null, percent };
};

export const AdminInventory = ({ token, onSessionExpired, refreshKey, from, to }: IAdminInventoryProps) => {
    const [receiptFailures,setReceiptFailures]=useState<InventoryReceiptFailure[]>([]);
    const isPhone = useMediaQuery("(max-width: 720px)");
    const SupplyList = isPhone ? SupplyRows : SupplyTable;
    const [supplies, setSupplies] = useState<ISupplyStatus[]>([]);
    const [products, setProducts] = useState<IProductStatus[]>([]);
    const [error, setError] = useState("");
    const [isLoading, setIsLoading] = useState(true);
    const [pending, setPending] = useState<PendingAction | null>(null);
    const [isCreatingSupply, setIsCreatingSupply] = useState(false);
    const [isShoppingListOpen, setIsShoppingListOpen] = useState(false);
    const [tab, setTab] = useState<InventoryTab>("comprados");
    const [historyView, setHistoryView] = useState<HistoryView>("movimientos");
    // "Ya no se usa": en lugar de la tabla, lo descontinuado de la pestaña con su botón para volver a usarlo
    const [showDiscontinued, setShowDiscontinued] = useState(false);
    const [restoringId, setRestoringId] = useState<string | null>(null);

    // Insumos (Comprados y Elaborados comparten búsqueda, orden y página)
    const [supplySearch, setSupplySearch] = useState("");
    const [supplyCategory, setSupplyCategory] = useState<SupplyCategoryFilter>("todos");
    const [supplyType, setSupplyType] = useState<SupplyTypeFilter>("todos");
    const [subcategories, setSubcategories] = useState<ISupplySubcategory[]>([]);
    const [isManagingTypes, setIsManagingTypes] = useState(false);
    const [supplySort, setSupplySort] = useState<SupplySort>("urgente");
    const [supplyPage, setSupplyPage] = useState(1);

    // Productos
    const [productSearch, setProductSearch] = useState("");
    const [productPage, setProductPage] = useState(1);

    // Movimientos: se filtran y paginan en el servidor
    const [movements, setMovements] = useState<IMovement[]>([]);
    const [movementsTotal, setMovementsTotal] = useState(0);
    const [movementSearch, setMovementSearch] = useState("");
    const [movementType, setMovementType] = useState<MovementTypeFilter>("todos");
    const [movementKind, setMovementKind] = useState<MovementKindFilter>("todos");
    const [movementPage, setMovementPage] = useState(1);
    // El insumo desde el que se abrió Historial y la pestaña a la que se vuelve
    const [historyOf, setHistoryOf] = useState<{ supply: ISupplyStatus; from: InventoryTab } | null>(null);
    const historySupplyId = historyOf?.supply.id;
    const [movementsVersion, setMovementsVersion] = useState(0);
    const debouncedMovementSearch = useDebouncedValue(movementSearch.trim(), SEARCH_DEBOUNCE_MS);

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

    const revision = useInventoryRevision();
    const loadStock = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const [suppliesData, productsData, failureData, typesData] = await Promise.all([
                    fetchSupplies(token, signal),
                    fetchProducts(token, signal),
                    fetchInventoryReceiptFailures(token,signal),
                    // Los tipos son un extra: si fallan, el inventario sigue funcionando sin ellos
                    fetchSupplySubcategories(token, signal).catch(() => ({ subcategories: [] as ISupplySubcategory[] })),
                ]);
                if (signal?.aborted) return;
                setSubcategories(typesData.subcategories);
                setReceiptFailures(failureData.failures);
                // El inventario de un producto por lotes se ve en Productos, no como insumo (igual que en Gestión)
                setSupplies(suppliesData.supplies.filter((supply) => supply.inventoryType !== "PREPARED_PRODUCT" && supply.preparationMode !== "MADE_TO_ORDER"));
                setProducts(productsData.products);
                setError("");
            } catch (requestError) {
                if (signal?.aborted) return;
                handleError(requestError, "No pudimos cargar el inventario.");
            } finally {
                if (!signal?.aborted) setIsLoading(false);
            }
        },
        [token, handleError]
    );

    useEffect(() => {
        const controller = new AbortController();
        void loadStock(controller.signal);

        const timer = window.setInterval(() => {
            void loadStock();
            setMovementsVersion((version) => version + 1);
        }, REFRESH_MS);
        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, [loadStock, refreshKey, revision]);

    useEffect(() => {
        const controller = new AbortController();

        fetchMovements(
            token,
            {
                limit: MOVEMENTS_PAGE_SIZE,
                offset: (movementPage - 1) * MOVEMENTS_PAGE_SIZE,
                type: movementType === "todos" ? undefined : movementType,
                kind: movementKind === "todos" ? undefined : movementKind,
                supplyId: historySupplyId,
                search: debouncedMovementSearch || undefined,
            },
            controller.signal
        )
            .then((data) => {
                if (controller.signal.aborted) return;
                setMovements(data.movements);
                setMovementsTotal(data.total);
                // Si entraron o salieron movimientos, la página pedida puede ya no existir
                setMovementPage((page) => getSafePage(page, data.total, MOVEMENTS_PAGE_SIZE));
            })
            .catch((requestError) => {
                if (controller.signal.aborted) return;
                handleError(requestError, "No pudimos cargar los movimientos.");
            });

        return () => controller.abort();
    }, [token, movementPage, movementType, movementKind, historySupplyId, debouncedMovementSearch, movementsVersion, refreshKey, handleError, revision]);

    /** Después de registrar algo cambian el stock y los movimientos. */
    const reloadAll = async () => {
        await loadStock();
        setMovementsVersion((version) => version + 1);
    };

    // Lo descontinuado no entra en tablas, conteos ni filtros: se ve aparte con "Ya no se usa"
    const activeSupplies = useMemo(() => getInUse(supplies), [supplies]);
    const purchasedSupplies = useMemo(() => activeSupplies.filter((supply) => !isIntermediate(supply)), [activeSupplies]);
    const preparedSupplies = useMemo(() => activeSupplies.filter((supply) => isIntermediate(supply)), [activeSupplies]);
    const discontinuedPurchased = useMemo(() => getDiscontinuedOnly(supplies).filter((supply) => !isIntermediate(supply)), [supplies]);
    const discontinuedPrepared = useMemo(() => getDiscontinuedOnly(supplies).filter((supply) => isIntermediate(supply)), [supplies]);
    const activeProducts = useMemo(() => getInUse(products), [products]);
    // Un producto con varias variantes se apaga entero: una sola tarjeta por producto del menú
    const discontinuedProducts = useMemo(
        () => getDiscontinuedOnly(products).filter((product, index, list) => list.findIndex((other) => other.itemId === product.itemId) === index),
        [products]
    );
    const shoppingCount = useMemo(() => getShoppingList(activeSupplies).count, [activeSupplies]);

    // Elaborados no se filtran por categoría: la categoría es de lo que se compra
    // Los tipos son de cada categoría: solo hay filtro de tipo con una categoría elegida
    const categorySupplies = useMemo(
        () => (supplyCategory === "todos" ? [] : purchasedSupplies.filter((supply) => supply.category === supplyCategory)),
        [purchasedSupplies, supplyCategory]
    );
    const categoryTypes = useMemo(
        () => (supplyCategory === "todos" ? [] : subcategories.filter((type) => type.category === supplyCategory)),
        [subcategories, supplyCategory]
    );
    const typeCounts = useMemo(() => countSuppliesByType(categorySupplies), [categorySupplies]);
    // Si borraron el tipo elegido, se vuelve a "Todos"
    const activeType: SupplyTypeFilter =
        supplyCategory === "todos" || (typeof supplyType === "number" && !categoryTypes.some((type) => type.id === supplyType)) ? "todos" : supplyType;
    const isTypeFilterVisible = tab === "comprados" && supplyCategory !== "todos";
    const isGroupedByType = isTypeFilterVisible && activeType === "todos";

    const filteredSupplies = useMemo(() => {
        const search = getSearchKey(supplySearch);
        const source = tab === "elaborados" ? preparedSupplies : purchasedSupplies;
        const matching = filterSuppliesByType(
            source.filter(
                (supply) =>
                    (tab === "elaborados" || supplyCategory === "todos" || supply.category === supplyCategory) &&
                    (!search || getSearchKey(`${supply.name} ${supply.supplier ?? ""}`).includes(search))
            ),
            tab === "elaborados" ? "todos" : activeType
        );
        return getSortedSupplies(matching, supplySort);
    }, [tab, purchasedSupplies, preparedSupplies, supplySearch, supplyCategory, activeType, supplySort]);

    const supplyGroups = useMemo(
        () => (isGroupedByType ? groupSuppliesByType(filteredSupplies, categoryTypes) : []),
        [isGroupedByType, filteredSupplies, categoryTypes]
    );

    const filteredProducts = useMemo(() => {
        const search = getSearchKey(productSearch);
        return activeProducts.filter((product) => !search || getSearchKey(product.name).includes(search));
    }, [activeProducts, productSearch]);

    // Con la búsqueda escrita, la lista de lo que ya no se usa también se filtra
    const searchedDiscontinuedSupplies = useMemo(() => {
        const search = getSearchKey(supplySearch);
        return (tab === "elaborados" ? discontinuedPrepared : discontinuedPurchased).filter(
            (supply) => !search || getSearchKey(`${supply.name} ${supply.supplier ?? ""}`).includes(search)
        );
    }, [tab, discontinuedPrepared, discontinuedPurchased, supplySearch]);
    const searchedDiscontinuedProducts = useMemo(() => {
        const search = getSearchKey(productSearch);
        return discontinuedProducts.filter((product) => !search || getSearchKey(product.name).includes(search));
    }, [discontinuedProducts, productSearch]);

    const discontinuedCount = tab === "productos" ? discontinuedProducts.length : tab === "elaborados" ? discontinuedPrepared.length : discontinuedPurchased.length;
    // Si ya no queda nada descontinuado en esta pestaña, se vuelve a la tabla sola
    const isShowingDiscontinued = showDiscontinued && discontinuedCount > 0;

    const currentSupplyPage = getSafePage(supplyPage, filteredSupplies.length, TABLE_PAGE_SIZE);
    const currentProductPage = getSafePage(productPage, filteredProducts.length, TABLE_PAGE_SIZE);
    const hasSupplyFilters = supplySearch.trim() !== "" || (tab === "comprados" && supplyCategory !== "todos");

    const typeOptions: { id: SupplyTypeFilter; label: string; count: number }[] = [
        { id: "todos", label: "Todos", count: categorySupplies.length },
        ...categoryTypes.map((type) => ({ id: type.id as SupplyTypeFilter, label: type.name, count: typeCounts.byId.get(type.id) ?? 0 })),
        ...(typeCounts.none > 0 ? [{ id: "sin-tipo" as SupplyTypeFilter, label: NO_TYPE_LABEL, count: typeCounts.none }] : []),
    ];
    const hasMovementFilters = movementSearch.trim() !== "" || movementType !== "todos" || movementKind !== "todos";

    // Cada filtro vuelve a la primera página: la tercera de otro filtro no significa nada
    const changeSupplyFilter = <T,>(setter: (value: T) => void) => (value: T) => {
        setter(value);
        setSupplyPage(1);
    };
    const changeProductFilter = <T,>(setter: (value: T) => void) => (value: T) => {
        setter(value);
        setProductPage(1);
    };
    const changeMovementFilter = <T,>(setter: (value: T) => void) => (value: T) => {
        setter(value);
        setMovementPage(1);
    };

    const restoreSupplyAgain = async (supply: ISupplyStatus) => {
        setRestoringId(`insumo-${supply.id}`);
        try {
            await restoreSupply(token, supply.id);
            await reloadAll();
            setError("");
        } catch (requestError) {
            handleError(requestError, "No pudimos volver a usar el insumo.");
        } finally {
            setRestoringId(null);
        }
    };

    const restoreProductAgain = async (product: IProductStatus) => {
        setRestoringId(`producto-${product.itemId}`);
        try {
            await restoreMenuItem(token, product.itemId);
            await reloadAll();
            setError("");
        } catch (requestError) {
            handleError(requestError, "No pudimos volver a preparar el producto.");
        } finally {
            setRestoringId(null);
        }
    };

    const openHistory = (supply: ISupplyStatus) => {
        setHistoryOf({ supply, from: tab });
        clearMovementFilters();
        setHistoryView("movimientos");
        setTab("historial");
        window.scrollTo({ top: 0 });
    };

    // Vuelve a la lista como estaba: misma búsqueda, categoría y página
    const closeHistoryOf = () => {
        if (historyOf) setTab(historyOf.from);
        setHistoryOf(null);
        setMovementPage(1);
    };

    const changeTab = (next: InventoryTab) => {
        setHistoryOf(null);
        setMovementPage(1);
        setTab(next);
        setShowDiscontinued(false);
        setSupplyPage(1);
        setProductPage(1);
    };

    // Cada categoría tiene sus tipos: al cambiarla el tipo vuelve a "Todos"
    const changeSupplyCategory = (value: SupplyCategoryFilter) => {
        setSupplyCategory(value);
        setSupplyType("todos");
        setSupplyPage(1);
    };

    const clearSupplyFilters = () => {
        setSupplySearch("");
        setSupplyCategory("todos");
        setSupplyType("todos");
        setSupplyPage(1);
    };

    const clearMovementFilters = () => {
        setMovementSearch("");
        setMovementType("todos");
        setMovementKind("todos");
        setMovementPage(1);
    };

    if (isLoading) return <OpsSkeleton label="Cargando el inventario…" />;

    const tabOptions: { id: InventoryTab; label: string; count?: number }[] = [
        { id: "comprados", label: "Comprados", count: purchasedSupplies.length },
        { id: "elaborados", label: "Preparaciones", count: preparedSupplies.length },
        { id: "productos", label: "Productos de menú", count: activeProducts.length },
        { id: "historial", label: "Historial" },
    ];

    const isSupplyTab = tab === "comprados" || tab === "elaborados";

    return (
        <>
            {error ? <FormError className="adm-error">{error}</FormError> : null}

            {receiptFailures.length > 0 ? <div className="adm-error" role="alert"><strong>{receiptFailures.length} venta(s) pendientes de conciliar inventario.</strong><p>El recibo completo queda pendiente. Revisa la receta y las entradas que falten. Se reintenta automáticamente. Evita contar lo que queda después de vender hasta que se aplique el descuento.</p>{receiptFailures.map(failure=><p key={failure.receiptNumber}>Recibo {failure.receiptNumber}: {failure.error}</p>)}</div> : null}

            <div className="adm-inv__head">
                <div>
                    <span className="adm-band__sub">{tab === "productos" ? "Variantes con registro de inventario. La receta de cada producto es la que descuenta inventario."
                        : tab === "elaborados" ? "Entran con Preparé y salen al usarlas. Las que se hacen al pedir están en Recetas."
                        : tab === "historial" ? "Busca la venta, el lote, el conteo o la merma que cambió las existencias."
                        : "Entran por compra. Las ventas y las preparaciones descuentan lo usado. Contar ajusta al total físico."}</span>
                </div>
                <div className="adm-inv__actions">
                    <button type="button" className="adm-btn" onClick={() => setIsShoppingListOpen(true)}>
                        Lista de compras
                        <span className="adm-inv__count">{shoppingCount}</span>
                    </button>
                    <button type="button" className="adm-btn adm-btn--solid" onClick={() => setIsCreatingSupply(true)}>
                        + Nuevo insumo
                    </button>
                </div>
            </div>

            <div className="fsheet-wide">
                <SectionTabs<InventoryTab> label="Qué ver del inventario" tabs={tabOptions} value={tab} onChange={changeTab} />
            </div>
            <div className="adm-inv__select">
                <SheetSelect<InventoryTab>
                    label="Ver"
                    value={tab}
                    onChange={changeTab}
                    options={tabOptions.map((option) => ({ id: option.id, label: option.label, count: option.count }))}
                />
            </div>

            {/* ===== Comprados y Elaborados ===== */}
            {isSupplyTab ? (
                <div className="adm-card">
                    {tab === "comprados" ? (
                        <p className="adm-note">
                            Compras, conteos y mermas se registran en <Link className="adm-link adm-link--tap" to="/gestion?s=inventario">Gestión → Inventario</Link>.
                        </p>
                    ) : null}
                    <div className="adm-toolbar">
                        <SearchInput
                            id="adm-supply-search"
                            label="Buscar insumo"
                            value={supplySearch}
                            onChange={changeSupplyFilter(setSupplySearch)}
                            placeholder={tab === "comprados" ? "Buscar por nombre o proveedor…" : "Buscar elaborado…"}
                        />
                        {isShowingDiscontinued || (isPhone && tab === "comprados") ? null : (
                            <>
                                <label htmlFor="adm-supply-sort" className="adm-sr-only">Ordenar insumos</label>
                                <select
                                    id="adm-supply-sort"
                                    className="adm-select"
                                    value={supplySort}
                                    onChange={(event) => changeSupplyFilter(setSupplySort)(event.target.value as SupplySort)}
                                >
                                    {SUPPLY_SORTS.map((option) => (
                                        <option key={option.id} value={option.id}>{option.label}</option>
                                    ))}
                                </select>
                            </>
                        )}
                        {discontinuedCount > 0 ? (
                            <DiscontinuedToggle count={discontinuedCount} pressed={isShowingDiscontinued} onToggle={() => setShowDiscontinued((value) => !value)} />
                        ) : null}
                    </div>

                    {tab === "comprados" && !isShowingDiscontinued ? (
                        <div className="adm-filters">
                            <div className="fsheet-wide">
                                <FilterChips<SupplyCategoryFilter>
                                    label="Categoría"
                                    value={supplyCategory}
                                    onChange={changeSupplyCategory}
                                    options={[
                                        { id: "todos", label: "Todos", count: purchasedSupplies.length },
                                        ...SUPPLY_CATEGORIES.map((category) => ({
                                            id: category,
                                            label: SUPPLY_CATEGORY_LABEL[category],
                                            count: purchasedSupplies.filter((supply) => supply.category === category).length,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="adm-filter-pair">
                            <SheetSelect<SupplyCategoryFilter>
                                label="Categoría"
                                value={supplyCategory}
                                onChange={changeSupplyCategory}
                                options={[
                                    { id: "todos", label: "Todos", count: purchasedSupplies.length },
                                    ...SUPPLY_CATEGORIES.map((category) => ({
                                        id: category,
                                        label: SUPPLY_CATEGORY_LABEL[category],
                                        count: purchasedSupplies.filter((supply) => supply.category === category).length,
                                    })),
                                ]}
                            />
                            {isPhone ? (
                                <SheetSelect<SupplySort>
                                    label="Orden"
                                    value={supplySort}
                                    onChange={changeSupplyFilter(setSupplySort)}
                                    options={SUPPLY_SORTS.map((option) => ({ id: option.id, label: option.label }))}
                                />
                            ) : null}
                            </div>
                            {isTypeFilterVisible ? (
                                <div className="adm-types-filter">
                                    <div className="fsheet-wide">
                                        <FilterChips<SupplyTypeFilter>
                                            label={getTypeFilterLabel(supplyCategory as SupplyCategory)}
                                            value={activeType}
                                            onChange={changeSupplyFilter(setSupplyType)}
                                            options={typeOptions}
                                        />
                                    </div>
                                    <SheetSelect<SupplyTypeFilter>
                                        label={getTypeFilterLabel(supplyCategory as SupplyCategory)}
                                        value={activeType}
                                        onChange={changeSupplyFilter(setSupplyType)}
                                        options={typeOptions}
                                    />
                                    <button type="button" className="adm-link" onClick={() => setIsManagingTypes(true)}>
                                        Administrar tipos
                                    </button>
                                </div>
                            ) : null}
                        </div>
                    ) : null}

                    {isShowingDiscontinued ? (
                        searchedDiscontinuedSupplies.length === 0 ? (
                            <p className="adm-empty">Nada con esa búsqueda.</p>
                        ) : (
                            <DiscontinuedSupplyList
                                supplies={searchedDiscontinuedSupplies}
                                busyId={restoringId?.startsWith("insumo-") ? Number(restoringId.slice(7)) : null}
                                onRestore={(supply) => void restoreSupplyAgain(supply)}
                            />
                        )
                    ) : (tab === "comprados" ? purchasedSupplies : preparedSupplies).length === 0 ? (
                        <OpsEmpty
                            title={
                                tab === "comprados"
                                    ? "Todavía no hay insumos cargados. Cuando agregues el primero y lo cuentes dos veces, aquí aparece cuánto alcanza."
                                    : "Todavía no hay preparaciones. Lo que se hace en el local con una receta aparece aquí."
                            }
                        />
                    ) : filteredSupplies.length === 0 ? (
                        <p className="adm-empty">
                            Ningún insumo con esos filtros.{" "}
                            {hasSupplyFilters ? (
                                <button type="button" className="adm-link" onClick={clearSupplyFilters}>Quitar filtros</button>
                            ) : null}
                        </p>
                    ) : (
                        <>
                            <SupplyList
                                supplies={getPageSlice(filteredSupplies, currentSupplyPage, TABLE_PAGE_SIZE)}
                                groups={isGroupedByType ? getGroupedPage(supplyGroups, currentSupplyPage, TABLE_PAGE_SIZE) : undefined}
                                nameLabel={tab === "elaborados" ? "Preparación" : "Insumo"}
                                onEdit={(supply) => setPending({ kind: "edit", supply })}
                                onBatches={(supply) => setPending({ kind: "batches", supply })}
                                onHistory={openHistory}
                            />
                            <AdminPagination
                                page={currentSupplyPage}
                                pageSize={TABLE_PAGE_SIZE}
                                total={filteredSupplies.length}
                                onChange={setSupplyPage}
                            />
                        </>
                    )}
                </div>
            ) : null}

            {/* ===== Productos de menú ===== */}
            {tab === "productos" ? (
                <div className="adm-card">
                    {products.length === 0 ? (
                        <OpsEmpty title="Ningún producto está bajo control de stock todavía. Al activarlos, cada venta los descuenta sola." />
                    ) : (
                        <>
                            <div className="adm-toolbar">
                                <SearchInput
                                    id="adm-product-search"
                                    label="Buscar producto"
                                    value={productSearch}
                                    onChange={changeProductFilter(setProductSearch)}
                                    placeholder="Buscar producto…"
                                />
                                {discontinuedProducts.length > 0 ? (
                                    <DiscontinuedToggle count={discontinuedProducts.length} pressed={isShowingDiscontinued} onToggle={() => setShowDiscontinued((value) => !value)} />
                                ) : null}
                            </div>

                            {isShowingDiscontinued ? (
                                searchedDiscontinuedProducts.length === 0 ? (
                                    <OpsEmpty title="Nada con esa búsqueda." />
                                ) : (
                                    <DiscontinuedProductList
                                        products={searchedDiscontinuedProducts}
                                        busyId={restoringId?.startsWith("producto-") ? restoringId.slice(9) : null}
                                        onRestore={(product) => void restoreProductAgain(product)}
                                    />
                                )
                            ) : filteredProducts.length === 0 ? (
                                <OpsEmpty title="Ningún producto con esa búsqueda." />
                            ) : (
                                <>
                                    <div className="adm-scroll">
                                        <table className="adm-table adm-table--compact adm-table--cards adm-inv-table">
                                            <thead>
                                                <tr>
                                                    <th>Producto</th>
                                                    <th>Queda hoy</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {getPageSlice(filteredProducts, currentProductPage, TABLE_PAGE_SIZE).map((product) => {
                                                    const progress = getProductProgress(product);
                                                    return (
                                                        <tr key={product.variantId}>
                                                            <td className="adm-name">
                                                                {product.name}
                                                                {progress.mode ? <em>{progress.mode}</em> : null}
                                                            </td>
                                                            <td data-label="Queda hoy">
                                                                {progress.percent === null ? (
                                                                    <span className="adm-nodata">{progress.note}</span>
                                                                ) : (
                                                                    <span className="adm-made">
                                                                        <span>
                                                                            Queda <b>{formatQuantity(product.stock)}</b>
                                                                            {product.producedToday > 0 ? <> de {formatQuantity(product.producedToday)} hechos hoy</> : null}
                                                                        </span>
                                                                        <span className="adm-meter" role="presentation"><i style={{ width: `${progress.percent}%` }} /></span>
                                                                    </span>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                    <AdminPagination
                                        page={currentProductPage}
                                        pageSize={TABLE_PAGE_SIZE}
                                        total={filteredProducts.length}
                                        onChange={setProductPage}
                                    />
                                </>
                            )}
                        </>
                    )}
                </div>
            ) : null}

            {/* ===== Historial: movimientos y merma ===== */}
            {tab === "historial" ? (
                <>
                    <SectionTabs
                        label="Qué ver del historial"
                        tabs={[{ id: "movimientos", label: "Movimientos" }, { id: "merma", label: "Merma" }]}
                        value={historyView}
                        onChange={setHistoryView}
                    />

                    {historyView === "merma" ? (
                        <AdminWaste token={token} onSessionExpired={onSessionExpired} refreshKey={refreshKey + revision} from={from} to={to} />
                    ) : (
                    <section className="adm-band">
                        <div className="adm-band__head">
                            <h2 className="script">Movimientos</h2>
                            <span className="adm-band__sub">Todo lo que entró y salió, sin importar de dónde vino</span>
                            <span className="adm-src is-own">Inventario</span>
                        </div>

                        <div className="adm-card">
                            {historyOf ? (
                                <div className="adm-history-of">
                                    <b>{historyOf.supply.name}</b>
                                    <button type="button" className="adm-btn adm-btn--sm" onClick={() => { setHistoryOf(null); setMovementPage(1); }}>Ver todos</button>
                                    <button type="button" className="adm-btn adm-btn--sm" onClick={closeHistoryOf}>
                                        Volver a {historyOf.from === "elaborados" ? "Preparaciones" : "Comprados"}
                                    </button>
                                </div>
                            ) : (
                            <div className="adm-toolbar">
                                <SearchInput
                                    id="adm-movement-search"
                                    label="Buscar en movimientos"
                                    value={movementSearch}
                                    onChange={changeMovementFilter(setMovementSearch)}
                                    placeholder="Buscar insumo o producto…"
                                />
                                <label htmlFor="adm-movement-kind" className="adm-sr-only">Qué mostrar</label>
                                <select
                                    id="adm-movement-kind"
                                    className="adm-select"
                                    value={movementKind}
                                    onChange={(event) => changeMovementFilter(setMovementKind)(event.target.value as MovementKindFilter)}
                                >
                                    <option value="todos">Insumos y productos</option>
                                    <option value="supply">Solo insumos</option>
                                    <option value="product">Solo productos</option>
                                </select>
                            </div>
                            )}
                            <div className="adm-filters">
                                <FilterChips<MovementTypeFilter>
                                    label="Tipo"
                                    value={movementType}
                                    onChange={changeMovementFilter(setMovementType)}
                                    options={[
                                        { id: "todos", label: "Todos" },
                                        ...MOVEMENT_TYPES.map((type) => ({ id: type, label: MOVEMENT_LABEL[type] })),
                                    ]}
                                />
                            </div>

                            {movements.length === 0 ? (
                                <p className="adm-empty">
                                    {hasMovementFilters ? (
                                        <>
                                            Ningún movimiento con esos filtros.{" "}
                                            <button type="button" className="adm-link" onClick={clearMovementFilters}>Quitar filtros</button>
                                        </>
                                    ) : (
                                        "Sin movimientos todavía."
                                    )}
                                </p>
                            ) : (
                                <>
                                    {movements.map((movement) => (
                                        <div className="adm-mv" key={movement.id}>
                                            <span className="adm-mv__time">{formatDayClock(movement.createdAt)}</span>
                                            <span className={`adm-tag is-${movement.type}`}>{movement.referenceType==="PRODUCT_RECEIPT"?"Lote":movement.referenceType==="SUPPLY_PRODUCTION"&&movement.type==="produccion"?"Preparación":MOVEMENT_LABEL[movement.type]}</span>
                                            <span className="adm-mv__what">
                                                {movement.name}
                                                {movement.batchId ? <small> · Lote #{movement.batchId}</small> : null}
                                                {movement.balance !== null ? <small> · Saldo {formatQuantity(movement.balance)} {movement.unit}</small> : null}
                                                {movement.note ? <small> · {movement.note}</small> : null}
                                                {(movement as IWasteMovement).wasteReason ? (
                                                    <span className={`adm-tag is-waste-${(movement as IWasteMovement).wasteReason} adm-mv__reason`}>{WASTE_REASON_LABEL[(movement as IWasteMovement).wasteReason!]}</span>
                                                ) : null}
                                            </span>
                                            <span className={`adm-mv__qty${movement.quantity < 0 ? " is-neg" : " is-pos"}`}>
                                                {movement.quantity > 0 ? "+" : "−"}
                                                {formatQuantity(Math.abs(movement.quantity))} {movement.unit}
                                            </span>
                                            <span className="adm-mv__who">{movement.actorName ?? "—"}</span>
                                            <span className="adm-mv__from">{getMovementOrigin(movement)}</span>
                                        </div>
                                    ))}
                                    <AdminPagination
                                        page={movementPage}
                                        pageSize={MOVEMENTS_PAGE_SIZE}
                                        total={movementsTotal}
                                        onChange={setMovementPage}
                                    />
                                </>
                            )}
                        </div>
                    </section>
                    )}
                </>
            ) : null}

            {isShoppingListOpen ? (
                <ShoppingListSheet
                    supplies={activeSupplies}
                    onClose={() => setIsShoppingListOpen(false)}
                    onRegisterPurchase={(supply) => setPending({ kind: "purchase", supply })}
                />
            ) : null}

            {pending?.kind === "purchase" ? (
                <PurchaseDialog token={token} supply={pending.supply} onSaved={reloadAll} onClose={() => setPending(null)} />
            ) : null}

            {isCreatingSupply ? (
                <SupplyFormDialog
                    subcategories={subcategories}
                    onManageTypes={() => setIsManagingTypes(true)}
                    onSave={async (supply, conversion) => {
                        const created = await createSupply(token, supply);
                        if (conversion) await changeSupplyUnit(token, created.supply.id, conversion);
                        await reloadAll();
                    }}
                    onClose={() => setIsCreatingSupply(false)}
                />
            ) : null}

            {pending?.kind === "edit" ? (
                <SupplyFormDialog
                    supply={pending.supply}
                    subcategories={subcategories}
                    onManageTypes={() => setIsManagingTypes(true)}
                    onSave={async (supply, conversion, discontinued) => {
                        await updateSupply(token, pending.supply.id, supply);
                        if (conversion) await changeSupplyUnit(token, pending.supply.id, conversion);
                        // Solo si la casilla cambió; las recetas que lo usan vuelven al formulario como aviso
                        let recipes: IDiscontinuedRecipeRef[] = [];
                        if (discontinued === true) recipes = (await discontinueSupply(token, pending.supply.id)).recipes;
                        else if (discontinued === false) await restoreSupply(token, pending.supply.id);
                        await reloadAll();
                        return recipes;
                    }}
                    onClose={() => setPending(null)}
                    onConvertToProduct={() => setPending({ kind: "to-product", supply: pending.supply })}
                />
            ) : null}

            {isManagingTypes ? (
                <SupplyTypesSheet
                    token={token}
                    category={supplyCategory === "todos" ? "alimento" : supplyCategory}
                    onSessionExpired={onSessionExpired}
                    onClose={() => {
                        setIsManagingTypes(false);
                        void loadStock();
                    }}
                />
            ) : null}

            {pending?.kind === "to-product" ? (
                <SupplyToProductDialog token={token} supply={pending.supply} onSaved={reloadAll} onClose={() => setPending(null)} />
            ) : null}

            {pending?.kind === "batches" ? <InventoryBatchDialog token={token} supply={pending.supply} onChanged={reloadAll} onClose={()=>setPending(null)}/> : null}
        </>
    );
};
