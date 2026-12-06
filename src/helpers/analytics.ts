import type {
    AnalyticsChannel,
    AnalyticsGranularity,
    AnalyticsPaymentMethod,
    AnalyticsVs,
    IAnalyticsHeatCell,
    IAnalyticsMargin,
    IAnalyticsModifier,
    IAnalyticsProduct,
    IAnalyticsResponse,
} from "@/interfaces";

import { formatMoney, formatRange, formatShortDate, getPeriodRange } from "./admin";
import type { FinancePeriod } from "./admin";
import { getAdminAuthHeaders } from "./admin-headers";
import { getRangeError } from "./admin-period";
import type { PeriodSelection } from "./admin-period";
import { httpGet } from "./getHttp";

/* ============ Filtros en la dirección ============ */

/** Lo más largo que acepta /admin/analytics/sales, contando los dos extremos. */
export const ANALYTICS_MAX_DAYS = 731;

export interface IAnalyticsFilters {
    from: string;
    to: string;
    vs: AnalyticsVs;
    channel: AnalyticsChannel;
    /** "all" o el id de la categoría. */
    category: string;
}

export const ANALYTICS_VS_OPTIONS: { id: AnalyticsVs; label: string }[] = [
    { id: "previous", label: "Período anterior" },
    { id: "month", label: "Mes anterior" },
    { id: "year", label: "Año anterior" },
];

export const ANALYTICS_CHANNEL_OPTIONS: { id: AnalyticsChannel; label: string }[] = [
    { id: "all", label: "Todos" },
    { id: "mostrador", label: "Mostrador" },
    { id: "web", label: "Web" },
    { id: "delivery", label: "Delivery" },
];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const getDayCount = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;

const isValidDate = (value: string) => DATE_PATTERN.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/** Lo que se ve al entrar sin filtros: los últimos 30 días contra el período anterior. */
export const getDefaultAnalyticsFilters = (today: string): IAnalyticsFilters => ({
    ...getPeriodRange("30d", today),
    vs: "previous",
    channel: "all",
    category: "all",
});

/** Lee los filtros de la dirección. Lo que falte o venga mal vuelve a su valor de siempre. */
export const parseAnalyticsFilters = (params: URLSearchParams, today: string): IAnalyticsFilters => {
    const defaults = getDefaultAnalyticsFilters(today);
    const from = params.get("from") ?? "";
    const to = params.get("to") ?? "";
    const isRangeValid = isValidDate(from) && isValidDate(to) && from <= to && to <= today && getDayCount(from, to) <= ANALYTICS_MAX_DAYS;
    const vs = ANALYTICS_VS_OPTIONS.find((option) => option.id === params.get("vs"))?.id ?? defaults.vs;
    const channel = ANALYTICS_CHANNEL_OPTIONS.find((option) => option.id === params.get("channel"))?.id ?? defaults.channel;
    const category = params.get("category") || defaults.category;

    return { from: isRangeValid ? from : defaults.from, to: isRangeValid ? to : defaults.to, vs, channel, category };
};

/** Pone los filtros en la dirección sin tocar lo demás (la sección ?s=). Canal y categoría solo si no son "todos". */
export const writeAnalyticsFilters = (current: URLSearchParams, filters: IAnalyticsFilters) => {
    const params = new URLSearchParams(current);
    params.set("from", filters.from);
    params.set("to", filters.to);
    params.set("vs", filters.vs);
    if (filters.channel === "all") params.delete("channel");
    else params.set("channel", filters.channel);
    if (filters.category === "all") params.delete("category");
    else params.set("category", filters.category);
    return params;
};

export const getAnalyticsPath = (filters: IAnalyticsFilters) => {
    const params = new URLSearchParams({ from: filters.from, to: filters.to, vs: filters.vs, channel: filters.channel, category: filters.category });
    return `/admin/analytics/sales?${params.toString()}`;
};

export const fetchSalesAnalytics = (token: string, filters: IAnalyticsFilters, signal?: AbortSignal) =>
    httpGet<IAnalyticsResponse>(getAnalyticsPath(filters), { signal, headers: getAdminAuthHeaders(token) });

