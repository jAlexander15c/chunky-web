/* Respuesta de GET /admin/analytics/sales (contrato de la Fase D). Se duplica a mano en el API. */

export type AnalyticsVs = "previous" | "month" | "year";
export type AnalyticsChannel = "all" | "mostrador" | "web" | "delivery";
export type AnalyticsGranularity = "day" | "week" | "month";
export type AnalyticsPaymentMethod = "efectivo" | "tarjeta" | "yappy" | "mixto" | "otro";

export interface IAnalyticsTotals {
    net: number;
    tickets: number;
    averageTicket: number;
    units: number;
    discounts: number;
    refunds: number;
}

export interface IAnalyticsSeriesPoint {
    /** Inicio del día, de la semana (lunes) o del mes. */
    date: string;
    net: number;
    compareDate: string;
    compareNet: number | null;
}

export interface IAnalyticsYearMonth {
    /** YYYY-MM */
    month: string;
    net: number;
    previousYearNet: number | null;
}

export interface IAnalyticsProduct {
    /** item_id, o "nombre|sku" si es un producto borrado. */
    key: string;
    name: string;
    category: string | null;
    deleted: boolean;
    units: number;
    net: number;
    /** Sobre el neto del rango, 0..100. */
    share: number;
    compareNet: number | null;
    /** En %. Null sin comparación o si compareNet es 0. */
    change: number | null;
    /** Neto por cada punto de la serie. */
    trend: number[];
}

export interface IAnalyticsMover {
    key: string;
    name: string;
    delta: number;
    change: number | null;
}

export interface IAnalyticsCategory {
    name: string;
    net: number;
    share: number;
    compareShare: number | null;
}

export interface IAnalyticsModifier {
    group: string | null;
    option: string;
    lines: number;
    /** % de las líneas del grupo que eligieron la opción. */
    share: number;
    extraRevenue: number | null;
}

export interface IAnalyticsPayment {
    method: AnalyticsPaymentMethod;
    net: number;
    tickets: number;
}

export interface IAnalyticsChannelTotal {
    channel: Exclude<AnalyticsChannel, "all">;
    net: number;
    tickets: number;
}

export interface IAnalyticsHeatCell {
    /** 0 = domingo. */
    weekday: number;
    hour: number;
    net: number;
    tickets: number;
}

export interface IAnalyticsPair {
    a: string;
    b: string;
    tickets: number;
}

export interface IAnalyticsMargin {
    key: string;
    name: string;
    units: number;
    net: number;
    /** Null = "sin costo". */
    unitCost: number | null;
    margin: number | null;
}

export interface IAnalyticsResponse {
    range: { from: string; to: string; days: number; granularity: AnalyticsGranularity };
    compare: { vs: AnalyticsVs; from: string; to: string; available: boolean };
    dataSince: string | null;
    totals: IAnalyticsTotals;
    compareTotals: IAnalyticsTotals | null;
    series: IAnalyticsSeriesPoint[];
    yearOverYear: IAnalyticsYearMonth[];
    products: IAnalyticsProduct[];
    pareto: { productsFor80: number; totalProducts: number };
    risers: IAnalyticsMover[];
    fallers: IAnalyticsMover[];
    categories: IAnalyticsCategory[];
    modifiers: IAnalyticsModifier[];
    payments: IAnalyticsPayment[];
    channels: IAnalyticsChannelTotal[];
    heatmap: IAnalyticsHeatCell[];
    pairs: IAnalyticsPair[];
    margins: IAnalyticsMargin[];
}
