import { describe, expect, test } from "vitest";

import type { IAnalyticsResponse } from "@/interfaces";

import exampleRaw from "./analytics-example.json?raw";

import {
    NO_COMPARISON_TEXT,
    buildHeatmap,
    buildProductsCsv,
    completeModifierGroups,
    formatHourLong,
    formatHourShort,
    formatUsd,
    formatUsdChange,
    formatVariation,
    getAnalyticsPath,
    getDefaultAnalyticsFilters,
    getPercentChange,
    getSelectionFromFilters,
    getShares,
    getVariationTone,
    hasMarginCosts,
    getYearCompareActivation,
    getYearOverYearView,
    parseAnalyticsFilters,
    writeAnalyticsFilters,
} from "./analytics";

const TODAY = "2026-12-05";

describe("dinero y porcentajes", () => {
    test("el dinero lleva signo de balboa y dos decimales", () => {
        expect(formatUsd(1048.28)).toBe("$1,048.28");
        expect(formatUsd(0)).toBe("$0.00");
        expect(formatUsd(-22)).toBe("−$22.00");
    });

    test("el cambio en balboas lleva su signo", () => {
        expect(formatUsdChange(66.85)).toBe("+$66.85");
        expect(formatUsdChange(-66.3)).toBe("−$66.30");
        expect(formatUsdChange(0)).toBe("sin cambio");
    });
});

describe("variación contra el período anterior", () => {
    test("sube con +, baja con − y un decimal", () => {
        expect(formatVariation(423.14)).toBe("+423.1 %");
        expect(formatVariation(-2.8)).toBe("−2.8 %");
        expect(getVariationTone(5)).toBe("up");
        expect(getVariationTone(-0.4)).toBe("down");
    });

    test("cero no es ni sube ni baja", () => {
        expect(formatVariation(0)).toBe("sin cambio");
        expect(formatVariation(0.03)).toBe("sin cambio");
        expect(getVariationTone(0.03)).toBe("flat");
    });

    test("null es que no hay datos, nunca 0 ni infinito", () => {
        expect(formatVariation(null)).toBe(NO_COMPARISON_TEXT);
        expect(getVariationTone(null)).toBe("none");
    });

    test("el porcentaje no se inventa sin anterior o con anterior en cero", () => {
        expect(getPercentChange(100, null)).toBeNull();
        expect(getPercentChange(100, 0)).toBeNull();
        expect(getPercentChange(0, 0)).toBe(0);
        expect(getPercentChange(1048.28, 1078.05)).toBe(-2.8);
        expect(getPercentChange(6.76, 6.7)).toBe(0.9);
    });
});

describe("filtros en la dirección", () => {
    test("sin nada en la dirección son los últimos 30 días contra el período anterior", () => {
        const filters = parseAnalyticsFilters(new URLSearchParams(), TODAY);
        expect(filters).toEqual({ from: "2026-11-06", to: TODAY, vs: "previous", channel: "all", category: "all" });
        expect(filters).toEqual(getDefaultAnalyticsFilters(TODAY));
    });

    test("lee todos los filtros", () => {
        const params = new URLSearchParams("s=analitica&from=2026-11-01&to=2026-11-30&vs=month&channel=web&category=abc");
        expect(parseAnalyticsFilters(params, TODAY)).toEqual({ from: "2026-11-01", to: "2026-11-30", vs: "month", channel: "web", category: "abc" });
    });

    test("lo que viene mal vuelve al valor de siempre", () => {
        const params = new URLSearchParams("from=2026-12-10&to=2026-12-01&vs=raro&channel=otro");
        const filters = parseAnalyticsFilters(params, TODAY);
        expect(filters.from).toBe("2026-11-06");
        expect(filters.vs).toBe("previous");
        expect(filters.channel).toBe("all");
    });

    test("no acepta más de 731 días ni días que no han pasado", () => {
        expect(parseAnalyticsFilters(new URLSearchParams("from=2024-01-01&to=2026-12-05"), TODAY).from).toBe("2026-11-06");
        expect(parseAnalyticsFilters(new URLSearchParams("from=2026-12-01&to=2026-12-09"), TODAY).to).toBe(TODAY);
    });

    test("escribe los filtros sin perder la sección y sin canal ni categoría 'todos'", () => {
        const params = writeAnalyticsFilters(new URLSearchParams("s=analitica&channel=web"), {
            from: "2026-11-01",
            to: "2026-11-30",
            vs: "year",
            channel: "all",
            category: "c1",
        });
        expect(params.toString()).toBe("s=analitica&from=2026-11-01&to=2026-11-30&vs=year&category=c1");
    });

    test("arma la ruta del API con todos los filtros", () => {
        expect(getAnalyticsPath({ from: "2026-11-01", to: "2026-11-30", vs: "month", channel: "all", category: "all" })).toBe(
            "/admin/analytics/sales?from=2026-11-01&to=2026-11-30&vs=month&channel=all&category=all"
        );
    });

    test("un rango que es justo un atajo se muestra como atajo", () => {
        expect(getSelectionFromFilters({ from: "2026-11-06", to: TODAY }, TODAY)).toEqual({ kind: "preset", period: "30d" });
        expect(getSelectionFromFilters({ from: "2026-11-02", to: TODAY }, TODAY)).toEqual({ kind: "custom", from: "2026-11-02", to: TODAY });
    });
});

