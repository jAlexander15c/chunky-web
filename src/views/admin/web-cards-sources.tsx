import type { IWebSource } from "@/helpers";
import { MIN_SESSIONS_FOR_RATE, GOOD_SOURCE_CONVERSION, SOURCE_LABEL, formatCount, formatPercent } from "./web-helpers";
import { useState } from "react";
import { FullSheet, OpsEmpty, OpsFacts, OpsRow } from "@/components";
import { useMediaQuery } from "@/hooks/useMediaQuery";

/* ============ Tarjetas ============ */

const UNMEASURED_KEY = "sin-medir";
const getSourceKey = (entry: IWebSource) => entry.source ?? UNMEASURED_KEY;
const getSourceName = (entry: IWebSource) => (entry.source === null ? "Antes de medir el origen" : SOURCE_LABEL[entry.source] ?? entry.source);

const renderQuoteRate = (entry: IWebSource) =>
    entry.sessions >= MIN_SESSIONS_FOR_RATE ? (
        formatPercent(Math.min(1, entry.quotes / entry.sessions))
    ) : (
        <span className="adm-web-table__muted">pocas visitas</span>
    );

const renderConversion = (entry: IWebSource) => {
    if (entry.source === null) return <span className="adm-web-table__muted">—</span>;
    if (entry.sessions < MIN_SESSIONS_FOR_RATE) return <span className="adm-web-table__muted">pocas visitas</span>;
    const conversion = Math.min(1, entry.paidOrders / entry.sessions);
    return <span className={`adm-pill ${conversion >= GOOD_SOURCE_CONVERSION ? "is-ok" : "is-warn"}`}>{formatPercent(conversion)}</span>;
};

const SourceMediums = ({ entry }: { entry: IWebSource }) =>
    entry.mediums.some((item) => item.medium !== null) ? (
        <span className="adm-web-sources__mediums">
            {entry.mediums.map((item) => (
                <span key={item.medium ?? "sin-marca"}>
                    {item.medium ?? "sin marca"} <b>{formatCount(item.sessions)}</b>
                </span>
            ))}
        </span>
    ) : null;

/** En el teléfono: una fila por origen con su barra, y los números al tocarla. */
const SourceRows = ({ entries, isQuotes = false }: { entries: IWebSource[]; isQuotes?: boolean }) => {
    const [openKey, setOpenKey] = useState<string | null>(null);
    const opened = entries.find((entry) => getSourceKey(entry) === openKey);
    const getCount = (entry: IWebSource) => (isQuotes ? entry.quotes : entry.sessions);
    const top = Math.max(1, ...entries.filter((entry) => entry.source !== null).map(getCount));

    return (
        <>
            <ul className="ops-rows">
                {entries.map((entry) => (
                    <li key={getSourceKey(entry)}>
                        <OpsRow
                            title={getSourceName(entry)}
                            detail={entry.source === null ? null : (
                                <span className="adm-web-table__bar" aria-hidden="true">
                                    <i style={{ width: `${(getCount(entry) / top) * 100}%` }} />
                                </span>
                            )}
                            aside={<>{formatCount(getCount(entry))}<small>{isQuotes ? "enviaron" : "visitas"}</small></>}
                            onClick={() => setOpenKey(getSourceKey(entry))}
                        />
                    </li>
                ))}
            </ul>
            {opened ? (
                <FullSheet title={getSourceName(opened)} onClose={() => setOpenKey(null)}>
                    {() => (
                        <>
                            <OpsFacts
                                items={isQuotes ? [
                                    { label: "Visitas", value: formatCount(opened.sessions) },
                                    { label: "Enviaron", value: formatCount(opened.quotes) },
                                    { label: "Tasa", value: renderQuoteRate(opened) },
                                ] : [
                                    { label: "Visitas", value: formatCount(opened.sessions) },
                                    { label: "Con carrito", value: formatCount(opened.carts) },
                                    { label: "Pagados", value: formatCount(opened.paidOrders) },
                                    { label: "Conversión", value: renderConversion(opened) },
                                    { label: "Cotizaciones", value: formatCount(opened.quotes) },
                                ]}
                            />
                            {isQuotes ? null : <SourceMediums entry={opened} />}
                        </>
                    )}
                </FullSheet>
            ) : null}
        </>
    );
};