/** El selector de período muestra un atajo si las fechas son justo las de ese atajo; si no, "fechas elegidas". */
export const getSelectionFromFilters = (filters: Pick<IAnalyticsFilters, "from" | "to">, today: string): PeriodSelection => {
    const presets: FinancePeriod[] = ["hoy", "7d", "30d", "mes", "mes-anterior", "90d", "anio"];
    const preset = presets.find((period) => {
        const range = getPeriodRange(period, today);
        return range.from === filters.from && range.to === filters.to;
    });
    return preset ? { kind: "preset", period: preset } : { kind: "custom", from: filters.from, to: filters.to };
};

/** Qué está mal con el rango de la dirección o del selector, o null si se puede pedir. */
export const getAnalyticsRangeError = (from: string, to: string, today: string) => {
    const problem = getRangeError(from, to, today);
    if (problem) return problem;
    return getDayCount(from, to) > ANALYTICS_MAX_DAYS ? "El rango es de hasta dos años." : null;
};

/* ============ Formato ============ */

const MINUS = "−";

/** "$1,048.28", y "−$22.00" si es negativo. */
export const formatUsd = (value: number) => (value < 0 ? `${MINUS}$${formatMoney(-value)}` : `$${formatMoney(value)}`);

/** "+$66.85" o "−$66.30": cuánto subió o bajó en balboas. */
export const formatUsdChange = (delta: number) => {
    const rounded = Math.round(delta * 100) / 100;
    if (rounded === 0) return "sin cambio";
    return `${rounded > 0 ? "+" : MINUS}$${formatMoney(Math.abs(rounded))}`;
};

