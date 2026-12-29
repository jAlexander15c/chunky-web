import { FormError } from "./admin/form-error";
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";

import { HttpError, formatUsd, formatQuantity } from "@/helpers";
import { fetchWasteReport } from "@/helpers/inventory";
import { WASTE_REASON_LABEL, formatWastePercent, getWasteTone } from "@/helpers/product-waste";
import type { IWasteProduct, IWasteReport, WasteByReason, WasteReason } from "@/helpers/product-waste";
import { normalizeSearchText } from "@/helpers/search-picker";
import { useShowMore } from "@/helpers/use-show-more";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { FullSheet, OpsEmpty, OpsFacts, OpsRow, OpsSkeleton } from "@/components";
import { ShowMoreButton } from "@/components/show-more";
import { FilterChips, SearchInput } from "./admin/inventory-filters";

interface IAdminWasteProps {
    token: string;
    onSessionExpired: () => void;
    refreshKey?: number;
    /** Período del encabezado del tablero. */
    from: string;
    to: string;
}

const REASONS: WasteReason[] = ["vencido", "danado", "consumo_interno"];

/** Colores de la barra y la leyenda: vencido en rojo, se dañó en orquídea, consumo interno en mora. */
const REASON_COLOR: Record<WasteReason, string> = {
    vencido: "var(--adm-crit)",
    danado: "var(--orquidea)",
    consumo_interno: "var(--mora)",
};

/** En la tarjeta de cada producto cabe la versión corta. */
const SHORT_REASON_LABEL: Record<WasteReason, string> = {
    vencido: "Vencido",
    danado: "Se dañó",
    consumo_interno: "Interno",
};

const REFRESH_MS = 60000;

const ReasonLegend = ({ byReason, short = false }: { byReason: WasteByReason; short?: boolean }) => (
    <div className="adm-waste__legend">
        {REASONS.filter((reason) => byReason[reason] > 0).map((reason) => (
            <span key={reason} style={{ "--waste-color": REASON_COLOR[reason] } as CSSProperties}>
                {(short ? SHORT_REASON_LABEL : WASTE_REASON_LABEL)[reason]} {formatQuantity(byReason[reason])}
            </span>
        ))}
    </div>
);

type WasteFilter = "con-merma" | "todos";

/** Los primeros que se ven; el resto con "Ver más". */
const FIRST_PRODUCTS = 8;

const getCostLabel = (product: IWasteProduct) =>
    product.cost === null
        ? "sin costo"
        : `${formatUsd(product.cost)}${product.unitsWithoutCost > 0 ? ` · ${formatQuantity(product.unitsWithoutCost)} u. sin costo` : ""}`;

const WastePercent = ({ percent }: { percent: number | null }) => (
    <span className={`adm-waste__pct is-${getWasteTone(percent)}`}>{formatWastePercent(percent)}</span>
);

/** Producto por producto: primero lo que tuvo merma, con búsqueda. En el teléfono, dos líneas y el detalle al tocar. */
const WasteProducts = ({ products }: { products: IWasteProduct[] }) => {
    const isPhone = useMediaQuery("(max-width: 720px)");
    const [filter, setFilter] = useState<WasteFilter>("con-merma");
    const [search, setSearch] = useState("");
    const [openId, setOpenId] = useState<string | null>(null);
    const wasted = products.filter((product) => product.waste > 0);
    const query = normalizeSearchText(search);
    const matching = (filter === "con-merma" ? wasted : products).filter((product) => normalizeSearchText(product.name).includes(query));
    const { visible, hiddenCount, showMore } = useShowMore(matching, `${filter}|${query}`, undefined, FIRST_PRODUCTS);
    const opened = isPhone ? products.find((product) => product.variantId === openId) : undefined;

    return (
        <>
            <div className="adm-toolbar adm-waste__tools">
                <SearchInput id="adm-waste-search" label="Buscar producto" value={search} onChange={setSearch} placeholder="Buscar producto…" />
                <FilterChips<WasteFilter>
                    label="Ver"
                    value={filter}
                    onChange={setFilter}
                    options={[
                        { id: "con-merma", label: "Con merma", count: wasted.length },
                        { id: "todos", label: "Todos", count: products.length },
                    ]}
                />
            </div>

            {matching.length === 0 ? (
                <p className="adm-empty">
                    {query ? "Ningún producto con esa búsqueda. " : "Ningún producto tuvo merma en este período. "}
                    {filter === "con-merma" ? (
                        <button type="button" className="adm-link" onClick={() => setFilter("todos")}>Buscar en todos</button>
                    ) : null}
                </p>
            ) : isPhone ? (
                <ul className="ops-rows">
                    {visible.map((product) => (
                        <li key={product.variantId}>
                            <OpsRow
                                title={product.name}
                                detail={`${formatQuantity(product.waste)} de ${formatQuantity(product.produced)} producidas`}
                                aside={<WastePercent percent={product.percent} />}
                                onClick={() => setOpenId(product.variantId)}
                            />
                        </li>
                    ))}
                </ul>
            ) : (
                <div className="adm-waste__cards">
                    {visible.map((product) => (
                        <article className="adm-waste__card" key={product.variantId}>
                            <div className="adm-waste__top">
                                <h3>{product.name}</h3>
                                <WastePercent percent={product.percent} />
                            </div>
                            <div className="adm-waste__stats">
                                <span>
                                    Producidas<b>{formatQuantity(product.produced)}</b>
                                </span>
                                <span>
                                    Merma<b>{formatQuantity(product.waste)}</b>
                                </span>
                                <span>
                                    Costo<b>{product.cost === null ? "sin costo" : `${formatUsd(product.cost)}`}</b>
                                    {product.cost !== null && product.unitsWithoutCost > 0 ? <em>{formatQuantity(product.unitsWithoutCost)} u. sin costo</em> : null}
                                </span>
                            </div>
                            {product.waste > 0 ? <ReasonLegend byReason={product.byReason} short /> : null}
                        </article>
                    ))}
                </div>
            )}
            <ShowMoreButton hiddenCount={hiddenCount} onClick={showMore} />

            {opened ? (
                <FullSheet title={opened.name} onClose={() => setOpenId(null)}>
                    {() => (
                        <OpsFacts
                            items={[
                                { label: "Producidas", value: formatQuantity(opened.produced) },
                                { label: "Merma", value: <>{formatQuantity(opened.waste)} <WastePercent percent={opened.percent} /></> },
                                { label: "Costo", value: getCostLabel(opened) },
                                ...REASONS.filter((reason) => opened.byReason[reason] > 0).map((reason) => ({
                                    label: WASTE_REASON_LABEL[reason],
                                    value: formatQuantity(opened.byReason[reason]),
                                })),
                            ]}
                        />
                    )}
                </FullSheet>
            ) : null}
        </>
    );
};