describe("este año contra el anterior", () => {
    const base = { range: { from: "2026-11-01", to: "2026-12-05", days: 35, granularity: "day" as const } };

    test("sin año anterior se suma lo del año en curso", () => {
        const view = getYearOverYearView({
            ...base,
            yearOverYear: [
                { month: "2025-12", net: 0, previousYearNet: null },
                { month: "2026-01", net: 100.5, previousYearNet: null },
                { month: "2026-02", net: 200.25, previousYearNet: null },
            ],
        });
        expect(view.hasPrevious).toBe(false);
        expect(view.previousYear).toBe("2025");
        expect(view.yearToDate).toBe(300.75);
        expect(view.rows[1].label).toBe("ene");
    });

    test("con algún mes del año anterior ya compara", () => {
        const view = getYearOverYearView({ ...base, yearOverYear: [{ month: "2026-01", net: 10, previousYearNet: 8 }] });
        expect(view.hasPrevious).toBe(true);
    });

    test("la comparación se activa cuando el historial cumple un año", () => {
        expect(getYearCompareActivation("2026-01-12")).toBe("enero de 2027");
        expect(getYearCompareActivation(null)).toBeNull();
    });
});

describe("mapa de calor", () => {
    const cells = [
        { weekday: 6, hour: 16, net: 160.5, tickets: 12 },
        { weekday: 1, hour: 8, net: 62.5, tickets: 5 },
        { weekday: 0, hour: 10, net: 40, tickets: 3 },
    ];

    test("va de lunes a domingo y solo con las horas en que se vendió", () => {
        const heatmap = buildHeatmap(cells);
        expect(heatmap.hours[0]).toBe(8);
        expect(heatmap.hours[heatmap.hours.length - 1]).toBe(16);
        expect(heatmap.rows.map((row) => row.label)).toEqual(["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]);
    });

    test("el pico es la celda con más venta y marca el nivel más alto", () => {
        const heatmap = buildHeatmap(cells);
        expect(heatmap.peak?.text).toBe("sábado 4 p. m. · $160.50");
        const saturday = heatmap.rows.find((row) => row.weekday === 6);
        expect(saturday?.cells.find((cell) => cell.hour === 16)?.level).toBe(4);
        expect(saturday?.cells.find((cell) => cell.hour === 9)?.level).toBe(0);
    });

    test("sin ventas no hay grilla", () => {
        expect(buildHeatmap([])).toEqual({ hours: [], rows: [], peak: null });
    });

    test("etiquetas de hora", () => {
        expect(formatHourShort(7)).toBe("7a");
        expect(formatHourShort(12)).toBe("12m");
        expect(formatHourShort(16)).toBe("4p");
        expect(formatHourLong(12)).toBe("12 m.");
    });
});

describe("participación y exportar", () => {
    test("la participación suma sobre el total y sin total es 0", () => {
        expect(getShares([441.63, 379.9, 226.75])).toEqual([42.1, 36.2, 21.6]);
        expect(getShares([0, 0])).toEqual([0, 0]);
    });

    test("el CSV escapa comas y comillas y deja vacío el cambio sin comparación", () => {
        const csv = buildProductsCsv([
            { key: "1", name: 'Café, "grande"', category: "Bebidas", deleted: false, units: 3, net: 12, share: 50, compareNet: null, change: null, trend: [] },
            { key: "x|y", name: "Viejo", category: null, deleted: true, units: 1, net: 4.5, share: 12.34, compareNet: 2, change: -10, trend: [] },
        ]);
        expect(csv).toContain('"Café, ""grande""",Bebidas,3,12.00,50.0,\r\n');
        expect(csv).toContain("Viejo (ya no está en el menú),,1,4.50,12.3,-10.0");
    });

    test("el CSV neutraliza nombres que Excel leeria como formula", () => {
        const csv = buildProductsCsv([
            { key: "1", name: "=HYPERLINK(1)", category: "@Bebidas", deleted: false, units: 1, net: 2, share: 100, compareNet: 4, change: -50, trend: [] },
        ]);
        expect(csv).toContain("'=HYPERLINK(1),'@Bebidas,1,2.00,100.0,-50.0");
    });
});

describe("con un ejemplo real de noviembre", () => {
    const example = JSON.parse(exampleRaw) as IAnalyticsResponse;

    test("la leche suma 100 % con No indicada y los extras no la llevan", () => {
        const completed = completeModifierGroups(example.modifiers);
        const milk = completed.filter((entry) => entry.group === "leche");
        expect(milk[milk.length - 1].option).toBe("No indicada");
        expect(Math.round(milk.reduce((sum, entry) => sum + entry.share, 0))).toBe(100);
        expect(completed.some((entry) => entry.group === "Compota" && entry.option === "No indicada")).toBe(false);
    });

    test("sin costos cargados no hay margen que mostrar", () => {
        expect(hasMarginCosts(example.margins)).toBe(false);
        expect(hasMarginCosts([{ ...example.margins[0], unitCost: 1.1, margin: 70 }])).toBe(true);
    });

    test("el cambio de cada producto coincide con su comparación", () => {
        for (const product of example.products) {
            if (product.compareNet) {
                expect(product.change).toBe(Math.round(((product.net - product.compareNet) / product.compareNet) * 1000) / 10);
            }
        }
        expect(formatVariation(example.products[0].change)).toBe("+11.1 %");
    });
});