/** "12.9 %", con un decimal. */
export const formatPercent = (value: number) =>
    `${value.toLocaleString("es-PA", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

/** Eje de las gráficas: "$0", "$250", "$1.2k". */
export const formatAxisMoney = (value: number) => {
    if (Math.abs(value) >= 1000) return `$${Number((value / 1000).toFixed(1))}k`;
    return `$${Math.round(value)}`;
};

export const NO_COMPARISON_TEXT = "Sin datos del período anterior";

export type VariationTone = "up" | "down" | "flat" | "none";

/** Cómo se pinta una variación: null no es ni sube ni baja, es que no hay con qué comparar. */
export const getVariationTone = (change: number | null): VariationTone => {
    if (change === null) return "none";
    const rounded = Math.round(change * 10) / 10;
    if (rounded > 0) return "up";
    if (rounded < 0) return "down";
    return "flat";
};

/** "+423.1 %", "−2.8 %", "sin cambio". Null (sin período anterior) nunca sale como 0 ni como infinito. */
export const formatVariation = (change: number | null) => {
    const tone = getVariationTone(change);
    if (change === null || tone === "none") return NO_COMPARISON_TEXT;
    if (tone === "flat") return "sin cambio";
    return `${tone === "up" ? "+" : MINUS}${formatPercent(Math.abs(change))}`;
};

/** Variación porcentual con un decimal. Null si no hay con qué comparar: un anterior en cero no da un % honesto. */
export const getPercentChange = (current: number, previous: number | null | undefined) => {
    if (previous === null || previous === undefined) return null;
    if (previous === 0) return current === 0 ? 0 : null;
    return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
};

export const getVsLabel = (vs: AnalyticsVs) => {
    if (vs === "month") return "mes anterior";
    if (vs === "year") return "año anterior";
    return "período anterior";
};

/* ============ Series ============ */

const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const MONTHS_LONG = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export const getMonthShort = (month: string) => MONTHS_SHORT[Number(month.slice(5, 7)) - 1] ?? month;

/** El inicio de cada punto de la serie: "5 nov", "sem. 3 nov" o "nov". */
export const formatSeriesDate = (date: string, granularity: AnalyticsGranularity, withYear = false) => {
    if (granularity === "month") return withYear ? `${getMonthShort(date)} ${date.slice(0, 4)}` : getMonthShort(date);
    const label = formatShortDate(date, withYear);
    return granularity === "week" ? `sem. ${label}` : label;
};

/* ============ Este año contra el anterior ============ */

export interface IYearOverYearView {
    year: string;
    previousYear: string;
    /** Algún mes tiene el mismo mes del año anterior. */
    hasPrevious: boolean;
    /** Lo vendido en los meses del año de "to", para el aviso mientras no hay año anterior. */
    yearToDate: number;
    rows: { month: string; label: string; net: number; previousYearNet: number | null }[];
}

export const getYearOverYearView = (data: Pick<IAnalyticsResponse, "yearOverYear" | "range">): IYearOverYearView => {
    const year = data.range.to.slice(0, 4);
    return {
        year,
        previousYear: String(Number(year) - 1),
        hasPrevious: data.yearOverYear.some((entry) => entry.previousYearNet !== null),
        yearToDate: Math.round(data.yearOverYear.filter((entry) => entry.month.startsWith(year)).reduce((sum, entry) => sum + entry.net, 0) * 100) / 100,
        rows: data.yearOverYear.map((entry) => ({
            month: entry.month,
            label: getMonthShort(entry.month),
            net: entry.net,
            previousYearNet: entry.previousYearNet,
        })),
    };
};

/** Cuándo se enciende solo la comparación con el año anterior: el mes en que el historial cumple un año. */
export const getYearCompareActivation = (dataSince: string | null) => {
    if (!dataSince) return null;
    const month = Number(dataSince.slice(5, 7)) - 1;
    return `${MONTHS_LONG[month]} de ${Number(dataSince.slice(0, 4)) + 1}`;
};

/* ============ Mapa de calor ============ */

/** De lunes a domingo, como se lee en el local. weekday 0 = domingo. */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const WEEKDAY_LONG = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** "7a", "12m", "4p": etiqueta corta de la columna. */
export const formatHourShort = (hour: number) => {
    if (hour === 12) return "12m";
    return hour < 12 ? `${hour}a` : `${hour - 12}p`;
};

/** "4 p. m." para frases. */
export const formatHourLong = (hour: number) => {
    if (hour === 12) return "12 m.";
    return `${hour % 12 || 12} ${hour < 12 ? "a. m." : "p. m."}`;
};

export interface IHeatCell {
    hour: number;
    net: number;
    tickets: number;
    /** 0 sin ventas, 1 a 4 de menos a más. */
    level: 0 | 1 | 2 | 3 | 4;
}

export interface IHeatmapView {
    hours: number[];
    rows: { weekday: number; label: string; cells: IHeatCell[] }[];
    peak: { weekday: number; hour: number; net: number; text: string } | null;
}

/** Acomoda las celdas en una grilla de lunes a domingo con solo las horas en que se vendió algo. */
export const buildHeatmap = (cells: IAnalyticsHeatCell[]): IHeatmapView => {
    const selling = cells.filter((cell) => cell.net > 0 || cell.tickets > 0);
    if (selling.length === 0) return { hours: [], rows: [], peak: null };

    const first = Math.min(...selling.map((cell) => cell.hour));
    const last = Math.max(...selling.map((cell) => cell.hour));
    const hours = Array.from({ length: last - first + 1 }, (_, index) => first + index);
    const highest = Math.max(...selling.map((cell) => cell.net));
    const byKey = new Map(cells.map((cell) => [`${cell.weekday}-${cell.hour}`, cell]));

    const rows = WEEKDAY_ORDER.map((weekday) => ({
        weekday,
        label: WEEKDAY_SHORT[weekday],
        cells: hours.map((hour): IHeatCell => {
            const cell = byKey.get(`${weekday}-${hour}`);
            const net = cell?.net ?? 0;
            const level = net <= 0 || highest <= 0 ? 0 : (Math.min(4, Math.max(1, Math.ceil((net / highest) * 4))) as 1 | 2 | 3 | 4);
            return { hour, net, tickets: cell?.tickets ?? 0, level };
        }),
    }));

    const best = selling.reduce((top, cell) => (cell.net > top.net ? cell : top), selling[0]);
    return {
        hours,
        rows,
        peak: best.net > 0 ? { weekday: best.weekday, hour: best.hour, net: best.net, text: `${WEEKDAY_LONG[best.weekday]} ${formatHourLong(best.hour)} · ${formatUsd(best.net)}` } : null,
    };
};

/** "Lun 4p · $62.50", para el título de la celda. */
export const getHeatCellLabel = (weekday: number, cell: IHeatCell) =>
    `${WEEKDAY_SHORT[weekday]} ${formatHourShort(cell.hour)} · ${formatUsd(cell.net)} · ${cell.tickets} ${cell.tickets === 1 ? "ticket" : "tickets"}`;

/* ============ Pagos y canales ============ */

export const PAYMENT_LABELS: Record<AnalyticsPaymentMethod, string> = {
    efectivo: "Efectivo",
    tarjeta: "Tarjeta",
    yappy: "Yappy",
    mixto: "Mixto",
    otro: "Otro",
};

/** Participación de cada parte sobre el total, en % con un decimal. Sin total no hay % que mostrar: 0. */
export const getShares = (values: number[]) => {
    const total = values.reduce((sum, value) => sum + value, 0);
    return values.map((value) => (total > 0 ? Math.round((value / total) * 1000) / 10 : 0));
};

/* ============ Opciones elegidas ============ */

/** Los grupos donde elegir es casi obligatorio (la leche): lo que falta para 100 % es gente que no dijo cuál. */
const isRequiredChoiceGroup = (group: string | null) => /^leche/i.test((group ?? "").trim());

/** Agrega "No indicada" a la leche con lo que falta para 100 %. Los extras (cold foam, compotas) no la llevan: no pedirlos es normal. */
export const completeModifierGroups = (modifiers: IAnalyticsModifier[]): IAnalyticsModifier[] => {
    const groups = [...new Set(modifiers.filter((entry) => isRequiredChoiceGroup(entry.group)).map((entry) => entry.group))];
    const missing = groups.flatMap((group): IAnalyticsModifier[] => {
        const options = modifiers.filter((entry) => entry.group === group);
        const rest = Math.round((100 - options.reduce((sum, entry) => sum + entry.share, 0)) * 10) / 10;
        const sample = options.find((entry) => entry.share > 0);
        if (rest < 0.5 || !sample) return [];
        const total = sample.lines / (sample.share / 100);
        return [{ group, option: "No indicada", lines: Math.round((total * rest) / 100), share: rest, extraRevenue: null }];
    });
    return [...modifiers, ...missing];
};

/** Con al menos un producto costeado se muestra la tabla; sin ninguno, un aviso de qué falta cargar. */
export const hasMarginCosts = (margins: IAnalyticsMargin[]) => margins.some((row) => row.unitCost !== null);

/* ============ Fecha de los datos ============ */

/** "12 ene 2026": desde cuándo hay historial. */
export const formatDataSince = (dataSince: string) => formatShortDate(dataSince, true);

/** Contra qué se compara, en una frase: "1 – 31 oct 2026". */
export const formatCompareRange = (compare: { from: string; to: string }) => formatRange(compare.from, compare.to);

/* ============ Exportar ============ */

/** La marca de orden de bytes: con ella Excel respeta las tildes. */
const CSV_BOM = String.fromCharCode(0xfeff);

/** Un texto que empieza con = + - @ se abriria como formula en Excel: se le antepone un apostrofo. */
const neutralizeCsvFormula = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

const escapeCsvCell = (value: string | number) => {
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Los productos como CSV (con BOM para que Excel respete las tildes). Sin comparación, el cambio va vacío. */
export const buildProductsCsv = (products: IAnalyticsProduct[]) => {
    const header = ["Producto", "Categoría", "Unidades", "Neto", "% del total", "Cambio %"];
    const rows = products.map((product) => [
        neutralizeCsvFormula(product.deleted ? `${product.name} (ya no está en el menú)` : product.name),
        neutralizeCsvFormula(product.category ?? ""),
        product.units,
        product.net.toFixed(2),
        product.share.toFixed(1),
        product.change === null ? "" : product.change.toFixed(1),
    ]);
    return `${CSV_BOM}${[header, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\r\n")}\r\n`;
};
