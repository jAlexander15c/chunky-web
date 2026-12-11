import { useState } from "react";

import { FullSheet } from "@/components";
import {
    formatCents,
    formatCivilDate,
    formatInstallment,
    formatMonths,
    formatPeriod,
    formatPeriodTitle,
    formatRate,
    getLoanPaidTotals,
    getLoanCapitalProgress,
    getLoanPaidShare,
    getLoanReceivedTotal,
    getLoanTimeline,
    getMonthsBetween,
    getReimbursementStatus,
} from "@/helpers";
import type { IChunkyLoan, ILoanBankPayment, LoanTimelineEntry } from "@/helpers";

import "./loan.css";

/** null mientras carga; "error" si PayAdmin no respondió: nunca se muestran ceros en su lugar. */
export type LoanState = IChunkyLoan | "error" | null;

type LoanTab = "quincenas" | "transferencias" | "abonos";

const TABS: { id: LoanTab; label: string }[] = [
    { id: "quincenas", label: "Quincenas" },
    { id: "transferencias", label: "Transferencias" },
    { id: "abonos", label: "Abonos" },
];

const NO_RECORD = "Sin registro";

const toPercent = (value: number) => `${Math.round(Math.min(1, Math.max(0, value)) * 100)} %`;

/** Ancho para CSS: "73%" sin espacio (con espacio el navegador ignora el valor). */
const toWidth = (value: number) => `${(Math.min(1, Math.max(0, value)) * 100).toFixed(1)}%`;

/** Un dato del préstamo: etiqueta, cifra y una nota opcional debajo. */
const LoanFact = ({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "warn" | "muted" }) => (
    <div className="loan-fact">
        <span className="loan-fact__label">{label}</span>
        <b className={`loan-fact__value ops-num${tone ? ` is-${tone}` : ""}`}>{value}</b>
        {note ? <span className="loan-fact__note">{note}</span> : null}
    </div>
);

/** Capital, interés, FECI y otros de un abono (o de la suma de todos). */
const PaymentSplit = ({ payment }: { payment: Pick<ILoanBankPayment, "principal" | "interest" | "feci" | "other"> }) => (
    <dl className="loan-split">
        <div><dt>Capital</dt><dd className="ops-num">{formatCents(payment.principal)}</dd></div>
        <div><dt>Interés</dt><dd className="ops-num">{formatCents(payment.interest)}</dd></div>
        <div><dt>FECI</dt><dd className="ops-num">{formatCents(payment.feci)}</dd></div>
        <div><dt>Otros</dt><dd className="ops-num">{formatCents(payment.other)}</dd></div>
    </dl>
);

/** Una fila del historial de abonos. Los hitos usan la misma fila, solo marcada. */
const TimelineRow = ({ entry }: { entry: LoanTimelineEntry }) => {
    if (entry.kind === "abono") {
        return (
            <li className="loan-item">
                <div className="loan-item__top">
                    <span>
                        <b>{formatCivilDate(entry.payment.date)}</b>
                        <small>Para {formatPeriod(entry.payment.period)}</small>
                    </span>
                    <b className="ops-num">{formatCents(entry.payment.amount)}</b>
                </div>
                <PaymentSplit payment={entry.payment} />
            </li>
        );
    }
    if (entry.kind === "cuota") {
        return (
            <li className="loan-item loan-item--row">
                <b>{formatPeriodTitle(entry.period)}</b>
                <b className="ops-num">{formatCents(entry.amount)}</b>
            </li>
        );
    }
    const isOrigin = entry.kind === "desembolso";
    return (
        <li className="loan-item loan-item--row loan-item--milestone">
            <span>
                <b>{isOrigin ? "Desembolso" : "Consolidación"}</b>
                <small>{formatCivilDate(entry.date)}</small>
            </span>
            <b className="ops-num">{isOrigin ? formatCents(entry.amount) : `Saldo ${formatCents(entry.principal)}`}</b>
        </li>
    );
};

/* ============ Hoja con todo el detalle ============ */

