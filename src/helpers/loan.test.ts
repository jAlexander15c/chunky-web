import { describe, expect, it } from "vitest";

import {
    formatCents,
    formatCivilDate,
    formatInstallment,
    formatMonths,
    formatPeriod,
    formatRate,
    getLoanPaidTotals,
    getLoanReceivedTotal,
    getLoanPaidShare,
    getReimbursementStatus,
    getMonthsBetween,
    getLoanTimeline,
    formatPeriodTitle,
    getLoanCapitalProgress,
} from "./loan";
import type { IChunkyLoan } from "./loan";

/** El ejemplo de respuesta 200 del contrato de PayAdmin. */
const LOAN: IChunkyLoan = {
    asOf: "2026-10-16",
    currency: "USD",
    unit: "cents",
    terms: { initialPrincipal: 695649, monthlyPayment: 17124, annualInterest: "0.095", annualFeci: "0.01", deadline: "2031-06-02" },
    balance: { principal: 695649, principalPaid: 0, pendingInterest: 0, pendingFeci: 1, pendingOther: 0, total: 695650 },
    reimbursementsPending: 4562,
    lastReceipt: { date: "2026-10-16", period: "2026-10", amount: 4000 },
    lastBankPayment: { date: "2026-10-15", period: "2026-10", amount: 6086, principal: 0, interest: 5507, feci: 579, other: 0 },
    receipts: [{ date: "2026-10-16", period: "2026-10", amount: 4000 }],
    bankPayments: [{ date: "2026-10-15", period: "2026-10", amount: 6086, principal: 0, interest: 5507, feci: 579, other: 0 }],
    installments: [{ period: "2026-10", half: 1, expected: 8562, received: 4000, pending: 4562 }],
};

describe("formato del préstamo", () => {
    it("pasa centavos a balboas sin perder centavos", () => {
        expect(formatCents(695650)).toBe("B/. 6,956.50");
        expect(formatCents(1)).toBe("B/. 0.01");
        expect(formatCents(0)).toBe("B/. 0.00");
    });

    it("conserva el día de una fecha civil, sin zona horaria", () => {
        // new Date("2026-10-01") en Panamá daría 30 de septiembre
        expect(formatCivilDate("2026-10-01")).toBe("1 oct 2026");
        expect(formatCivilDate("2031-06-02")).toBe("2 jun 2031");
        expect(formatPeriod("2026-12")).toBe("dic 2026");
    });

    it("nombra la quincena y la tasa", () => {
        expect(formatInstallment({ period: "2026-10", half: 1 })).toBe("Oct 2026 · 1.ª quincena");
        expect(formatInstallment({ period: "2026-09", half: 2 })).toBe("Sep 2026 · 2.ª quincena");
        expect(formatRate("0.095")).toBe("9.50 %");
        expect(formatRate("0.01")).toBe("1.00 %");
    });

    it("cuenta meses completos y los dice en palabras", () => {
        expect(getMonthsBetween("2026-10-16", "2031-06-02")).toBe(55);
        expect(getMonthsBetween("2026-10-01", "2026-10-31")).toBe(0);
        expect(getMonthsBetween("2031-07-01", "2031-06-02")).toBe(0);
        expect(formatMonths(56)).toBe("4 años y 8 meses");
        expect(formatMonths(12)).toBe("1 año");
        expect(formatMonths(1)).toBe("1 mes");
        expect(formatMonths(0)).toBe("menos de un mes");
    });
});

describe("sumas de lo que entrega PayAdmin", () => {
    it("junta los abonos por concepto", () => {
        const totals = getLoanPaidTotals([
            ...LOAN.bankPayments,
            { date: "2026-09-30", period: "2026-09", amount: 8562, principal: 2500, interest: 5500, feci: 560, other: 2 },
        ]);
        expect(totals).toEqual({ amount: 14648, principal: 2500, interest: 11007, feci: 1139, other: 2, payments: 2 });
    });

    it("sin abonos todo queda en cero, que es un dato válido", () => {
        expect(getLoanPaidTotals([])).toEqual({ amount: 0, principal: 0, interest: 0, feci: 0, other: 0, payments: 0 });
        expect(getLoanReceivedTotal([])).toBe(0);
    });

    it("suma lo transferido por Chunky", () => {
        expect(getLoanReceivedTotal([...LOAN.receipts, { date: "2026-10-01", period: "2026-09", amount: 8562 }])).toBe(12562);
    });
});