/** Cuánto producto por lotes se pierde en el período: unidades, % de lo producido y dinero. */
export const AdminWaste = ({ token, onSessionExpired, refreshKey, from, to }: IAdminWasteProps) => {
    const [report, setReport] = useState<IWasteReport | null>(null);
    const [error, setError] = useState("");
    // El período que se pidió para el reporte que se ve
    const [loadedKey, setLoadedKey] = useState("");
    const [hasFailed, setHasFailed] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        const load = () => {
            fetchWasteReport(token, from, to, controller.signal)
                .then((data) => {
                    setReport(data);
                    setLoadedKey(`${from}|${to}`);
                    setError("");
                    setHasFailed(false);
                })
                .catch((requestError) => {
                    if (controller.signal.aborted) return;
                    if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
                    setError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar la merma.");
                    setHasFailed(true);
                });
        };
        load();
        const timer = window.setInterval(load, REFRESH_MS);
        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, [token, from, to, refreshKey, onSessionExpired]);

    // Cargando mientras no haya llegado el reporte de lo que se está pidiendo
    const isLoading = !hasFailed && (report === null || loadedKey !== `${from}|${to}`);

    return (
        <section className="adm-band" aria-busy={isLoading}>
            <div className="adm-band__head">
                <h2 className="script">Merma</h2>
                <span className="adm-band__sub">Productos por lotes</span>
            </div>

            <div className="adm-card adm-waste">
                {error ? <FormError className="adm-error">{error}</FormError> : null}

                {!report ? (
                    isLoading ? <OpsSkeleton label="Cargando la merma…" /> : null
                ) : (
                    <div className={isLoading ? "adm-waste__body is-stale" : "adm-waste__body"}>
                        {report.totals.produced === 0 && report.totals.waste === 0 && report.products.length === 0 ? (
                            <OpsEmpty title="No hubo lotes ni merma de productos en este período." />
                        ) : (
                            <>
                                <div className="adm-waste__kpis">
                                    <div>
                                        <span>Merma</span>
                                        <b>{formatQuantity(report.totals.waste)}</b>
                                        <small>de {formatQuantity(report.totals.produced)} producidas</small>
                                    </div>
                                    <div>
                                        <span>%</span>
                                        <b>{formatWastePercent(report.totals.percent)}</b>
                                        <small>merma ÷ producido</small>
                                    </div>
                                    <div>
                                        {/* La moneda va en la etiqueta: así el monto cabe en una línea a 390 px */}
                                        <span>Costo</span>
                                        <b>{formatUsd(report.totals.cost)}</b>
                                        <small>{report.totals.unitsWithoutCost > 0 ? `${formatQuantity(report.totals.unitsWithoutCost)} u. sin costo` : "todo con costo"}</small>
                                    </div>
                                </div>

                                {report.totals.waste > 0 ? (
                                    <>
                                        <div className="adm-waste__bar" role="img" aria-label="Merma por motivo">
                                            {REASONS.filter((reason) => report.totals.byReason[reason] > 0).map((reason) => (
                                                <i key={reason} style={{ width: `${(report.totals.byReason[reason] / report.totals.waste) * 100}%`, background: REASON_COLOR[reason] }} />
                                            ))}
                                        </div>
                                        <ReasonLegend byReason={report.totals.byReason} />
                                    </>
                                ) : null}

                                <WasteProducts products={report.products} />
                            </>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
};