/** De dónde llega la gente que cotiza, ordenado por cuántas cotizaciones salieron de cada origen. */
export const QuoteSourcesCard = ({ sources }: { sources: IWebSource[] }) => {
    const quoting = sources.filter((entry) => entry.source !== null && entry.quotes > 0).sort((a, b) => b.quotes - a.quotes);
    const isPhone = useMediaQuery("(max-width: 720px)");
    const topQuotes = Math.max(1, ...quoting.map((entry) => entry.quotes));

    return (
        <div className="adm-card adm-web-grid__wide">
            <h3 className="script">De dónde llegan los que cotizan</h3>
            <p className="adm-note">Sesiones que enviaron una cotización, por el origen con que abrieron la web.</p>

            {quoting.length === 0 ? (
                <OpsEmpty title="Nadie envió una cotización en este período." />
            ) : isPhone ? (
                <SourceRows entries={quoting} isQuotes />
            ) : (
                <div className="adm-scroll">
                    <table className="adm-web-table ops-stack">
                        <thead>
                            <tr>
                                <th>Origen</th>
                                <th className="is-num">Visitas</th>
                                <th className="is-num">Enviaron</th>
                                <th className="is-num">Tasa</th>
                            </tr>
                        </thead>
                        <tbody>
                            {quoting.map((entry) => (
                                <tr key={entry.source}>
                                    <td>
                                        {SOURCE_LABEL[entry.source ?? ""] ?? entry.source}
                                        <span className="adm-web-table__bar" aria-hidden="true">
                                            <i style={{ width: `${(entry.quotes / topQuotes) * 100}%` }} />
                                        </span>
                                    </td>
                                    <td data-label="Visitas" className="is-num">{formatCount(entry.sessions)}</td>
                                    <td data-label="Enviaron" className="is-num"><b>{formatCount(entry.quotes)}</b></td>
                                    <td data-label="Tasa" className="is-num">
                                        {renderQuoteRate(entry)}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
};

export const SourcesCard = ({ sources }: { sources: IWebSource[] }) => {
    // Lo de antes de medir el origen va al final, aunque tenga más visitas
    const measured = sources.filter((entry) => entry.source !== null);
    const unmeasured = sources.find((entry) => entry.source === null) ?? null;
    const isPhone = useMediaQuery("(max-width: 720px)");
    const topSessions = Math.max(1, ...measured.map((entry) => entry.sessions));

    return (
        <div className="adm-card adm-web-grid__wide">
            <h3 className="script">De dónde llegan</h3>
            <p className="adm-note">Cada visita cuenta en el origen con que abrió la web: el enlace con utm, la página anterior o la app de Instagram.</p>

            {sources.length === 0 ? (
                <OpsEmpty title="No hubo visitas en este período." />
            ) : (
                <>
                    {isPhone ? <SourceRows entries={unmeasured ? [...measured, unmeasured] : measured} /> : (
                    <div className="adm-scroll">
                        <table className="adm-web-table ops-stack adm-web-sources">
                            <thead>
                                <tr>
                                    <th>Origen</th>
                                    <th className="is-num">Visitas</th>
                                    <th className="is-num">Con carrito</th>
                                    <th className="is-num">Pagados</th>
                                    <th className="is-num">Conversión</th>
                                    <th className="is-num">Cotizaciones</th>
                                </tr>
                            </thead>
                            <tbody>
                                {measured.map((entry) => (
                                        <tr key={entry.source}>
                                            <td>
                                                {SOURCE_LABEL[entry.source ?? ""] ?? entry.source}
                                                <span className="adm-web-table__bar" aria-hidden="true">
                                                    <i style={{ width: `${(entry.sessions / topSessions) * 100}%` }} />
                                                </span>
                                                <SourceMediums entry={entry} />
                                            </td>
                                            <td data-label="Visitas" className="is-num"><b>{formatCount(entry.sessions)}</b></td>
                                            <td data-label="Con carrito" className="is-num">{formatCount(entry.carts)}</td>
                                            <td data-label="Pagados" className="is-num">{formatCount(entry.paidOrders)}</td>
                                            <td data-label="Conversión" className="is-num">{renderConversion(entry)}</td>
                                            <td data-label="Cotizaciones" className="is-num">{formatCount(entry.quotes)}</td>
                                        </tr>
                                ))}
                                {unmeasured ? (
                                    <tr>
                                        <td className="adm-web-table__muted">Antes de medir el origen</td>
                                        <td data-label="Visitas" className="is-num"><b>{formatCount(unmeasured.sessions)}</b></td>
                                        <td data-label="Con carrito" className="is-num">{formatCount(unmeasured.carts)}</td>
                                        <td data-label="Pagados" className="is-num">{formatCount(unmeasured.paidOrders)}</td>
                                        <td data-label="Conversión" className="is-num"><span className="adm-web-table__muted">—</span></td>
                                        <td data-label="Cotizaciones" className="is-num">{formatCount(unmeasured.quotes)}</td>
                                    </tr>
                                ) : null}
                            </tbody>
                        </table>
                    </div>
                    )}
                    <p className="adm-web-sources__legend">
                        <span><b>Directo</b>: escribieron la dirección, un enlace guardado o una app que no dice de dónde viene.</span>
                        <span><b>Sin marca</b>: llegaron por un enlace sin utm (un post, un DM).</span>
                    </p>
                </>
            )}
        </div>
    );
};
