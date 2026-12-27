import { getAdminAuthHeaders } from "./admin-headers";
import { formatUsd } from "./analytics";
import { httpGet } from "./getHttp";

/* ============ Préstamo de Chunky (PayAdmin) ============
   Copia a mano del contrato v1 de PayAdmin (chunky-api/src/modules/loan/loan.client.ts).
   Todo en centavos de dólar. PayAdmin calcula; aquí solo se muestra y se suma lo que llega. */

/** Entero en centavos de dólar. */
export type Cents = number;
/** AAAA-MM-DD en Panamá: un día, no un instante. */
export type CivilDate = string;
/** AAAA-MM. */
export type Period = string;

export interface ILoanReceipt {
    date: CivilDate;
    period: Period;
    amount: Cents;
}

export interface ILoanBankPayment {
    date: CivilDate;
    period: Period;
    amount: Cents;
    principal: Cents;
    interest: Cents;
    feci: Cents;
    other: Cents;
}

export interface ILoanInstallment {
    period: Period;
    half: 1 | 2;
    expected: Cents;
    received: Cents;
    pending: Cents;
}

/** Historia desde el desembolso original. PayAdmin la manda desde su PR #3; antes no viene. */
export interface ILoanLifetime {
    originDate: CivilDate;
    originalPrincipal: Cents;
    consolidation: { date: CivilDate; openingPrincipal: Cents };
    /** Del mes más antiguo al más reciente. Solo el monto: sin desglose entre capital y cargos. */
    historicalPayments: { period: Period; amount: Cents }[];
    paidBeforeConsolidation: Cents;
    paidSinceConsolidation: Cents;
    /** Lo efectivamente pagado al banco en los dos tramos. Lo calcula PayAdmin. */
    totalPaid: Cents;
}

export interface IChunkyLoan {
    asOf: CivilDate;
    currency: "USD";
    unit: "cents";
    terms: {
        initialPrincipal: Cents;
        monthlyPayment: Cents;
        /** Fracción anual en texto: "0.095" es 9.5 %. */
        annualInterest: string;
        annualFeci: string;
        deadline: CivilDate;
    };
    balance: {
        principal: Cents;
        principalPaid: Cents;
        pendingInterest: Cents;
        pendingFeci: Cents;
        pendingOther: Cents;
        total: Cents;
    };
    reimbursementsPending: Cents;
    lastReceipt: ILoanReceipt | null;
    lastBankPayment: ILoanBankPayment | null;
    /** Del más reciente al más antiguo. */
    receipts: ILoanReceipt[];
    bankPayments: ILoanBankPayment[];
    installments: ILoanInstallment[];
    /** Puede faltar mientras PayAdmin se despliega: entonces se ve solo desde la consolidación. */
    lifetime?: ILoanLifetime;
}

/** Solo admin. Un 503 significa "Préstamo no disponible": nunca se reemplaza por ceros. */
export const fetchAdminLoan = (token: string, signal?: AbortSignal) =>
    httpGet<IChunkyLoan>("/admin/loan", { signal, headers: getAdminAuthHeaders(token) });

/* ============ Formato ============ */

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Centavos escritos como el resto del dinero del tablero: "$6,956.50". */
export const formatCents = (value: Cents) => formatUsd(value / 100);

/** "16 oct 2026". Se arma del texto para que el día no se corra con la zona horaria. */
export const formatCivilDate = (value: CivilDate) => {
    const [year, month, day] = value.split("-").map(Number);
    return `${day} ${MONTHS[month - 1]} ${year}`;
};

/** "oct 2026". */
export const formatPeriod = (value: Period) => {
    const [year, month] = value.split("-").map(Number);
    return `${MONTHS[month - 1]} ${year}`;
};

