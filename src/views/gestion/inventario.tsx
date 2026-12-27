import { handleTabKeys } from "@/helpers/tab-keys";
import { normalizeSearchText } from "@/helpers/search-picker";
import { showSavedNotice } from "@/helpers/saved-notice";
import { confirmUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { CountSheet } from "./count-sheet";
import { useInventoryRevision } from "@/helpers/inventory-live";
import {ProductLotDialog} from "../inventory-arrival-dialog";
import {expirationLabel, fetchExpiredLots, isIntermediate} from "@/helpers/inventory";
import {WASTE_REASON_LABEL, getExpiredAgoLabel, getExpiredLotsTitle, getExpiredUnits, groupExpiredLots} from "@/helpers/product-waste";
import type {IBatchProductStatus, IExpiredLot, IWasteMovement} from "@/helpers/product-waste";
import { getMovementAmount, getMovementLabel, getOwnMovements, getRecountSupply, getVoidExplanation } from "@/helpers/movement-void";
import {PurchaseDialog} from "../inventory-purchase-dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { AmountDialog, FullSheet, OpsEmpty, OpsSkeleton, SheetSelect } from "@/components";
import {
    HttpError,
    SUPPLY_CATEGORY_LABEL,
    fetchGestionMovements,
    fetchGestionProducts,
    fetchGestionSupplies,
    formatClock,
    formatCountAge,
    formatInPresentation,
    formatQuantity,
    getPresentation,
    registerGestionCount,
    registerGestionProduction,
    registerGestionWaste,
    voidGestionMovement,
} from "@/helpers";
import type { ISupplyStatus, SupplyCategory } from "@/helpers";

import { GestionDisponibilidad } from "./disponibilidad";
import { GestionOpciones } from "./disponibilidad-opciones";
import { ExpiredLotsDialog } from "./expired-lots-dialog";
import { InventoryExitDialog } from "./inventory-exit-dialog";
import { ProduceSupplyDialog } from "./produce-supply-dialog";
import { ProductWasteDialog } from "./product-waste-dialog";
import { VoidMovementDialog } from "./void-movement-dialog";
import { GestionPager } from "./pager";
import { GestionRecetas } from "./recetas";
import { CoverageRing } from "../admin/inventory-ring";
import { getShoppingList } from "../admin/shopping-list";
import { ShoppingListSheet } from "../admin/shopping-list-sheet";
import { getGroupedPage, groupSuppliesByType } from "../admin/supply-types";

/** Productos de menú (lotes y producción), insumos comprados y elaborados, prender o apagar del menú, y las recetas. */
type View = "productos" | "comprados" | "elaborados" | "disponibilidad" | "recetas";

const VIEWS: View[] = ["productos", "comprados", "elaborados", "disponibilidad", "recetas"];

const VIEW_LABEL: Record<View, string> = {
    productos: "Productos de menú",
    comprados: "Comprados",
    elaborados: "Preparaciones",
    disponibilidad: "Disponibilidad",
    recetas: "Recetas",
};

/** Dentro de Disponibilidad: productos u opciones de modificador. */
type AvailabilityView = "productos" | "opciones";

const CATEGORIES: SupplyCategory[] = ["alimento", "limpieza", "mantenimiento"];

/** Lo que se registra sobre un insumo: desde su fila o desde "¿Qué pasó?" eligiéndolo primero. */
type SupplyAction = "purchase" | "count" | "waste";

const SUPPLY_ACTION_TITLE: Record<SupplyAction, string> = {
    purchase: "¿Qué compraste?",
    count: "¿Qué contaste?",
    waste: "¿Qué se dañó?",
};

/** Pasado este plazo el conteo dejó de ser confiable. Mismo umbral que usa el API. */
const STALE_COUNT_DAYS = 7;

/** Listas cortas: en el teléfono se ve la página entera sin mucho scroll. */
const PAGE_SIZE = 10;

const getPageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));

const getPageSlice = <T,>(items: T[], page: number) => items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

const matchesSearch = (name: string, query: string) => normalizeSearchText(name).includes(normalizeSearchText(query));

