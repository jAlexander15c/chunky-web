import { FormError } from "./admin/form-error";
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useFadeOnChange } from "@/hooks/useFadeOnChange";
import { useSearchParams } from "react-router";

import { FullSheet, SheetSelect } from "@/components";
import { SearchPicker } from "@/components/search-picker";
import { ShowMoreButton } from "@/components/show-more";
import {
    ANALYTICS_CHANNEL_OPTIONS,
    ANALYTICS_VS_OPTIONS,
    HttpError,
    NO_COMPARISON_TEXT,
    PAYMENT_LABELS,
    buildHeatmap,
    buildProductsCsv,
    completeModifierGroups,
    fetchSalesAnalytics,
    formatCompareRange,
    formatDataSince,
    formatPercent,
    formatRange,
    formatUsd,
    formatUsdChange,
    formatVariation,
    getPanamaToday,
    getPercentChange,
    getShares,
    getVariationTone,
    getVsLabel,
    getYearCompareActivation,
    getYearOverYearView,
    getSelectionFromFilters,
    getSelectionRange,
    parseAnalyticsFilters,
    useCategories,
    writeAnalyticsFilters,
} from "@/helpers";
import type { IAnalyticsFilters, VariationTone } from "@/helpers";
import type {
    AnalyticsChannel,
    AnalyticsVs,
    IAnalyticsMargin,
    IAnalyticsModifier,
    IAnalyticsProduct,
    IAnalyticsResponse,
    IAnalyticsTotals,
} from "@/interfaces";

import { getMarginRows } from "@/helpers/admin-audit";
import { PeriodPicker } from "./admin-period";
import { SectionTabs } from "./admin/section-tabs";
import { useSectionTab } from "./admin/use-section-tab";
import type { ISectionTab } from "./admin/use-section-tab";

import "./admin-analytics.css";

type AnalyticsView = "ventas" | "productos" | "horas" | "margen";
const ANALYTICS_TABS: ISectionTab<AnalyticsView>[] = [{ id: "ventas", label: "Ventas" }, { id: "productos", label: "Productos" }, { id: "horas", label: "Horas" }, { id: "margen", label: "Margen" }];

// Recharts pesa: se descarga al abrir la Analítica y no con el resto del tablero
const SeriesChart = lazy(() => import("./admin/analytics-charts").then((module) => ({ default: module.SeriesChart })));
const YearChart = lazy(() => import("./admin/analytics-charts").then((module) => ({ default: module.YearChart })));
const Heatmap = lazy(() => import("./admin/analytics-charts").then((module) => ({ default: module.Heatmap })));

/** Cuántos productos se ven antes de "Ver los N productos". */
const PRODUCTS_PREVIEW = 8;

/* ============ Piezas chicas ============ */

const ChartFallback = () => <div className="adm-skeleton adm-skeleton--chart" aria-label="Cargando la gráfica" />;

const ARROWS: Record<VariationTone, ReactNode> = {
    up: <path d="M12 19V5M5 12l7-7 7 7" />,
    down: <path d="M12 5v14M5 12l7 7 7-7" />,
    flat: <path d="M5 12h14" />,
    none: null,
};

interface IChangeBadgeProps {
    /** Variación en %, o null si no hay con qué comparar. */
    change: number | null;
    /** Si no hay variación: qué decir (por defecto, que no hay datos del período anterior). */
    emptyText?: string;
    /** Para cifras que se miden en balboas y no en %. */
    text?: string;
}

