import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { ChartConfig } from "@/components/ui/chart";
import { formatAxisMoney, formatHourShort, formatSeriesDate, formatUsd, getHeatCellLabel, getVsLabel } from "@/helpers";
import type { IHeatmapView, IYearOverYearView } from "@/helpers";
import type { AnalyticsGranularity, AnalyticsVs, IAnalyticsSeriesPoint } from "@/interfaces";

// Las gráficas con Recharts viven aparte para cargarse solo al abrir la Analítica

/* ============ Ventas por día ============ */

const SERIES_CONFIG = {
    net: { label: "Este período", color: "var(--adm-local)" },
    compareNet: { label: "Período anterior", color: "var(--adm-web)" },
} satisfies ChartConfig;

interface ISeriesChartProps {
    series: IAnalyticsSeriesPoint[];
    granularity: AnalyticsGranularity;
    vs: AnalyticsVs;
    /** Si la comparación existe: sin ella la línea punteada no se dibuja. */
    hasCompare: boolean;
    label: string;
}

/** Ventas netas de cada día, semana o mes; la comparación va punteada y alineada por día de la semana. */
export const SeriesChart = ({ series, granularity, vs, hasCompare, label }: ISeriesChartProps) => {
    const spansYears = series.length > 0 && series[0].date.slice(0, 4) !== series[series.length - 1].date.slice(0, 4);
    const rows = series.map((point) => ({
        label: formatSeriesDate(point.date, granularity, spansYears && granularity === "month"),
        date: point.date,
        compareDate: point.compareDate,
        net: point.net,
        compareNet: point.compareNet,
    }));
    const config: ChartConfig = {
        ...SERIES_CONFIG,
        compareNet: { ...SERIES_CONFIG.compareNet, label: `${getVsLabel(vs).charAt(0).toUpperCase()}${getVsLabel(vs).slice(1)}` },
    };

    return (
        <ChartContainer config={config} className="an-chart" role="img" aria-label={label}>
            <LineChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} />
                <YAxis width={44} tickLine={false} axisLine={false} tickFormatter={formatAxisMoney} />
                <ChartTooltip
                    content={
                        <ChartTooltipContent
                            valueFormatter={(value) => formatUsd(Number(value))}
                            labelFormatter={(_, payload) => {
                                const row = payload[0]?.payload as { date?: string; compareDate?: string } | undefined;
                                if (!row?.date) return null;
                                const current = formatSeriesDate(row.date, granularity, true);
                                return hasCompare && row.compareDate ? `${current} · vs ${formatSeriesDate(row.compareDate, granularity, true)}` : current;
                            }}
                        />
                    }
                />
                {hasCompare ? (
                    <Line dataKey="compareNet" type="monotone" stroke="var(--color-compareNet)" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />
                ) : null}
                <Line dataKey="net" type="monotone" stroke="var(--color-net)" strokeWidth={2.5} dot={rows.length <= 2} isAnimationActive={false} />
            </LineChart>
        </ChartContainer>
    );
};

/* ============ Este año contra el anterior ============ */

interface IYearChartProps {
    view: IYearOverYearView;
}

export const YearChart = ({ view }: IYearChartProps) => {
    const config: ChartConfig = {
        net: { label: view.year, color: "var(--adm-local)" },
        previousYearNet: { label: view.previousYear, color: "var(--sky)" },
    };

    return (
        <ChartContainer config={config} className="an-chart" role="img" aria-label={`Ventas por mes de ${view.year} contra ${view.previousYear}`}>
            <BarChart data={view.rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis width={44} tickLine={false} axisLine={false} tickFormatter={formatAxisMoney} />
                <ChartTooltip
                    content={
                        <ChartTooltipContent
                            valueFormatter={(value) => formatUsd(Number(value))}
                            labelFormatter={(_, payload) => {
                                const row = payload[0]?.payload as { month?: string } | undefined;
                                return row?.month ? formatSeriesDate(`${row.month}-01`, "month", true) : null;
                            }}
                        />
                    }
                />
                <Bar dataKey="previousYearNet" fill="var(--color-previousYearNet)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="net" fill="var(--color-net)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
        </ChartContainer>
    );
};

/* ============ Cuándo se vende ============ */

interface IHeatmapProps {
    view: IHeatmapView;
}

/** Venta neta por día de la semana y hora: más oscuro, más venta. Una grilla de celdas, sin deslizar de lado. */
export const Heatmap = ({ view }: IHeatmapProps) => (
    <div className="an-heat" style={{ ["--an-hours" as string]: view.hours.length }} role="img" aria-label="Venta neta por día de la semana y hora">
        <span />
        {view.hours.map((hour) => (
            <span key={hour} className="an-heat__hour">{formatHourShort(hour)}</span>
        ))}
        {view.rows.map((row) => (
            <div className="an-heat__row" key={row.weekday}>
                <span className="an-heat__day">{row.label}</span>
                {row.cells.map((cell) => (
                    <span key={cell.hour} className={`an-heat__cell is-l${cell.level}`} title={getHeatCellLabel(row.weekday, cell)} />
                ))}
            </div>
        ))}
    </div>
);