/** "Oct 2026": el mes con mayúscula para encabezar una fila. */
export const formatPeriodTitle = (value: Period) => {
    const text = formatPeriod(value);
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

/** "Oct 2026 · 1.ª quincena". */
export const formatInstallment = ({ period, half }: Pick<ILoanInstallment, "period" | "half">) => {
    return `${formatPeriodTitle(period)} · ${half === 1 ? "1.ª" : "2.ª"} quincena`;
};

/** "9.50 %" a partir de "0.095". Se redondea solo para mostrar. */
export const formatRate = (value: string) => `${(Number(value) * 100).toFixed(2)} %`;

/** Meses completos entre dos fechas civiles (el día del mes cuenta). */
export const getMonthsBetween = (from: CivilDate, to: CivilDate) => {
    const [fromYear, fromMonth, fromDay] = from.split("-").map(Number);
    const [toYear, toMonth, toDay] = to.split("-").map(Number);
    const months = (toYear - fromYear) * 12 + (toMonth - fromMonth) - (toDay < fromDay ? 1 : 0);
    return Math.max(0, months);
};

/** "4 años y 8 meses", "8 meses", "1 año". */
export const formatMonths = (months: number) => {
    const years = Math.floor(months / 12);
    const rest = months % 12;
    const yearsText = years > 0 ? `${years} ${years === 1 ? "año" : "años"}` : "";
    const monthsText = rest > 0 ? `${rest} ${rest === 1 ? "mes" : "meses"}` : "";
    return [yearsText, monthsText].filter(Boolean).join(" y ") || "menos de un mes";
};

/* ============ Sumas de lo que entrega PayAdmin ============ */

export interface ILoanPaidTotals {
    /** Lo aplicado al préstamo desde la consolidación, por concepto. */
    amount: Cents;
    principal: Cents;
    interest: Cents;
    feci: Cents;
    other: Cents;
    /** Cuántos abonos se sumaron. */
    payments: number;
}

/**
 * Total pagado al banco desde la consolidación, sumando los abonos de PayAdmin. No calcula
 * intereses: solo junta los montos que ya vienen repartidos en cada abono.
 */
export const getLoanPaidTotals = (payments: ILoanBankPayment[]): ILoanPaidTotals =>
    payments.reduce<ILoanPaidTotals>(
        (totals, payment) => ({
            amount: totals.amount + payment.amount,
            principal: totals.principal + payment.principal,
            interest: totals.interest + payment.interest,
            feci: totals.feci + payment.feci,
            other: totals.other + payment.other,
            payments: totals.payments + 1,
        }),
        { amount: 0, principal: 0, interest: 0, feci: 0, other: 0, payments: 0 }
    );

/** Total que Chunky ha transferido desde la consolidación. */
export const getLoanReceivedTotal = (receipts: ILoanReceipt[]) => receipts.reduce((sum, receipt) => sum + receipt.amount, 0);

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Avance del préstamo con el banco: qué parte del capital inicial ya se pagó (0 a 1). El banco cobra
 * siempre, por descuento directo al salario de quien tiene el préstamo: no depende de Chunky.
 */
export const getLoanPaidShare = (loan: IChunkyLoan) =>
    loan.terms.initialPrincipal > 0 ? clamp(loan.balance.principalPaid / loan.terms.initialPrincipal) : 0;

export interface ILoanCapitalProgress {
    /** Capital ya pagado en el tramo medido. */
    paid: Cents;
    /** Capital con el que empezó el tramo. */
    base: Cents;
    share: number;
    /** true: desde el desembolso original; false: solo desde la consolidación. */
    fromOrigin: boolean;
}

/**
 * Capital pagado del préstamo. Con lifetime se mide desde el desembolso original: capital original
 * menos el capital que queda hoy (ambos de PayAdmin). Sin lifetime, solo desde la consolidación.
 */
export const getLoanCapitalProgress = (loan: IChunkyLoan): ILoanCapitalProgress => {
    if (!loan.lifetime) {
        return { paid: loan.balance.principalPaid, base: loan.terms.initialPrincipal, share: getLoanPaidShare(loan), fromOrigin: false };
    }
    const base = loan.lifetime.originalPrincipal;
    const paid = Math.max(0, base - loan.balance.principal);
    return { paid, base, share: base > 0 ? clamp(paid / base) : 0, fromOrigin: true };
};

export interface IReimbursementStatus {
    /** Lo descontado a esa persona en el tramo medido: lo que Chunky le debe cubrir. */
    expected: Cents;
    /** Lo que Chunky ya le cubrió. */
    received: Cents;
    /** Lo que falta transferir (el total de PayAdmin, no una resta nuestra). */
    pending: Cents;
    /** 0 a 1: parte cubierta. 1 si no hay nada descontado. */
    share: number;
    /** Quincenas confirmadas y cuántas tienen saldo. */
    installments: number;
    withBalance: number;
    /** true: desde el desembolso original, dando por cubierto todo salvo lo pendiente. */
    fromOrigin: boolean;
}

/**
 * El reembolso va aparte del préstamo: Chunky le devuelve a esa persona lo que le descontaron. No
 * cambia la deuda con el banco.
 * Con lifetime: lo descontado es todo lo pagado al banco desde el inicio y se da por cubierto todo
 * salvo lo que PayAdmin marca pendiente (decisión del dueño, 2026-12-11: lo anterior a las quincenas
 * pendientes ya se reembolsó aunque PayAdmin no tenga esas transferencias). Sin lifetime, por quincena.
 */
export const getReimbursementStatus = (loan: IChunkyLoan): IReimbursementStatus => {
    const installments = loan.installments.length;
    const withBalance = loan.installments.filter((entry) => entry.pending > 0).length;
    const pending = loan.reimbursementsPending;
    if (loan.lifetime) {
        const expected = loan.lifetime.totalPaid;
        const received = Math.max(0, expected - pending);
        return { expected, received, pending, share: expected > 0 ? clamp(received / expected) : 1, installments, withBalance, fromOrigin: true };
    }
    const expected = loan.installments.reduce((sum, entry) => sum + entry.expected, 0);
    const received = loan.installments.reduce((sum, entry) => sum + entry.received, 0);
    return { expected, received, pending, share: expected > 0 ? clamp(received / expected) : 1, installments, withBalance, fromOrigin: false };
};

/** Una fila del historial de abonos: hitos, cuotas mensuales antiguas y abonos con desglose. */
export type LoanTimelineEntry =
    | { kind: "desembolso"; date: CivilDate; amount: Cents }
    | { kind: "cuota"; period: Period; amount: Cents }
    | { kind: "consolidacion"; date: CivilDate; principal: Cents }
    | { kind: "abono"; payment: ILoanBankPayment };

/**
 * Un solo historial, del más reciente al más antiguo: abonos desde la consolidación, el hito de la
 * consolidación, las cuotas mensuales del préstamo original y el desembolso. Sin lifetime, solo los abonos.
 */
export const getLoanTimeline = (loan: IChunkyLoan): LoanTimelineEntry[] => {
    const payments = loan.bankPayments.map((payment): LoanTimelineEntry => ({ kind: "abono", payment }));
    if (!loan.lifetime) return payments;
    const { lifetime } = loan;
    const before: LoanTimelineEntry[] = [
        { kind: "desembolso", date: lifetime.originDate, amount: lifetime.originalPrincipal },
        ...lifetime.historicalPayments.map((entry): LoanTimelineEntry => ({ kind: "cuota", period: entry.period, amount: entry.amount })),
        { kind: "consolidacion", date: lifetime.consolidation.date, principal: lifetime.consolidation.openingPrincipal },
    ];
    return [...payments, ...before.reverse()];
};

/* ============ Cocina, para el Resumen ============ */

export type KitchenSummaryStep = "por-confirmar" | "nuevo" | "preparando" | "listo" | "en-camino";

export interface IKitchenSummary {
    counts: { awaiting: number; new: number; preparing: number; ready: number; out: number };
    orders: {
        id: string;
        code: string | null;
        customerName: string;
        channel: "web" | "mesa";
        isDelivery: boolean;
        lines: { name: string; quantity: number; removedQuantity?: number }[];
        step: KitchenSummaryStep;
        since: string;
    }[];
    serverTime: string;
}

export const fetchKitchenSummary = (token: string, signal?: AbortSignal) =>
    httpGet<IKitchenSummary>("/admin/kitchen-summary", { signal, headers: getAdminAuthHeaders(token) });