/** La variación con su flecha y su color. Nunca pinta un 0 donde no hay datos. */
const ChangeBadge = ({ change, emptyText = NO_COMPARISON_TEXT, text }: IChangeBadgeProps) => {
    const tone = getVariationTone(change);
    if (tone === "none") return <span className="an-change is-none">{emptyText}</span>;

    return (
        <span className={`an-change is-${tone}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {ARROWS[tone]}
            </svg>
            {text ?? formatVariation(change)}
        </span>
    );
};

interface ICardProps {
    title: string;
    note?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
    className?: string;
}

const AnalyticsCard = ({ title, note, action, children, className = "" }: ICardProps) => (
    <section className={`adm-card an-card ${className}`.trim()}>
        <div className="an-card__head">
            <div>
                <h3 className="script">{title}</h3>
                {note ? <p className="an-card__note">{note}</p> : null}
            </div>
            {action}
        </div>
        {children}
    </section>
);

const EmptyNote = ({ children }: { children: ReactNode }) => <p className="adm-empty an-empty">{children}</p>;

/* ============ Ventas (cifras) ============ */

interface ITileProps {
    label: string;
    value: string;
    change: number | null;
    /** Cómo se escribe el cambio si no es un % (reembolsos van en balboas). */
    changeText?: string;
    previous: string | null;
}

const Tile = ({ label, value, change, changeText, previous }: ITileProps) => (
    <div className="stamp-lift">
        <div className="stamp adm-tile">
            <span className="adm-tile__label">{label}</span>
            <span className="adm-tile__value ops-num">{value}</span>
            <ChangeBadge change={change} text={changeText} emptyText={previous === null ? NO_COMPARISON_TEXT : "antes sin ventas"} />
            <span className="adm-tile__detail">{previous === null ? " " : `vs ${previous}`}</span>
        </div>
    </div>
);

const SummaryTiles = ({ totals, previous }: { totals: IAnalyticsTotals; previous: IAnalyticsTotals | null }) => {
    const refundsNow = Math.abs(totals.refunds);
    const refundsBefore = previous ? Math.abs(previous.refunds) : null;
    const discountsNow = Math.abs(totals.discounts);
    const discountsBefore = previous ? Math.abs(previous.discounts) : null;

    return (
        <div className="adm-tiles an-tiles">
            <Tile label="Ventas netas" value={formatUsd(totals.net)} change={getPercentChange(totals.net, previous?.net)} previous={previous ? formatUsd(previous.net) : null} />
            <Tile label="Tickets" value={String(totals.tickets)} change={getPercentChange(totals.tickets, previous?.tickets)} previous={previous ? String(previous.tickets) : null} />
            <Tile
                label="Ticket promedio"
                value={formatUsd(totals.averageTicket)}
                change={getPercentChange(totals.averageTicket, previous?.averageTicket)}
                previous={previous ? formatUsd(previous.averageTicket) : null}
            />
            <Tile label="Unidades" value={String(totals.units)} change={getPercentChange(totals.units, previous?.units)} previous={previous ? String(previous.units) : null} />
            <Tile
                label="Reembolsos"
                value={formatUsd(refundsNow)}
                change={refundsBefore === null ? null : refundsNow - refundsBefore}
                changeText={refundsBefore === null ? undefined : formatUsdChange(refundsNow - refundsBefore)}
                previous={refundsBefore === null ? null : formatUsd(refundsBefore)}
            />
            <Tile
                label="Descuentos"
                value={formatUsd(discountsNow)}
                change={discountsBefore === null ? null : discountsNow - discountsBefore}
                changeText={discountsBefore === null ? undefined : formatUsdChange(discountsNow - discountsBefore)}
                previous={discountsBefore === null ? null : formatUsd(discountsBefore)}
            />
        </div>
    );
};

/* ============ Ventas por artículo ============ */

const ProductName = ({ product }: { product: Pick<IAnalyticsProduct, "name" | "deleted"> }) => (
    <span className="an-name">
        {product.name}
        {product.deleted ? <small className="an-gone">ya no está en el menú</small> : null}
    </span>
);

/** Lo que dice la columna de cambio: "nuevo" si antes no vendía, y "sin comparación" si no hay con qué comparar. */
const ProductChange = ({ product, isCompareAvailable }: { product: IAnalyticsProduct; isCompareAvailable: boolean }) => {
    if (!isCompareAvailable) return <span className="an-change is-none">sin comparación</span>;
    if (product.change === null) return <span className="an-change is-new">{product.compareNet === 0 ? "nuevo" : "sin datos"}</span>;
    return <ChangeBadge change={product.change} />;
};

interface IProductsTableProps {
    products: IAnalyticsProduct[];
    isCompareAvailable: boolean;
    vsText: string;
}

const ProductsTable = ({ products, isCompareAvailable, vsText }: IProductsTableProps) => {
    const [isAllShown, setIsAllShown] = useState(false);
    const visible = isAllShown ? products : products.slice(0, PRODUCTS_PREVIEW);
    const highest = products[0]?.share || 1;

    if (products.length === 0) return <EmptyNote>No hay ventas de productos en estas fechas.</EmptyNote>;

    return (
        <>
            <div className="an-tablewrap">
                <table className="adm-table ops-stack an-table">
                    <thead>
                        <tr>
                            <th scope="col" className="num">#</th>
                            <th scope="col">Producto</th>
                            <th scope="col" className="num">Unidades</th>
                            <th scope="col" className="num">Neto</th>
                            <th scope="col">% del total</th>
                            <th scope="col" className="num">vs {vsText}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {visible.map((product, index) => (
                            <tr key={product.key}>
                                <td className="num an-rank">
                                    <span className="an-rank__n">{index + 1}</span>
                                    <span className="an-rank__name"><ProductName product={product} /></span>
                                </td>
                                <td className="an-product-cell">
                                    <ProductName product={product} />
                                </td>
                                <td className="num" data-label="Unidades">{product.units}</td>
                                <td className="num an-strong" data-label="Neto">{formatUsd(product.net)}</td>
                                <td data-label="% del total">
                                    <span className="an-share">
                                        <span className="an-share__bar" aria-hidden="true">
                                            <i style={{ width: `${Math.max(2, (product.share / highest) * 100)}%` }} />
                                        </span>
                                        <span className="an-share__value">{formatPercent(product.share)}</span>
                                    </span>
                                </td>
                                <td className="num" data-label={`vs ${vsText}`}>
                                    <ProductChange product={product} isCompareAvailable={isCompareAvailable} />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {products.length > PRODUCTS_PREVIEW ? (
                <button type="button" className="adm-btn an-more" onClick={() => setIsAllShown((current) => !current)}>
                    {isAllShown ? "Ver menos" : `Ver los ${products.length} productos`}
                </button>
            ) : null}
        </>
    );
};

/* ============ Concentración y cambios ============ */

interface IMoversProps {
    title: string;
    tone: "up" | "down";
    movers: IAnalyticsResponse["risers"];
    isCompareAvailable: boolean;
}

const Movers = ({ title, tone, movers, isCompareAvailable }: IMoversProps) => (
    <div className="an-movers">
        <h4>{title}</h4>
        {movers.length === 0 ? (
            <p className="an-muted">{isCompareAvailable ? "Nada que destacar en este período." : NO_COMPARISON_TEXT}</p>
        ) : (
            <ul>
                {movers.map((mover) => (
                    <li key={mover.key}>
                        <span className="an-movers__name">{mover.name}</span>
                        <span className={`an-change is-${tone}`}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                {ARROWS[tone]}
                            </svg>
                            {formatUsdChange(mover.delta)}
                        </span>
                    </li>
                ))}
            </ul>
        )}
    </div>
);

/* ============ Por categoría ============ */

const CategoriesList = ({ categories }: { categories: IAnalyticsResponse["categories"] }) => {
    if (categories.length === 0) return <EmptyNote>No hay ventas por categoría en estas fechas.</EmptyNote>;
    const highest = Math.max(...categories.map((category) => category.share), 1);

    return (
        <ul className="an-bars">
            {categories.map((category) => {
                const shift = category.compareShare === null ? null : Math.round((category.share - category.compareShare) * 10) / 10;
                return (
                    <li key={category.name}>
                        <div className="an-bars__top">
                            <span className="an-bars__name">{category.name}</span>
                            <span className="an-bars__value ops-num">{formatUsd(category.net)}</span>
                            {shift === null ? (
                                <span className="an-change is-none">sin comparación</span>
                            ) : (
                                <ChangeBadge change={shift} text={shift === 0 ? "sin cambio" : `${shift > 0 ? "+" : "−"}${Math.abs(shift).toLocaleString("es-PA", { maximumFractionDigits: 1 })} pts`} />
                            )}
                        </div>
                        <div className="an-bars__track" role="img" aria-label={`${category.name}: ${formatPercent(category.share)} de la venta`}>
                            <i style={{ width: `${(category.share / highest) * 100}%` }} />
                            {category.compareShare !== null ? <b style={{ left: `${(category.compareShare / highest) * 100}%` }} title={`Antes: ${formatPercent(category.compareShare)}`} /> : null}
                        </div>
                        <small className="an-muted">{formatPercent(category.share)} de la venta</small>
                    </li>
                );
            })}
        </ul>
    );
};

/* ============ Leche elegida (modificadores) ============ */

interface IModifierGroup {
    group: string;
    lines: number;
    options: IAnalyticsModifier[];
}

/** Las opciones agrupadas por su grupo de modificadores, el más elegido primero. */
const getModifierGroups = (modifiers: IAnalyticsModifier[]): IModifierGroup[] => {
    const groups = new Map<string, IModifierGroup>();
    for (const modifier of modifiers) {
        const name = modifier.group ?? "Otras opciones";
        const entry = groups.get(name) ?? { group: name, lines: 0, options: [] };
        entry.lines += modifier.lines;
        entry.options.push(modifier);
        groups.set(name, entry);
    }
    return [...groups.values()].sort((a, b) => b.lines - a.lines).map((entry) => ({ ...entry, options: [...entry.options].sort((a, b) => b.lines - a.lines) }));
};

const ModifiersBlock = ({ modifiers }: { modifiers: IAnalyticsModifier[] }) => {
    const groups = useMemo(() => getModifierGroups(completeModifierGroups(modifiers)), [modifiers]);
    const extra = modifiers.reduce((sum, modifier) => sum + (modifier.extraRevenue ?? 0), 0);
    const hasExtra = modifiers.some((modifier) => modifier.extraRevenue !== null);

    if (groups.length === 0) return <EmptyNote>Todavía no hay opciones elegidas en estas fechas.</EmptyNote>;

    return (
        <>
            <div className="an-groups">
                {groups.map((group) => (
                    <div className="an-group" key={group.group}>
                        <h4>{group.group} <small>{group.lines} {group.lines === 1 ? "elección" : "elecciones"}</small></h4>
                        <ul className="an-bars an-bars--compact">
                            {group.options.map((option) => (
                                <li key={option.option}>
                                    <div className="an-bars__top">
                                        <span className="an-bars__name">{option.option}</span>
                                        <span className="an-bars__value ops-num">{formatPercent(option.share)} · {option.lines}</span>
                                    </div>
                                    <div className="an-bars__track" aria-hidden="true"><i style={{ width: `${option.share}%` }} /></div>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
            {hasExtra ? <p className="an-muted an-foot">Ingreso extra por modificadores: <b>{formatUsd(extra)}</b></p> : null}
        </>
    );
};

/* ============ Formas de pago y canales ============ */

interface IShareRow {
    key: string;
    label: string;
    net: number;
    tickets: number;
}

const ShareStack = ({ rows, label }: { rows: IShareRow[]; label: string }) => {
    const shares = getShares(rows.map((row) => row.net));
    if (rows.length === 0 || shares.every((share) => share === 0)) return <EmptyNote>Sin cobros en estas fechas.</EmptyNote>;

    return (
        <>
            <div className="an-stack" role="img" aria-label={label}>
                {rows.map((row, index) => (
                    <i key={row.key} className={`is-s${index % 5}`} style={{ width: `${shares[index]}%` }} />
                ))}
            </div>
            <ul className="an-legend">
                {rows.map((row, index) => (
                    <li key={row.key}>
                        <span className={`an-legend__sw is-s${index % 5}`} aria-hidden="true" />
                        <span className="an-legend__name">{row.label}</span>
                        <span className="an-legend__value ops-num">{formatPercent(shares[index])} · {formatUsd(row.net)}</span>
                    </li>
                ))}
            </ul>
        </>
    );
};

/* ============ Se venden juntos ============ */

const PairsList = ({ pairs }: { pairs: IAnalyticsResponse["pairs"] }) => {
    if (pairs.length === 0) return <EmptyNote>Todavía no hay tickets con dos productos o más en estas fechas.</EmptyNote>;
    return (
        <ol className="an-pairs">
            {pairs.map((pair) => (
                <li key={`${pair.a}|${pair.b}`}>
                    <span>{pair.a} <em>+</em> {pair.b}</span>
                    <b className="ops-num">{pair.tickets}</b>
                </li>
            ))}
        </ol>
    );
};

/* ============ Margen por producto ============ */

const MarginTable = ({ margins }: { margins: IAnalyticsMargin[] }) => {
    const [search, setSearch] = useState("");
    const [limit, setLimit] = useState(8);
    const { costed, uncosted } = getMarginRows(margins, search);

    return (
        <>
            <label className="adm-form__row">Buscar producto<input className="adm-form__input" type="search" value={search} placeholder="Nombre del producto" onChange={(event) => { setSearch(event.target.value); setLimit(8); }} /></label>
            <p className="an-muted">De menor a mayor margen · {costed.length} con costo</p>
            <p className="an-muted">Toca un producto para ver precio, costo y ganancia.</p>
            <div className="an-margin-list">
                {costed.slice(0, limit).map((row) => (
                    <details className={"an-margin-row" + (row.margin !== null && row.margin < 30 ? " is-low" : "")} key={row.key}>
                        <summary><span>{row.name}</span><b className="ops-num">{row.margin === null ? "Sin margen" : formatPercent(row.margin)}</b><i aria-hidden="true"><i style={{ width: Math.max(0, Math.min(100, row.margin ?? 0)) + "%" }} /></i></summary>
                        <dl>
                            <div><dt>Precio</dt><dd>{row.units > 0 ? formatUsd(row.net / row.units) : "—"}</dd></div>
                            <div><dt>Costo de receta</dt><dd>{formatUsd(row.unitCost ?? 0)}</dd></div>
                            <div><dt>Ganancia del período</dt><dd>{formatUsd(row.net - (row.unitCost ?? 0) * row.units)}</dd></div>
                        </dl>
                    </details>
                ))}
            </div>
            <ShowMoreButton hiddenCount={Math.max(0, costed.length - limit)} onClick={() => setLimit((current) => current + 20)} />
            {costed.length === 0 ? <EmptyNote>{search ? "Ningún producto con costo coincide con la búsqueda." : "Todavía no hay recetas costeadas. Registra el costo de los insumos para ver el margen."}</EmptyNote> : null}
            <details className="an-uncosted an-muted"><summary>{uncosted.length} {uncosted.length === 1 ? "producto sin costo" : "productos sin costo"} · fuera del orden de margen</summary><p>{uncosted.map((row) => row.name).join(", ") || "Todos los productos tienen costo."}</p></details>
        </>
    );
};

/* ============ Filtros ============ */

interface IFilterSelectProps<T extends string> {
    label: string;
    value: T;
    options: { id: T; label: string }[];
    onChange: (value: T) => void;
}

/** En pantalla ancha, un select; en el teléfono, la hoja a pantalla completa (nada se desliza de lado). */
const FilterSelect = <T extends string>({ label, value, options, onChange }: IFilterSelectProps<T>) => (
    <>
        <label className="an-filter fsheet-wide">
            <span>{label}</span>
            <select className="adm-select" value={value} onChange={(event) => onChange(event.target.value as T)}>
                {options.map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                ))}
            </select>
        </label>
        <SheetSelect className="an-sheet" label={label} value={value} options={options} onChange={onChange} />
    </>
);

/* ============ Sección ============ */

interface IAdminAnalyticsProps {
    token: string;
    onSessionExpired: () => void;
    refreshKey: number;
}

/** "Noviembre 2026 · $1,048.28": el rango en la leyenda de la gráfica. */
const getLegendLabel = (from: string, to: string, net: number | null) => `${formatRange(from, to)}${net === null ? "" : ` · ${formatUsd(net)}`}`;

export const AdminAnalytics = ({ token, onSessionExpired, refreshKey }: IAdminAnalyticsProps) => {
    const [searchParams, setSearchParams] = useSearchParams();
    const [view, changeView] = useSectionTab(ANALYTICS_TABS);
    const [isFiltersOpen, setIsFiltersOpen] = useState(false);
    const today = getPanamaToday();
    const filters = useMemo(() => parseAnalyticsFilters(searchParams, today), [searchParams, today]);
    const { categories } = useCategories();
    const [data, setData] = useState<IAnalyticsResponse | null>(null);
    const [error, setError] = useState("");
    const [isLoading, setIsLoading] = useState(true);

    const load = useCallback(
        async (signal?: AbortSignal) => {
            try {
                setData(await fetchSalesAnalytics(token, filters, signal));
                setError("");
            } catch (requestError) {
                if (signal?.aborted) return;
                if (requestError instanceof HttpError && requestError.status === 401) {
                    onSessionExpired();
                    return;
                }
                setError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar la analítica de ventas.");
            } finally {
                if (!signal?.aborted) setIsLoading(false);
            }
        },
        [token, filters, onSessionExpired]
    );

    useEffect(() => {
        const controller = new AbortController();
        setIsLoading(true);
        void load(controller.signal);
        return () => controller.abort();
    }, [load, refreshKey]);

    const changeFilters = (next: Partial<IAnalyticsFilters>) =>
        setSearchParams((current) => writeAnalyticsFilters(current, { ...filters, ...next }), { replace: true });

    const categoryOptions = useMemo(
        () => [{ id: "all", label: "Todas" }, ...categories.filter((category) => !category.deleted_at).map((category) => ({ id: category.id, label: category.name }))],
        [categories]
    );

    const heatmap = useMemo(() => buildHeatmap(data?.heatmap ?? []), [data]);
    const yearView = useMemo(() => (data ? getYearOverYearView(data) : null), [data]);
    // Fundido al cambiar filtros o rango; el refresco del tablero con los mismos filtros no anima
    const bodyRef = useFadeOnChange<HTMLDivElement>(data, searchParams.toString());
    const modifiers = data?.modifiers ?? [];

    const exportCsv = () => {
        if (!data) return;
        const blob = new Blob([buildProductsCsv(data.products)], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `analitica-ventas-${data.range.from}-${data.range.to}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const isCompareAvailable = Boolean(data?.compare.available);
    const vsText = getVsLabel(filters.vs);

    return (
        <section className="adm-section-body an" aria-busy={isLoading}>
            <SectionTabs label="Vista de analítica" tabs={ANALYTICS_TABS} value={view} onChange={changeView} />
            <button className="adm-summary-row an-mobile-filters" type="button" aria-haspopup="dialog" onClick={() => setIsFiltersOpen(true)}><span><small>Período, comparación, canal y categoría</small><b>{formatRange(filters.from, filters.to)} · {getVsLabel(filters.vs)}</b></span><span>Filtrar</span></button>
            {isFiltersOpen ? <FullSheet title="Filtros de analítica" onClose={() => setIsFiltersOpen(false)} footer={(close) => <button className="adm-btn adm-btn--solid" type="button" onClick={() => close()}>Ver resultados</button>}>{() => <div className="an-filter-sheet">
                <PeriodPicker selection={getSelectionFromFilters(filters, today)} onChange={(selection) => changeFilters(getSelectionRange(selection))} />
                <label className="adm-form__row">Comparar con<select className="adm-select" value={filters.vs} onChange={(event) => changeFilters({ vs: event.target.value as AnalyticsVs })}>{ANALYTICS_VS_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
                <label className="adm-form__row">Canal<select className="adm-select" value={filters.channel} onChange={(event) => changeFilters({ channel: event.target.value as AnalyticsChannel })}>{ANALYTICS_CHANNEL_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
                <SearchPicker label="Categoría" value={filters.category === "all" ? null : filters.category} options={categoryOptions} onChange={(category) => changeFilters({ category: category ?? "all" })} />
            </div>}</FullSheet> : null}
            <div className="an-toolbar">
                <div className="an-desktop-filters">
                <PeriodPicker selection={getSelectionFromFilters(filters, today)} onChange={(selection) => changeFilters(getSelectionRange(selection))} />
                <div className="adm-chips an-vs fsheet-wide" role="group" aria-label="Comparar con">
                    {ANALYTICS_VS_OPTIONS.map((option) => (
                        <button key={option.id} type="button" className="adm-chip" aria-pressed={filters.vs === option.id} onClick={() => changeFilters({ vs: option.id })}>
                            {option.label}
                        </button>
                    ))}
                </div>
                <SheetSelect<AnalyticsVs> className="an-sheet" label="Comparar con" value={filters.vs} options={ANALYTICS_VS_OPTIONS} onChange={(vs) => changeFilters({ vs })} />
                <FilterSelect<AnalyticsChannel> label="Canal" value={filters.channel} options={ANALYTICS_CHANNEL_OPTIONS} onChange={(channel) => changeFilters({ channel })} />
                <FilterSelect<string> label="Categoría" value={filters.category} options={categoryOptions} onChange={(category) => changeFilters({ category })} />
                </div>
                <button type="button" className="adm-btn an-export" onClick={exportCsv} disabled={!data || data.products.length === 0}>
                    Exportar CSV
                </button>
            </div>

            {error ? <FormError className="adm-error">{error}</FormError> : null}

            {!data ? (
                isLoading ? <div className="adm-skeleton adm-skeleton--tiles" aria-label="Cargando la analítica de ventas" /> : null
            ) : (
                <div ref={bodyRef} className={isLoading ? "an-body adm-fin is-stale" : "an-body adm-fin"}>
                    <p className="adm-period__range an-source">
                        {data.compare.available
                            ? `Comparando con ${formatCompareRange(data.compare)}, alineado por día de la semana. `
                            : `${NO_COMPARISON_TEXT}: ${data.dataSince ? `el historial empieza el ${formatDataSince(data.dataSince)}. ` : "todavía no hay historial. "}`}
                        Datos: historial importado y recibos propios, sin pruebas ni pendientes.
                    </p>

                    {view === "ventas" ? <SummaryTiles totals={data.totals} previous={data.compareTotals} /> : null}

                    {view === "ventas" ? (<AnalyticsCard
                        title="Ventas por día"
                        note={data.range.granularity === "day" ? "Venta neta de cada día, alineada por día de la semana." : data.range.granularity === "week" ? "Venta neta por semana (empieza el lunes)." : "Venta neta por mes."}
                    >
                        <div className="an-legend an-legend--inline" aria-hidden="true">
                            <span><i className="is-now" />{getLegendLabel(data.range.from, data.range.to, data.totals.net)}</span>
                            {data.compare.available ? (
                                <span><i className="is-dash" />{getLegendLabel(data.compare.from, data.compare.to, data.compareTotals?.net ?? null)}</span>
                            ) : (
                                <span className="an-muted">{NO_COMPARISON_TEXT}</span>
                            )}
                        </div>
                        {data.series.length === 0 ? (
                            <EmptyNote>No hay ventas en estas fechas.</EmptyNote>
                        ) : (
                            <Suspense fallback={<ChartFallback />}>
                                <SeriesChart series={data.series} granularity={data.range.granularity} vs={data.compare.vs} hasCompare={data.compare.available} label="Ventas netas por período" />
                            </Suspense>
                        )}
                        <p className="an-muted an-foot">Días en $0: el local estuvo cerrado.</p>
                    </AnalyticsCard>) : null}

                    {yearView && view === "ventas" ? (
                        <AnalyticsCard title="Este año contra el anterior" note={`Mismo período de ${yearView.previousYear}`}>
                            {yearView.hasPrevious ? (
                                <Suspense fallback={<ChartFallback />}>
                                    <YearChart view={yearView} />
                                </Suspense>
                            ) : (
                                <div className="an-year-empty">
                                    <b>Sin datos de {yearView.previousYear}</b>
                                    <p>
                                        {data.dataSince ? `El historial empieza el ${formatDataSince(data.dataSince)}. ` : ""}
                                        {getYearCompareActivation(data.dataSince)
                                            ? `Esta comparación se activa sola en ${getYearCompareActivation(data.dataSince)}, alineada por día de la semana (364 días atrás).`
                                            : "Esta comparación se activa sola cuando el historial cumpla un año."}
                                    </p>
                                    <p>
                                        Mientras tanto: acumulado {yearView.year} hasta el {formatRange(data.range.to, data.range.to)}, <b>{formatUsd(yearView.yearToDate)}</b>.
                                    </p>
                                </div>
                            )}
                        </AnalyticsCard>
                    ) : null}

                    {view === "productos" ? (<AnalyticsCard title="Ventas por artículo" note={`Ordenado por venta neta · ${formatRange(data.range.from, data.range.to)}`}>
                        <ProductsTable products={data.products} isCompareAvailable={isCompareAvailable} vsText={vsText} />
                    </AnalyticsCard>) : null}

                    {view === "productos" ? (<AnalyticsCard title="Concentración y cambios" note={isCompareAvailable ? `Contra ${formatCompareRange(data.compare)}` : NO_COMPARISON_TEXT}>
                        {data.pareto.totalProducts > 0 ? (
                            <p className="an-pareto">
                                <b>{data.pareto.productsFor80} de {data.pareto.totalProducts}</b> productos hacen el 80 % de la venta del período. El resto suma el 20 %.
                            </p>
                        ) : (
                            <EmptyNote>No hay ventas de productos en estas fechas.</EmptyNote>
                        )}
                        <div className="an-movers-grid">
                            <Movers title="Los que más subieron" tone="up" movers={data.risers} isCompareAvailable={isCompareAvailable} />
                            <Movers title="Los que más bajaron" tone="down" movers={data.fallers} isCompareAvailable={isCompareAvailable} />
                        </div>
                    </AnalyticsCard>) : null}

                    {view === "productos" ? (<AnalyticsCard title="Por categoría" note={isCompareAvailable ? "Venta neta. La marca es la participación del período anterior." : "Venta neta y participación"}>
                        <CategoriesList categories={data.categories} />
                    </AnalyticsCard>) : null}

                    {view === "productos" ? (<AnalyticsCard title="Leche elegida" note="Opciones que eligió la gente en sus bebidas, por grupo de modificadores.">
                        <ModifiersBlock modifiers={modifiers} />
                    </AnalyticsCard>) : null}

                    {view === "ventas" ? (<AnalyticsCard title="Formas de pago" note={getLegendLabel(data.range.from, data.range.to, data.totals.net)}>
                        <ShareStack
                            label="Venta neta por forma de pago"
                            rows={data.payments.map((payment) => ({ key: payment.method, label: PAYMENT_LABELS[payment.method], net: payment.net, tickets: payment.tickets }))}
                        />
                        <h4 className="an-subtitle">Por canal</h4>
                        <ShareStack
                            label="Venta neta por canal"
                            rows={data.channels.map((channel) => ({
                                key: channel.channel,
                                label: ANALYTICS_CHANNEL_OPTIONS.find((option) => option.id === channel.channel)?.label ?? channel.channel,
                                net: channel.net,
                                tickets: channel.tickets,
                            }))}
                        />
                    </AnalyticsCard>) : null}

                    {view === "horas" ? (<AnalyticsCard title="Cuándo se vende" note={`Venta neta por día y hora · ${formatRange(data.range.from, data.range.to)}`}>
                        {heatmap.rows.length === 0 ? (
                            <EmptyNote>No hay ventas en estas fechas.</EmptyNote>
                        ) : (
                            <>
                                <Suspense fallback={<ChartFallback />}>
                                    <Heatmap view={heatmap} />
                                </Suspense>
                                <div className="an-heat-foot">
                                    <span className="an-heat-scale" aria-hidden="true">
                                        Menos
                                        {[0, 1, 2, 3, 4].map((level) => (
                                            <i key={level} className={`an-heat__cell is-l${level}`} />
                                        ))}
                                        Más
                                    </span>
                                    {heatmap.peak ? <b>Pico: {heatmap.peak.text}</b> : null}
                                </div>
                            </>
                        )}
                    </AnalyticsCard>) : null}

                    {view === "productos" ? (<AnalyticsCard title="Se venden juntos" note="Pares de productos en el mismo ticket">
                        <PairsList pairs={data.pairs} />
                    </AnalyticsCard>) : null}

                    {view === "margen" ? (<AnalyticsCard title="Margen por producto" note="Precio menos costo de la receta, con los precios de insumos del inventario">
                        <MarginTable margins={data.margins} />
                    </AnalyticsCard>) : null}
                </div>
            )}
        </section>
    );
};
