import * as React from "react";
import * as RechartsPrimitive from "recharts";

import { cn } from "@/lib/utils";

// Gráficas de shadcn (Recharts). El tema sale de --color-<clave>, que ChartContainer arma desde la config.

export type ChartConfig = {
    [key: string]: {
        label?: React.ReactNode;
        icon?: React.ComponentType;
        color?: string;
    };
};

interface IChartContextProps {
    config: ChartConfig;
}

const ChartContext = React.createContext<IChartContextProps | null>(null);

const useChart = () => {
    const context = React.useContext(ChartContext);
    if (!context) throw new Error("useChart debe usarse dentro de <ChartContainer />");
    return context;
};

/** Los colores de la config pasan a variables CSS del propio contenedor. */
const ChartStyle = ({ id, config }: { id: string; config: ChartConfig }) => {
    const colored = Object.entries(config).filter(([, item]) => item.color);
    if (!colored.length) return null;

    const rules = colored.map(([key, item]) => `  --color-${key}: ${item.color};`).join(" ");
    return <style>{`[data-chart=${id}] {${rules} }`}</style>;
};

const ChartContainer = ({
    id,
    className,
    children,
    config,
    ...props
}: React.ComponentProps<"div"> & {
    config: ChartConfig;
    children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
}) => {
    const uniqueId = React.useId();
    const chartId = `chart-${id || uniqueId.replace(/:/g, "")}`;

    return (
        <ChartContext.Provider value={{ config }}>
            <div
                data-slot="chart"
                data-chart={chartId}
                className={cn(
                    "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-dot[stroke='#fff']]:stroke-transparent [&_.recharts-layer]:outline-hidden [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border [&_.recharts-radial-bar-background-sector]:fill-muted [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_[stroke='#ccc']]:stroke-border [&_.recharts-sector[stroke='#fff']]:stroke-transparent [&_.recharts-sector]:outline-hidden [&_.recharts-surface]:outline-hidden flex aspect-video justify-center text-xs",
                    className
                )}
                {...props}
            >
                <ChartStyle id={chartId} config={config} />
                <RechartsPrimitive.ResponsiveContainer>{children}</RechartsPrimitive.ResponsiveContainer>
            </div>
        </ChartContext.Provider>
    );
};

const ChartTooltip = RechartsPrimitive.Tooltip;

interface ITooltipItem {
    dataKey?: string | number;
    name?: string | number;
    value?: number | string;
    color?: string;
    payload?: Record<string, unknown>;
}

interface IChartTooltipContentProps {
    active?: boolean;
    payload?: ITooltipItem[];
    label?: React.ReactNode;
    className?: string;
    /** Título del tooltip a partir del punto bajo el cursor (por defecto, la etiqueta del eje). */
    labelFormatter?: (label: React.ReactNode, payload: ITooltipItem[]) => React.ReactNode;
    /** Cómo se escribe el valor de cada serie. */
    valueFormatter?: (value: number | string, item: ITooltipItem) => React.ReactNode;
    hideLabel?: boolean;
}

const ChartTooltipContent = ({ active, payload, label, className, labelFormatter, valueFormatter, hideLabel = false }: IChartTooltipContentProps) => {
    const { config } = useChart();
    if (!active || !payload?.length) return null;

    const title = labelFormatter ? labelFormatter(label, payload) : label;

    return (
        <div className={cn("border-border/50 bg-background grid min-w-[8rem] items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shadow-xl", className)}>
            {!hideLabel && title ? <div className="font-medium">{title}</div> : null}
            <div className="grid gap-1.5">
                {payload.map((item) => {
                    const key = String(item.dataKey ?? item.name ?? "value");
                    const itemConfig = config[key];
                    const indicator = item.color ?? `var(--color-${key})`;
                    if (item.value === undefined || item.value === null) return null;

                    return (
                        <div key={key} className="flex w-full items-center gap-2">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: indicator }} />
                            <span className="text-muted-foreground flex-1">{itemConfig?.label ?? item.name}</span>
                            <span className="text-foreground font-mono font-medium tabular-nums">
                                {valueFormatter ? valueFormatter(item.value, item) : item.value}
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

const ChartLegend = RechartsPrimitive.Legend;

interface IChartLegendContentProps {
    payload?: { value?: string | number; dataKey?: string | number; color?: string }[];
    className?: string;
}

const ChartLegendContent = ({ payload, className }: IChartLegendContentProps) => {
    const { config } = useChart();
    if (!payload?.length) return null;

    return (
        <div className={cn("flex flex-wrap items-center justify-center gap-4 pt-3", className)}>
            {payload.map((item) => {
                const key = String(item.dataKey ?? item.value ?? "value");
                return (
                    <div key={key} className="flex items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: item.color }} />
                        {config[key]?.label ?? item.value}
                    </div>
                );
            })}
        </div>
    );
};

export { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent, ChartStyle };