type PendingAction =
    | { kind: SupplyAction; supply: ISupplyStatus }
    | { kind: "pick"; action: SupplyAction }
    | { kind: "production"; product: IBatchProductStatus }
    // "Se dañó" sobre un producto por lotes
    | { kind: "product-waste" }
    | { kind: "counts" }
    // Confirmar que se anula un registro propio de hoy
    | { kind: "void"; movement: IWasteMovement }
    // Confirmar que se botan los lotes vencidos del aviso
    | { kind: "expired" }
    // Sin producto: se elige del menú (el primer lote activa una galleta o un postre)
    | { kind: "arrival"; product?: IBatchProductStatus }
    | { kind: "exit"; variantId?: string }
    // Sin insumo: se elige entre los elaborados
    | { kind: "produce"; supply?: ISupplyStatus };

const QuickIcon = ({ children }: { children: ReactNode }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
    </svg>
);

/** Antes de una compra, un conteo o una merma desde "¿Qué pasó?": cuál insumo. */
const SupplyPicker = ({
    supplies,
    action,
    onPick,
    onClose,
}: {
    supplies: ISupplyStatus[];
    action: SupplyAction;
    onPick: (supply: ISupplyStatus) => void;
    onClose: () => void;
}) => {
    const [search, setSearch] = useState("");
    const matches = supplies.filter((supply) => matchesSearch(supply.name, search));

    return (
        <FullSheet title={SUPPLY_ACTION_TITLE[action]} onClose={onClose}>
            {(close) => (
                <div className="ges-pick">
                    <input
                        className="ges-search"
                        type="search"
                        placeholder="Buscar insumo"
                        aria-label="Buscar insumo"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                    <div className="fsheet__choices">
                        {matches.length === 0 ? <p className="ges-empty">Ningún insumo coincide.</p> : null}
                        {matches.map((supply) => (
                            <button key={supply.id} type="button" className="fsheet__choice" onClick={() => close(() => onPick(supply))}>
                                <span>{supply.name}</span>
                                <small>
                                    {formatQuantity(supply.stock)} {supply.unit}
                                </small>
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </FullSheet>
    );
};

interface IGestionInventarioProps {
    token: string;
    onSessionExpired: () => void;
    /** Quien tiene Caja registra la salida sin venta allá: aquí no se repite. */
    hasCaja?: boolean;
}

export const GestionInventario = ({ token, onSessionExpired, hasCaja = false }: IGestionInventarioProps) => {
    const [supplies, setSupplies] = useState<ISupplyStatus[]>([]);
    const [products, setProducts] = useState<IBatchProductStatus[]>([]);
    const [movements, setMovements] = useState<IWasteMovement[]>([]);
    const [expiredLots, setExpiredLots] = useState<IExpiredLot[]>([]);
    const [view, setView] = useState<View>("productos");
    const [availabilityView, setAvailabilityView] = useState<AvailabilityView>("productos");
    // Se muestra en la pestaña Opciones; se conoce recien al abrirla
    const [soldOutOptions, setSoldOutOptions] = useState<number | null>(null);
    const [category, setCategory] = useState<SupplyCategory>("alimento");
    const [isShoppingListOpen, setIsShoppingListOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [pending, setPending] = useState<PendingAction | null>(null);
    // Por qué no se pudo anular cada registro, junto a su fila
    const [voidErrors, setVoidErrors] = useState<Record<number, string>>({});
    const [error, setError] = useState("");
    const [isLoading, setIsLoading] = useState(true);
    const [page, setPage] = useState(1);
    const [minePage, setMinePage] = useState(1);

    const revision = useInventoryRevision();
    const loadAll = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const [suppliesData, productsData, movementsData, expiredData] = await Promise.all([
                    fetchGestionSupplies(token, signal),
                    fetchGestionProducts(token, signal),
                    fetchGestionMovements(token, signal),
                    // El aviso es un extra: si falla, el inventario sigue funcionando sin él
                    fetchExpiredLots(token, signal).catch(() => ({ lots: [] as IExpiredLot[] })),
                ]);

                if (signal?.aborted) return;
                // Las galletas y postres por lotes se manejan en Productos, no como insumos
                setSupplies(suppliesData.supplies.filter((supply) => supply.inventoryType !== "PREPARED_PRODUCT" && supply.preparationMode !== "MADE_TO_ORDER"));
                setProducts(productsData.products);
                setMovements(getOwnMovements(movementsData.movements));
                setExpiredLots(expiredData.lots);
                setError("");
            } catch (requestError) {
                if (signal?.aborted) return;
                if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
                setError(
                    requestError instanceof HttpError ? requestError.message : "No pudimos cargar el inventario."
                );
            } finally {
                setIsLoading(false);
            }
        },
        [token, onSessionExpired]
    );

    useEffect(() => {
        const controller = new AbortController();
        void loadAll(controller.signal);
        return () => controller.abort();
    }, [loadAll, revision]);

    // Comprados y elaborados son vistas aparte: lo que se prepara en el local no se compra
    const boughtSupplies = useMemo(() => supplies.filter((supply) => !isIntermediate(supply)), [supplies]);
    const elaborados = useMemo(() => supplies.filter(isIntermediate), [supplies]);

    // Se cuenta por categoría para que se vea dónde hay trabajo sin entrar a cada una
    const counts = useMemo(() => {
        const byCategory: Record<SupplyCategory, number> = { alimento: 0, limpieza: 0, mantenimiento: 0 };
        boughtSupplies.forEach((supply) => {
            byCategory[supply.category] += 1;
        });
        return byCategory;
    }, [boughtSupplies]);

    const shoppingCount = useMemo(() => getShoppingList(supplies).count, [supplies]);

    const visibleSupplies = useMemo(
        () =>
            (view === "elaborados" ? elaborados : boughtSupplies.filter((supply) => supply.category === category)).filter((supply) =>
                matchesSearch(supply.name, search)
            ),
        [view, elaborados, boughtSupplies, category, search]
    );

    // Los comprados van por tipo (Lácteos, Secos…) para contarlos en orden; la lista de tipos es del admin, aquí van por nombre
    const supplyGroups = useMemo(() => (view === "comprados" ? groupSuppliesByType(visibleSupplies, []) : []), [view, visibleSupplies]);

    const visibleProducts = useMemo(() => products.filter((product) => matchesSearch(product.name, search)), [products, search]);

    const listLength = view === "productos" ? visibleProducts.length : visibleSupplies.length;

    // Tras recargar la lista puede achicarse: la página actual no puede quedar fuera
    const pageCount = getPageCount(listLength);
    const currentPage = Math.min(page, pageCount);
    const minePageCount = getPageCount(movements.length);
    const currentMinePage = Math.min(minePage, minePageCount);

    const openCategory = (next: SupplyCategory) => {
        setCategory(next);
        setPage(1);
    };

    const openView = (next: View) => {
        if (next !== view && !confirmUnsavedChanges()) return;
        setView(next);
        setSearch("");
        setPage(1);
    };

    const closePending = useCallback(() => setPending(null), []);

    const askVoid = (movement: IWasteMovement) => {
        setVoidErrors((current) => ({ ...current, [movement.id]: "" }));
        setPending({ kind: "void", movement });
    };

    const voidMovement = async (movement: IWasteMovement) => {
        try {
            await voidGestionMovement(token, movement.id);
        } catch (requestError) {
            if (!(requestError instanceof HttpError) || requestError.status < 400 || requestError.status >= 500) throw requestError;
            if (requestError.status === 401) return onSessionExpired();
            // El API explica por qué no se puede (lote usado, conteo posterior…): su texto va junto a la fila
            const { message } = requestError;
            setVoidErrors((current) => ({ ...current, [movement.id]: message }));
            setPending(null);
            return;
        }
        setPending(null);
        showSavedNotice("Registro anulado.");
        await loadAll();
    };

    // Un lote vencido no se bota solo: aquí se ve y se confirma
    const expiredAlert =
        expiredLots.length > 0 ? (
            <section className="ges-expired" role="alert">
                <h2>
                    <QuickIcon>
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v6M12 16.5v.5" />
                    </QuickIcon>
                    {getExpiredLotsTitle(expiredLots.length)}
                </h2>
                <ul>
                    {groupExpiredLots(expiredLots).map((group) => (
                        <li key={group.variantId}>
                            <span>
                                <b>{formatQuantity(group.quantity)}</b> {group.name}
                            </span>
                            <small>{getExpiredAgoLabel(group.expirationDate)}</small>
                        </li>
                    ))}
                </ul>
                <button type="button" className="ges-btn ges-btn--danger" onClick={() => setPending({ kind: "expired" })}>
                    Revisar vencidos
                </button>
            </section>
        ) : null;

    // Lo que pasó va primero: no hay que saber en qué lista vive cada cosa
    const quickActions = (
        <section className="ges-happened" aria-labelledby="ges-happened-title">
            <h2 id="ges-happened-title">¿Qué pasó?</h2>
            <div className="ges-happened__grid">
                <button type="button" className="ges-happened__btn is-main" onClick={() => setPending({ kind: "arrival" })}>
                    <QuickIcon>
                        <path d="M3 7l9-4 9 4v10l-9 4-9-4z" />
                        <path d="M3 7l9 4 9-4M12 11v10" />
                    </QuickIcon>
                    <span>
                        <b>Llegó un lote</b>
                        <small>Galletas, postres o lo que llega listo</small>
                    </span>
                </button>
                <button type="button" className="ges-happened__btn" onClick={() => setPending({ kind: "pick", action: "purchase" })}>
                    <QuickIcon>
                        <path d="M6 6h15l-1.5 9h-12z" />
                        <path d="M6 6L5 3H2" />
                        <circle cx="9" cy="20" r="1.4" />
                        <circle cx="18" cy="20" r="1.4" />
                    </QuickIcon>
                    <span>
                        <b>Compré insumos</b>
                        <small>Leche, café, vasos…</small>
                    </span>
                </button>
                <button type="button" className="ges-happened__btn is-prep" onClick={() => setPending({ kind: "produce" })}>
                    <QuickIcon>
                        <path d="M4 11h16a8 8 0 0 1-16 0z" />
                        <path d="M9 7c0-1.5 1-1.5 1-3M14 7c0-1.5 1-1.5 1-3" />
                    </QuickIcon>
                    <span>
                        <b>Preparé</b>
                        <small>Una vez por lote guardado</small>
                    </span>
                </button>
                <button type="button" className="ges-happened__btn" onClick={() => setPending({ kind: "counts" })}>
                    <QuickIcon>
                        <path d="M9 11l3 3 8-8" />
                        <path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" />
                    </QuickIcon>
                    <span>
                        <b>Conté</b>
                        <small>Total físico · calculamos la diferencia</small>
                    </span>
                </button>
                <button type="button" className="ges-happened__btn" onClick={() => setPending({ kind: "product-waste" })}>
                    <QuickIcon>
                        <path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15" />
                    </QuickIcon>
                    <span>
                        <b>Se dañó</b>
                        <small>Productos o insumos</small>
                    </span>
                </button>
                {hasCaja ? null : (
                <button type="button" className="ges-happened__btn is-exit" onClick={() => setPending({ kind: "exit" })}>
                    <QuickIcon>
                        <path d="M20 12v9H4v-9" />
                        <path d="M2 7h20v5H2zM12 21V7" />
                        <path d="M12 7H8a2.5 2.5 0 0 1 0-5c3 0 4 5 4 5zM12 7h4a2.5 2.5 0 0 0 0-5c-3 0-4 5-4 5z" />
                    </QuickIcon>
                    <span>
                        <b>Sacar producto (sin cobrar)</b>
                        <small>Pruebas, Marketing, PedidosYa</small>
                    </span>
                </button>
                )}
            </div>
        </section>
    );

    // Cinco vistas no caben como pestañas en el teléfono: ahí se eligen en una hoja
    const viewSwitch = (
        <>
            <SheetSelect<View>
                label="Ver:"
                className="ges-select"
                value={view}
                options={VIEWS.map((option) => ({
                    id: option,
                    label: VIEW_LABEL[option],
                    count: option === "productos" ? products.length : option === "comprados" ? boughtSupplies.length : option === "elaborados" ? elaborados.length : undefined,
                }))}
                onChange={openView}
            />
            <div className="ges-seg ges-seg--five fsheet-wide" role="tablist" onKeyDown={handleTabKeys} aria-label="Qué vas a ver">
                {VIEWS.map((option) => (
                    <button
                        key={option}
                        type="button"
                        role="tab"
                        aria-selected={view === option}
                        onClick={() => openView(option)}
                    >
                        {VIEW_LABEL[option]}
                    </button>
                ))}
            </div>
        </>
    );

    const shoppingButton = (
        <button type="button" className="ges-btn ges-btn--solid ges-shop" onClick={() => setIsShoppingListOpen(true)}>
            Lista de compras · {shoppingCount}
        </button>
    );

    const renderProduct = (product: IBatchProductStatus) => {
        const expiredUnits = getExpiredUnits(product);

        const isBatch = product.productionMode === "BATCH";
        const isMadeToOrder = product.productionMode === "MADE_TO_ORDER";

        return (
            <article className="ges-row" key={product.variantId}>
                <div className="ges-row__top">
                    <div>
                        <div className="ges-row__name">{product.name}</div>
                        <div className="ges-row__meta">
                            {isBatch
                                ? "Por lotes · " + (product.nextExpiration ? expirationLabel(product.nextExpiration) : "sin vencimiento") + (product.shelfLifeDays ? " · dura " + product.shelfLifeDays + " días" : "")
                                : isMadeToOrder
                                  ? "Al vender se descuentan los ingredientes"
                                  : "Llegaron hoy: " + formatQuantity(product.producedToday)}
                        </div>
                        {isBatch && expiredUnits > 0 ? (
                            <span className="ges-pill is-crit">
                                {formatQuantity(expiredUnits)} {expiredUnits === 1 ? "vencida" : "vencidas"} sin botar
                            </span>
                        ) : null}
                    </div>
                    {isMadeToOrder ? (
                        <span className="ges-made__note">Se prepara al pedir</span>
                    ) : (
                        <span className="adm-made">
                            <span>
                                Queda <b>{formatQuantity(product.stock)}</b>
                                {product.producedToday > 0 ? <> de {formatQuantity(product.producedToday)} hechos hoy</> : null}
                            </span>
                            <span className="adm-meter" role="presentation">
                                <i style={{ width: `${product.producedToday > 0 ? Math.max(0, Math.min(100, (product.stock / product.producedToday) * 100)) : 0}%` }} />
                            </span>
                        </span>
                    )}
                </div>
                {!isMadeToOrder ? (
                    <div className="ges-acts ges-acts--two">
                        <button
                            type="button"
                            className="ges-btn ges-btn--solid"
                            onClick={() => setPending({ kind: isBatch ? "arrival" : "production", product })}
                        >
                            {isBatch ? "+ Lote" : "Llegó un lote"}
                        </button>
                        <button type="button" className="ges-btn" onClick={() => setPending({ kind: "exit", variantId: product.variantId })}>
                            Sacar sin cobrar
                        </button>
                    </div>
                ) : null}
            </article>
        );
    };

    const renderSupply = (supply: ISupplyStatus) => {
        const isStale = supply.countAge !== null && supply.countAge > STALE_COUNT_DAYS;
        const isElaborado = isIntermediate(supply);

        return (
            <article className="ges-row" key={supply.id}>
                <div className="ges-row__top">
                    <div>
                        <div className="ges-row__name">{supply.name}</div>
                        <div className={`ges-row__meta${isStale ? " is-stale" : ""}`}>
                            {supply.countAge === null
                                ? "Nunca se ha contado"
                                : `Contado ${formatCountAge(supply.countAge)}${isStale ? " · toca contar" : ""}`}
                        </div>
                        <div className="ges-row__facts">
                            <b>{formatQuantity(supply.stock)} {supply.unit}</b>
                            {getPresentation(supply) ? <> · {formatInPresentation(supply.stock, getPresentation(supply)!, supply.unit)}</> : null}
                            {" · "}
                            {isElaborado ? "Se prepara en el local" : supply.supplier?.trim() || "Sin proveedor"}
                        </div>
                    </div>
                    <CoverageRing supply={supply} />
                </div>
                <div className="ges-acts">
                    {isElaborado ? (
                        <button type="button" className="ges-btn ges-btn--prep" onClick={() => setPending({ kind: "produce", supply })}>
                            Preparar
                        </button>
                    ) : (
                        <button type="button" className="ges-btn" onClick={() => setPending({ kind: "purchase", supply })}>
                            Compra
                        </button>
                    )}
                    <button type="button" className="ges-btn" onClick={() => setPending({ kind: "count", supply })}>
                        Conteo
                    </button>
                    <button type="button" className="ges-btn" onClick={() => setPending({ kind: "waste", supply })}>
                        Se dañó
                    </button>
                </div>
            </article>
        );
    };

    let content: ReactNode;

    if (view === "recetas") {
        content = <GestionRecetas token={token} onSessionExpired={onSessionExpired} onSuppliesChanged={() => void loadAll()} />;
    } else if (view === "disponibilidad") {
        content = (
            <>
                <div className="ges-tabs ges-avail-kind" role="tablist" onKeyDown={handleTabKeys} aria-label="Qué vas a prender o apagar">
                    <button
                        type="button"
                        role="tab"
                        className="ges-tab"
                        aria-selected={availabilityView === "productos"}
                        onClick={() => setAvailabilityView("productos")}
                    >
                        Productos
                    </button>
                    <button
                        type="button"
                        role="tab"
                        className="ges-tab"
                        aria-selected={availabilityView === "opciones"}
                        onClick={() => setAvailabilityView("opciones")}
                    >
                        Opciones
                        {soldOutOptions ? <small className="ges-avail-kind__count">{soldOutOptions} agotada{soldOutOptions === 1 ? "" : "s"}</small> : null}
                    </button>
                </div>
                {availabilityView === "opciones" ? (
                    <GestionOpciones token={token} onSessionExpired={onSessionExpired} onSoldOutCountChange={setSoldOutOptions} />
                ) : (
                    <GestionDisponibilidad token={token} onSessionExpired={onSessionExpired} />
                )}
            </>
        );
    } else {
        const isProducts = view === "productos";

        content = (
            <>
                {view === "comprados" ? (
                    <>
                        <SheetSelect<SupplyCategory>
                            label="Qué insumos"
                            className="ges-select"
                            value={category}
                            options={CATEGORIES.map((option) => ({ id: option, label: SUPPLY_CATEGORY_LABEL[option], count: counts[option] }))}
                            onChange={openCategory}
                        />

                        <div className="ges-tabs ges-tabs--inv fsheet-wide" role="tablist" onKeyDown={handleTabKeys} aria-label="Qué insumos">
                            {CATEGORIES.map((option) => (
                                <button
                                    key={option}
                                    type="button"
                                    role="tab"
                                    className="ges-tab"
                                    aria-selected={category === option}
                                    onClick={() => openCategory(option)}
                                >
                                    {SUPPLY_CATEGORY_LABEL[option]}
                                    <small>{counts[option]}</small>
                                </button>
                            ))}
                        </div>
                    </>
                ) : null}

                <main className="ges-main ges-main--inv">
                    <input
                        className="ges-search ges-list-search"
                        type="search"
                        placeholder={isProducts ? "Buscar producto" : "Buscar insumo"}
                        aria-label={isProducts ? "Buscar producto" : "Buscar insumo"}
                        value={search}
                        onChange={(event) => {
                            setSearch(event.target.value);
                            setPage(1);
                        }}
                    />

                    {error ? <p className="ges-error" role="alert">{error}</p> : null}

                    {isProducts ? <p className="ropt-hint">Aquí ves productos con registro de inventario. En Recetas está todo el menú. Las ventas descuentan lo usado al procesar el recibo.</p> : null}
                    {isLoading ? (
                        <OpsSkeleton label="Cargando…" />
                    ) : listLength === 0 ? (
                        <OpsEmpty
                            title={search.trim()
                                ? "Nada coincide con la búsqueda."
                                : isProducts
                                  ? "Ningún producto lleva stock todavía. Toca «Llegó un lote» para registrar el primero."
                                  : view === "elaborados"
                                    ? "Todavía no hay preparaciones. Créalas en Recetas → Preparaciones."
                                    : `Todavía no hay insumos de ${SUPPLY_CATEGORY_LABEL[category].toLowerCase()}. El administrador los da de alta desde el tablero.`}
                        />
                    ) : isProducts ? (
                        getPageSlice(visibleProducts, currentPage).map(renderProduct)
                    ) : view === "comprados" ? (
                        getGroupedPage(supplyGroups, currentPage, PAGE_SIZE).map((group) => (
                            <section className="ges-group" key={group.key} aria-label={group.label}>
                                <h3 className="ges-group__title">
                                    {group.label}
                                    <small>· {group.total}</small>
                                </h3>
                                {group.supplies.map(renderSupply)}
                            </section>
                        ))
                    ) : (
                        getPageSlice(visibleSupplies, currentPage).map(renderSupply)
                    )}

                    {!isLoading && listLength > 0 ? <GestionPager page={currentPage} pageCount={pageCount} onChange={setPage} /> : null}
                </main>
            </>
        );
    }

    // Productos con unidades utilizables: lo único que se puede dar de baja como merma
    const wasteProducts = products.filter((product) => product.productionMode === "BATCH" && product.stock > 0);

    return (
        <>
            {expiredAlert}
            {quickActions}
            {shoppingButton}
            {viewSwitch}
            {content}

            <section className="ges-mine">
                <h2>Tus registros de hoy</h2>
                <p className="ropt-hint">Para comprobar una venta automática, busca su recibo en Admin → Inventario → Historial.</p>
                {movements.length === 0 ? (
                    <OpsEmpty title="Nada todavía. Lo que cargues aparece aquí." />
                ) : (
                    <ul>
                        {getPageSlice(movements, currentMinePage).map((movement) => {
                            const recount = getRecountSupply(movement, supplies);
                            const label = getMovementLabel(movement);
                            return (
                            <li key={movement.id}>
                                <span className="ges-mine__what">
                                    <span className={movement.voidedAt ? "is-void" : undefined}>
                                        <b>{label}</b> · {movement.name}{" "}
                                        {movement.reference && movement.referenceType !== "INVENTORY_EXIT" ? <small> · {movement.reference}</small> : null}
                                        {movement.note && movement.referenceType !== "PRODUCT_EXPIRY_EXTENDED" ? <small> · {movement.note}</small> : null}{" "}
                                        <em>{getMovementAmount(movement)}</em>
                                    </span>{" "}
                                    {movement.wasteReason ? <span className="ges-tag is-crit">{WASTE_REASON_LABEL[movement.wasteReason]}</span> : null}
                                </span>
                                <span className="ges-mine__end">
                                    <time dateTime={movement.createdAt}>{formatClock(movement.createdAt)}</time>
                                    {movement.voidedAt ? (
                                        <span className="ges-tag">Anulado</span>
                                    ) : recount ? (
                                        <button type="button" className="ges-btn ges-btn--sm" aria-label={`Contar otra vez ${movement.name}`} onClick={() => setPending({ kind: "count", supply: recount })}>
                                            Contar otra vez
                                        </button>
                                    ) : movement.canVoid ? (
                                        <button type="button" className="ges-btn ges-btn--sm" aria-label={`Anular ${label} de ${movement.name}`} onClick={() => askVoid(movement)}>
                                            Anular
                                        </button>
                                    ) : null}
                                </span>
                                {voidErrors[movement.id] ? <p className="ges-error" role="alert">{voidErrors[movement.id]}</p> : null}
                            </li>
                            );
                        })}
                    </ul>
                )}
                <GestionPager page={currentMinePage} pageCount={minePageCount} onChange={setMinePage} />
            </section>

            {isShoppingListOpen ? (
                <ShoppingListSheet
                    supplies={supplies}
                    onClose={() => setIsShoppingListOpen(false)}
                    onRegisterPurchase={(supply) => setPending({ kind: "purchase", supply })}
                />
            ) : null}

            {pending?.kind === "void" ? (
                <VoidMovementDialog
                    title={`${getMovementLabel(pending.movement)} · ${pending.movement.name}`}
                    explanation={getVoidExplanation(pending.movement, movements)}
                    onVoid={() => voidMovement(pending.movement)}
                    onClose={closePending}
                />
            ) : null}

            {pending?.kind === "counts" ? <CountSheet token={token} supplies={supplies} onSaved={loadAll} onClose={closePending} /> : null}

            {pending?.kind === "pick" ? (
                <SupplyPicker
                    // Los elaborados no se compran: se preparan desde "Preparé"
                    supplies={pending.action === "purchase" ? supplies.filter((supply) => !isIntermediate(supply)) : supplies}
                    action={pending.action}
                    onPick={(supply) => setPending({ kind: pending.action, supply })}
                    onClose={closePending}
                />
            ) : null}

            {pending?.kind === "product-waste" ? (
                <ProductWasteDialog
                    token={token}
                    products={wasteProducts}
                    onSaved={loadAll}
                    onSessionExpired={onSessionExpired}
                    onChooseSupply={() => setPending({ kind: "pick", action: "waste" })}
                    onClose={closePending}
                />
            ) : null}

            {pending?.kind === "expired" ? (
                <ExpiredLotsDialog
                    token={token}
                    lots={expiredLots}
                    onDiscarded={loadAll}
                    onSessionExpired={onSessionExpired}
                    onClose={closePending}
                />
            ) : null}

            {pending?.kind === "exit" ? (
                <InventoryExitDialog
                    token={token}
                    initialVariantId={pending.variantId}
                    onSessionExpired={onSessionExpired}
                    onClose={() => {
                        setPending(null);
                        void loadAll();
                    }}
                />
            ) : null}

            {pending?.kind === "produce" ? (
                <ProduceSupplyDialog
                    token={token}
                    elaborados={elaborados}
                    supply={pending.supply}
                    onSaved={loadAll}
                    onClose={closePending}
                />
            ) : null}

            {pending?.kind==="purchase"?<PurchaseDialog token={token} scope="gestion" supply={pending.supply} onSaved={loadAll} onClose={()=>setPending(null)} onAnother={() => setPending({ kind: "pick", action: "purchase" })}/>:null}

            {pending?.kind === "count" ? (
                <AmountDialog
                    title={`Conteo de ${pending.supply.name}`}
                    hint={getPresentation(pending.supply)
                        ? `Cuenta los enteros y lo que queda abierto. El sistema dice ${formatInPresentation(pending.supply.stock, getPresentation(pending.supply)!, pending.supply.unit)}.`
                        : `Cuánto hay ahora mismo, en ${pending.supply.unit}. El sistema dice ${formatQuantity(pending.supply.stock)}.`}
                    unit={pending.supply.unit}
                    initial={getPresentation(pending.supply) ? String(pending.supply.stock) : formatQuantity(pending.supply.stock)}
                    presentation={getPresentation(pending.supply)}
                    confirmLabel="Guardar conteo"
                    buttonClass="ges-btn"
                    emptyMessage="Escribe cuánto hay. Si no queda nada, pon 0."
                    zeroWarning={pending.supply.stock > 0
                        ? `De ${getPresentation(pending.supply)
                            ? formatInPresentation(pending.supply.stock, getPresentation(pending.supply)!, pending.supply.unit)
                            : `${formatQuantity(pending.supply.stock)} ${pending.supply.unit}`} pasa a 0.`
                        : undefined}
                    isRetrySafe
                    onConfirm={async (amount) => {
                        await registerGestionCount(token, pending.supply.id, amount);
                        showSavedNotice(`Guardado: ${pending.supply.name} ${formatQuantity(amount)} ${pending.supply.unit}`);
                        await loadAll();
                    }}
                    onClose={() => setPending(null)}
                />
            ) : null}

            {pending?.kind === "waste" ? (
                <AmountDialog
                    title={`Se dañó: ${pending.supply.name}`}
                    hint={`Cuánto se perdió o se dañó. Se resta de los ${formatQuantity(pending.supply.stock)} ${pending.supply.unit} que hay.`}
                    unit={pending.supply.unit}
                    presentation={getPresentation(pending.supply)}
                    confirmLabel="Guardar"
                    buttonClass="ges-btn"
                    emptyMessage="Escribe cuánto se perdió."
                    isRetrySafe
                    onConfirm={async (amount, requestId) => {
                        await registerGestionWaste(token, pending.supply.id, amount, requestId);
                        showSavedNotice(`Guardado: Se dañó ${pending.supply.name} −${formatQuantity(amount)} ${pending.supply.unit}`);
                        await loadAll();
                    }}
                    onClose={() => setPending(null)}
                />
            ) : null}

            {pending?.kind === "arrival" ? (
                <ProductLotDialog
                    token={token}
                    scope="gestion"
                    product={pending.product}
                    onSaved={loadAll}
                    onClose={() => setPending(null)}
                />
            ) : null}

            {pending?.kind === "production" ? (
                <AmountDialog
                    title={`Llegó un lote de ${pending.product.name}`}
                    hint="Cuántas unidades se hicieron. Si es la primera carga del día, reemplaza el saldo anterior."
                    unit="u"
                    confirmLabel="Guardar lote"
                    buttonClass="ges-btn"
                    onConfirm={async (amount) => {
                        await registerGestionProduction(token, pending.product.variantId, amount);
                        await loadAll();
                    }}
                    onClose={() => setPending(null)}
                />
            ) : null}
        </>
    );
};