const LoanSheet = ({ loan, onClose }: { loan: IChunkyLoan; onClose: () => void }) => {
    const [tab, setTab] = useState<LoanTab>("quincenas");
    const paid = getLoanPaidTotals(loan.bankPayments);
    const received = getLoanReceivedTotal(loan.receipts);
    const { lifetime } = loan;
    const timeline = getLoanTimeline(loan);

    return (
        <FullSheet title="Préstamo de Chunky" onClose={onClose}>
            {() => (
                <div className="loan-sheet">
                    <p className="loan-asof">Corte del {formatCivilDate(loan.asOf)} · lo calcula PayAdmin</p>

                    <section className="loan-box">
                        <h4>Hoy se debe</h4>
                        <div className="loan-facts">
                            <LoanFact label="Saldo del préstamo" value={formatCents(loan.balance.total)} />
                            <LoanFact label="Capital pendiente" value={formatCents(loan.balance.principal)} />
                            <LoanFact label="Interés pendiente" value={formatCents(loan.balance.pendingInterest)} />
                            <LoanFact label="FECI pendiente" value={formatCents(loan.balance.pendingFeci)} />
                            <LoanFact label="Otros cargos pendientes" value={formatCents(loan.balance.pendingOther)} />
                            <LoanFact label="Pendiente de transferir" value={formatCents(loan.reimbursementsPending)} tone={loan.reimbursementsPending > 0 ? "warn" : undefined} note="Va aparte de la deuda con el banco" />
                        </div>
                    </section>

                    <section className="loan-box">
                        <h4>{lifetime ? "Pagado desde el inicio" : "Pagado desde la consolidación"}</h4>
                        <div className="loan-facts">
                            {lifetime ? (
                                <>
                                    <LoanFact label="Pagado al banco" value={formatCents(lifetime.totalPaid)} note={`Desde el ${formatCivilDate(lifetime.originDate)}`} />
                                    <LoanFact label="Antes de la consolidación" value={formatCents(lifetime.paidBeforeConsolidation)} note={`${lifetime.historicalPayments.length} meses · sin desglose`} />
                                    <LoanFact label="Desde la consolidación" value={formatCents(lifetime.paidSinceConsolidation)} note={`${paid.payments} ${paid.payments === 1 ? "abono" : "abonos"}`} />
                                </>
                            ) : (
                                <LoanFact label="Abonado al banco" value={formatCents(paid.amount)} note={`${paid.payments} ${paid.payments === 1 ? "abono" : "abonos"}`} />
                            )}
                            {lifetime ? (
                                <LoanFact
                                    label="Reembolsado por Chunky"
                                    value={formatCents(Math.max(0, lifetime.totalPaid - loan.reimbursementsPending))}
                                    note={`Todo menos lo pendiente · ${loan.receipts.length} ${loan.receipts.length === 1 ? "transferencia registrada" : "transferencias registradas"} en PayAdmin (${formatCents(received)})`}
                                />
                            ) : (
                                <LoanFact label="Transferido por Chunky" value={formatCents(received)} note={`${loan.receipts.length} ${loan.receipts.length === 1 ? "transferencia" : "transferencias"}`} />
                            )}
                            {lifetime ? (
                                <LoanFact
                                    label="Capital pagado desde el inicio"
                                    value={formatCents(Math.max(0, lifetime.originalPrincipal - loan.balance.principal))}
                                    note={`de ${formatCents(lifetime.originalPrincipal)} · quedan ${formatCents(loan.balance.principal)}`}
                                />
                            ) : null}
                            <LoanFact label="Capital amortizado desde la consolidación" value={formatCents(loan.balance.principalPaid)} note={`de ${formatCents(loan.terms.initialPrincipal)}`} />
                        </div>
                        <p className="loan-box__sub">Lo abonado desde la consolidación, por concepto</p>
                        <PaymentSplit payment={paid} />
                    </section>

                    <section className="loan-box">
                        <h4>Condiciones</h4>
                        <div className="loan-facts">
                            {lifetime ? (
                                <LoanFact label="Desembolso original" value={formatCents(lifetime.originalPrincipal)} note={formatCivilDate(lifetime.originDate)} />
                            ) : null}
                            <LoanFact
                                label={lifetime ? "Capital al consolidar" : "Capital inicial"}
                                value={formatCents(loan.terms.initialPrincipal)}
                                note={lifetime ? formatCivilDate(lifetime.consolidation.date) : undefined}
                            />
                            <LoanFact label="Cuota mensual" value={formatCents(loan.terms.monthlyPayment)} />
                            <LoanFact label="Interés anual" value={formatRate(loan.terms.annualInterest)} />
                            <LoanFact label="FECI anual" value={formatRate(loan.terms.annualFeci)} />
                            <LoanFact label="Fecha límite" value={formatCivilDate(loan.terms.deadline)} />
                        </div>
                    </section>

                    <div className="adm-chips loan-tabs" role="group" aria-label="Movimientos del préstamo">
                        {TABS.map((entry) => (
                            <button
                                key={entry.id}
                                type="button"
                                aria-pressed={tab === entry.id}
                                className="adm-chip"
                                onClick={() => setTab(entry.id)}
                            >
                                {entry.label}
                            </button>
                        ))}
                    </div>

                    {tab === "quincenas" ? (
                        loan.installments.length === 0 ? (
                            <p className="adm-empty">Todavía no hay quincenas confirmadas.</p>
                        ) : (
                            <ul className="loan-list">
                                {loan.installments.map((entry) => (
                                    <li key={`${entry.period}-${entry.half}`} className="loan-item">
                                        <div className="loan-item__top">
                                            <b>{formatInstallment(entry)}</b>
                                            <span className={`adm-attention__tag ${entry.pending > 0 ? (entry.received > 0 ? "is-warn" : "is-crit") : "is-good"}`}>
                                                {entry.pending > 0 ? (entry.received > 0 ? "Parcial" : "Sin pagar") : "Completa"}
                                            </span>
                                        </div>
                                        <dl className="loan-split loan-split--3">
                                            <div><dt>Esperado</dt><dd className="ops-num">{formatCents(entry.expected)}</dd></div>
                                            <div><dt>Recibido</dt><dd className="ops-num">{formatCents(entry.received)}</dd></div>
                                            <div><dt>Pendiente</dt><dd className={`ops-num${entry.pending > 0 ? " is-warn" : ""}`}>{formatCents(entry.pending)}</dd></div>
                                        </dl>
                                        <span className="loan-meter" aria-hidden="true">
                                            <i style={{ width: toWidth(entry.expected > 0 ? entry.received / entry.expected : 1) }} />
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )
                    ) : null}

                    {tab === "transferencias" ? (
                        loan.receipts.length === 0 ? (
                            <p className="adm-empty">Chunky todavía no tiene transferencias registradas.</p>
                        ) : (
                            <ul className="loan-list">
                                {loan.receipts.map((entry, index) => (
                                    <li key={`${entry.date}-${index}`} className="loan-item loan-item--row">
                                        <span>
                                            <b>{formatCivilDate(entry.date)}</b>
                                            <small>Para {formatPeriod(entry.period)}</small>
                                        </span>
                                        <b className="ops-num">{formatCents(entry.amount)}</b>
                                    </li>
                                ))}
                            </ul>
                        )
                    ) : null}

                    {tab === "abonos" ? (
                        timeline.length === 0 ? (
                            <p className="adm-empty">Todavía no hay abonos aplicados al préstamo.</p>
                        ) : (
                            <ul className="loan-list">
                                {timeline.map((entry, index) => (
                                    <TimelineRow key={`${entry.kind}-${index}`} entry={entry} />
                                ))}
                            </ul>
                        )
                    ) : null}
                </div>
            )}
        </FullSheet>
    );
};

/* ============ Tarjeta del Resumen ============ */

export const LoanCard = ({ loan, onRetry }: { loan: LoanState; onRetry: () => void }) => {
    const [isSheetOpen, setIsSheetOpen] = useState(false);

    if (loan === null) {
        return (
            <section className="adm-card loan-card" aria-busy="true">
                <div className="adm-skeleton adm-skeleton--list" aria-hidden="true" />
            </section>
        );
    }

    if (loan === "error") {
        return (
            <section className="adm-card loan-card">
                <div className="loan-unavailable">
                    <span className="loan-unavailable__icon" aria-hidden="true">!</span>
                    <div>
                        <b>Préstamo no disponible</b>
                        <span>No pudimos consultar PayAdmin. Las cifras no se muestran para no confundir.</span>
                    </div>
                </div>
                <button type="button" className="adm-btn adm-btn--sm loan-retry" onClick={onRetry}>Reintentar</button>
            </section>
        );
    }

    const capital = getLoanCapitalProgress(loan);
    const reimbursement = getReimbursementStatus(loan);
    const monthsLeft = getMonthsBetween(loan.asOf, loan.terms.deadline);
    const pendingCharges = loan.balance.pendingInterest + loan.balance.pendingFeci + loan.balance.pendingOther;

    return (
        <section className="adm-card loan-card">
            <div className="loan-card__grid">
                <div>
                    <div className="loan-card__totals">
                        <div>
                            <span className="adm-tile__label">{loan.lifetime ? "Saldo actual" : "Saldo del préstamo"}</span>
                            <b className="loan-card__total ops-num">{formatCents(loan.balance.total)}</b>
                            <span className="loan-card__note">
                                Capital {formatCents(loan.balance.principal)} + cargos pendientes {formatCents(pendingCharges)}
                            </span>
                        </div>
                        {loan.lifetime ? (
                            <div>
                                <span className="adm-tile__label">Pagado desde el inicio</span>
                                <b className="loan-card__total loan-card__total--paid ops-num">{formatCents(loan.lifetime.totalPaid)}</b>
                                <span className="loan-card__note">Desde el {formatCivilDate(loan.lifetime.originDate)}</span>
                            </div>
                        ) : null}
                    </div>

                    <div className="loan-progress">
                        <span className="loan-progress__track" role="img" aria-label={`Capital pagado: ${toPercent(capital.share)}`}>
                            <i className="is-paid" style={{ width: toWidth(capital.share) }} />
                        </span>
                        <span className="loan-progress__meta">
                            <span>
                                Capital pagado {capital.fromOrigin ? "desde el inicio" : "desde la consolidación"}: {formatCents(capital.paid)} de {formatCents(capital.base)}
                            </span>
                            <span className="ops-num">{toPercent(capital.share)}</span>
                        </span>
                        {capital.fromOrigin ? (
                            <span className="loan-progress__meta">
                                <span>Desde la consolidación: {formatCents(loan.balance.principalPaid)} de {formatCents(loan.terms.initialPrincipal)}</span>
                                <span className="ops-num">{toPercent(getLoanPaidShare(loan))}</span>
                            </span>
                        ) : null}
                        <span className="loan-progress__meta">
                            <span>Se paga por descuento directo · hasta el {formatCivilDate(loan.terms.deadline)}</span>
                            <span>quedan {formatMonths(monthsLeft)}</span>
                        </span>
                    </div>

                    <div className="loan-reimb">
                        <span className="loan-reimb__head">
                            <b>Reembolso de Chunky</b>
                            <span className="ops-num">{toPercent(reimbursement.share)} cubierto</span>
                        </span>
                        <span className="loan-progress__track loan-progress__track--sm" role="img" aria-label={`Reembolsado: ${toPercent(reimbursement.share)}`}>
                            <i className="is-reimbursed" style={{ width: toWidth(reimbursement.share) }} />
                        </span>
                        <span className="loan-progress__meta">
                            <span>
                                {reimbursement.fromOrigin
                                    ? `Cubrió ${formatCents(reimbursement.received)} de ${formatCents(reimbursement.expected)} descontados desde el inicio`
                                    : reimbursement.installments === 0
                                    ? "Todavía no hay quincenas confirmadas."
                                    : `Transfirió ${formatCents(reimbursement.received)} de ${formatCents(reimbursement.expected)} descontados en ${reimbursement.installments} ${reimbursement.installments === 1 ? "quincena" : "quincenas"}`}
                            </span>
                            {reimbursement.pending > 0 ? <span className="is-warn ops-num">falta {formatCents(reimbursement.pending)}</span> : null}
                        </span>
                    </div>

                    <div className="loan-card__actions">
                        <button type="button" className="adm-btn adm-btn--solid" onClick={() => setIsSheetOpen(true)}>Ver detalle</button>
                        <span className="loan-asof">
                            Corte del {formatCivilDate(loan.asOf)} · {formatRate(loan.terms.annualInterest)} anual + {formatRate(loan.terms.annualFeci)} FECI · cuota {formatCents(loan.terms.monthlyPayment)}
                        </span>
                    </div>
                </div>

                <div className="loan-facts">
                    <LoanFact label="Capital pendiente" value={formatCents(loan.balance.principal)} />
                    <LoanFact
                        label="Pendiente de transferir"
                        value={formatCents(loan.reimbursementsPending)}
                        tone={loan.reimbursementsPending > 0 ? "warn" : undefined}
                        note={reimbursement.withBalance > 0 ? `${reimbursement.withBalance} ${reimbursement.withBalance === 1 ? "quincena" : "quincenas"} con saldo · no cambia la deuda con el banco` : "No cambia la deuda con el banco"}
                    />
                    <LoanFact
                        label="Última transferencia de Chunky"
                        value={loan.lastReceipt ? formatCents(loan.lastReceipt.amount) : NO_RECORD}
                        tone={loan.lastReceipt ? undefined : "muted"}
                        note={loan.lastReceipt ? formatCivilDate(loan.lastReceipt.date) : undefined}
                    />
                    <LoanFact
                        label="Último abono al banco"
                        value={loan.lastBankPayment ? formatCents(loan.lastBankPayment.amount) : NO_RECORD}
                        tone={loan.lastBankPayment ? undefined : "muted"}
                        note={
                            loan.lastBankPayment
                                ? `${formatCivilDate(loan.lastBankPayment.date)} · capital ${formatCents(loan.lastBankPayment.principal)} · interés ${formatCents(loan.lastBankPayment.interest)} · FECI ${formatCents(loan.lastBankPayment.feci)}`
                                : undefined
                        }
                    />
                </div>
            </div>

            {isSheetOpen ? <LoanSheet loan={loan} onClose={() => setIsSheetOpen(false)} /> : null}
        </section>
    );
};