describe("préstamo y reembolso, por separado", () => {
    it("el avance del préstamo es solo el capital pagado al banco", () => {
        expect(getLoanPaidShare({ ...LOAN, balance: { ...LOAN.balance, principalPaid: 69565 } })).toBeCloseTo(0.1);
        expect(getLoanPaidShare(LOAN)).toBe(0);
        expect(getLoanPaidShare({ ...LOAN, balance: { ...LOAN.balance, principalPaid: 999999999 } })).toBe(1);
    });

    it("el reembolso compara lo descontado con lo que Chunky transfirió", () => {
        const status = getReimbursementStatus({
            ...LOAN,
            reimbursementsPending: 4562,
            installments: [
                { period: "2026-11", half: 1, expected: 8562, received: 4000, pending: 4562 },
                { period: "2026-10", half: 2, expected: 8562, received: 8562, pending: 0 },
            ],
        });
        expect(status).toEqual({ expected: 17124, received: 12562, pending: 4562, share: 12562 / 17124, installments: 2, withBalance: 1, fromOrigin: false });
    });

    it("sin quincenas confirmadas no hay nada que reembolsar", () => {
        expect(getReimbursementStatus({ ...LOAN, reimbursementsPending: 0, installments: [] })).toEqual({
            expected: 0, received: 0, pending: 0, share: 1, installments: 0, withBalance: 0, fromOrigin: false,
        });
    });
});

describe("historial desde el inicio", () => {
    const LIFETIME = {
        originDate: "2025-11-19",
        originalPrincipal: 780000,
        consolidation: { date: "2026-09-07", openingPrincipal: 695649 },
        historicalPayments: [
            { period: "2025-11", amount: 5742 },
            { period: "2026-01", amount: 0 },
            { period: "2026-09", amount: 17124 },
        ],
        paidBeforeConsolidation: 22866,
        paidSinceConsolidation: 6086,
        totalPaid: 28952,
    };

    it("sin lifetime son solo los abonos, en el orden de PayAdmin", () => {
        const timeline = getLoanTimeline(LOAN);
        expect(timeline.every((entry) => entry.kind === "abono")).toBe(true);
        expect(timeline).toHaveLength(LOAN.bankPayments.length);
    });

    it("con lifetime: abonos recientes, el hito, las cuotas de la más nueva a la más vieja y el desembolso al final", () => {
        const timeline = getLoanTimeline({ ...LOAN, lifetime: LIFETIME });
        const labels = timeline.map((entry) => (entry.kind === "cuota" ? entry.period : entry.kind));
        expect(labels).toEqual([
            ...LOAN.bankPayments.map(() => "abono"),
            "consolidacion",
            "2026-09",
            "2026-01",
            "2025-11",
            "desembolso",
        ]);
        expect(timeline.at(-1)).toEqual({ kind: "desembolso", date: "2025-11-19", amount: 780000 });
    });

    it("un mes sin abono sigue siendo una fila (el cero es un dato)", () => {
        const timeline = getLoanTimeline({ ...LOAN, lifetime: LIFETIME });
        expect(timeline).toContainEqual({ kind: "cuota", period: "2026-01", amount: 0 });
        expect(formatPeriodTitle("2026-01")).toBe("Ene 2026");
    });
});

describe("desde el inicio, con las cifras reales del 11 dic 2026", () => {
    const REAL: IChunkyLoan = {
        ...LOAN,
        balance: { ...LOAN.balance, principal: 673478, principalPaid: 22171, pendingInterest: 0, pendingFeci: 0, pendingOther: 0, total: 673478 },
        reimbursementsPending: 34248,
        installments: [
            { period: "2026-11", half: 2, expected: 8562, received: 0, pending: 8562 },
            { period: "2026-11", half: 1, expected: 8562, received: 0, pending: 8562 },
            { period: "2026-10", half: 2, expected: 8562, received: 0, pending: 8562 },
            { period: "2026-10", half: 1, expected: 8562, received: 0, pending: 8562 },
        ],
        lifetime: {
            originDate: "2025-11-19",
            originalPrincipal: 780000,
            consolidation: { date: "2026-09-07", openingPrincipal: 695649 },
            historicalPayments: [],
            paidBeforeConsolidation: 151296,
            paidSinceConsolidation: 34248,
            totalPaid: 185544,
        },
    };

    it("el capital pagado se mide desde el desembolso: 7,800.00 − 6,734.78", () => {
        const progress = getLoanCapitalProgress(REAL);
        expect(progress).toMatchObject({ paid: 106522, base: 780000, fromOrigin: true });
        expect(progress.share).toBeCloseTo(0.1366, 3);
    });

    it("sin lifetime sigue midiendo desde la consolidación (el 3 %)", () => {
        const progress = getLoanCapitalProgress({ ...REAL, lifetime: undefined });
        expect(progress).toMatchObject({ paid: 22171, base: 695649, fromOrigin: false });
        expect(progress.share).toBeCloseTo(0.0319, 3);
    });

    it("el reembolso da por cubierto todo salvo las 4 quincenas pendientes", () => {
        const status = getReimbursementStatus(REAL);
        expect(status).toMatchObject({ expected: 185544, received: 151296, pending: 34248, withBalance: 4, fromOrigin: true });
        expect(status.share).toBeCloseTo(0.8154, 3);
    });
});
