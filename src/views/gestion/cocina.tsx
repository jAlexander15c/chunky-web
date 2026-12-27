import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import { HttpError, cancelDeliveryOrder, formatModifierPhrases, formatPastaOptions, formatPhone, formatPrice, getActiveKitchenLines, getFadeRise, isChangeForTeam, requestOrderChange, settleOrderChange, withdrawOrderChange } from "@/helpers";
import type { IKitchenOrder, IReplacement, KitchenStep } from "@/helpers";
import type { IKitchenFeed } from "@/hooks/useKitchenFeed";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { LiveItem, OpsEmpty } from "@/components";
import { STAGES, STEP_DONE_TEXT, formatClock, getOrderStage } from "./cocina/helpers";
import type { KitchenLine, OrderStage } from "./cocina/helpers";
import { OrderCard } from "./cocina/order-card";
import type { IOrderCardActions } from "./cocina/order-card";
import { MissingProductSheet, SettleChangeSheet } from "./cocina/order-change";
import { KitchenRecipeModal } from "./cocina/recipe-modal";

import "./cocina.css";

/** Cuántos pedidos se ven por etapa antes de "Ver más": el resto espera su turno sin alargar la página. */
const FIRST_COUNT = 6;
const UNDO_MS = 8000;

/** "2× Café (leche especial)" para el aviso de pedido nuevo. */
const formatKitchenLine = (line: KitchenLine) => {
    const details = [
        ...(line.options ? [formatPastaOptions(line.options, ", ")] : []),
        ...formatModifierPhrases(line.modifiers ?? []),
    ];
    return `${line.quantity}× ${line.name}${details.length ? ` (${details.join(", ")})` : ""}`;
};

const OrderList = ({ orders, empty, now, actions }: { orders: IKitchenOrder[]; empty: string; now: number; actions: IOrderCardActions }) => (
    <div className="kitchen-col__list">
        {orders.length === 0 ? <OpsEmpty title={empty} /> : null}
        {/* El pedido que avanza sale de su etapa y entra en la siguiente; los demás se reacomodan */}
        <AnimatePresence initial={false} mode="popLayout">
            {orders.map((order) => (
                <LiveItem key={order.id} surface="ops">
                    <OrderCard order={order} now={now} actions={actions} />
                </LiveItem>
            ))}
        </AnimatePresence>
    </div>
);

interface IGestionCocinaProps {
    feed: IKitchenFeed;
    token: string;
    onSessionExpired: () => void;
    /** Abre el pedido para confirmarlo, cobrarlo al entregar o tomar el domicilio. */
    onOpenDelivery: (orderId: string) => void;
}

/**
 * Todos los pedidos por etapa, de retiro, a domicilio y de la caja. En el teléfono y el iPad vertical
 * se ve una etapa a la vez; en pantallas anchas, las cuatro en columnas que corren por dentro.
 */
export const GestionCocina = ({ feed, token, onSessionExpired, onOpenDelivery }: IGestionCocinaProps) => {
    const { orders, offlineSince, updateOrder, undoStep, replaceOrder, refresh } = feed;
    const isWide = useMediaQuery("(min-width: 1100px)");
    const [now, setNow] = useState(() => Date.now());
    // Lo que espera al equipo va primero: un cambio por acordar no puede quedar detrás de "Ver más"
    const byStage = (stage: OrderStage) => {
        const stageOrders = orders.filter((order) => getOrderStage(order) === stage);
        return [
            ...stageOrders.filter((order) => isChangeForTeam(order.change, now)),
            ...stageOrders.filter((order) => !isChangeForTeam(order.change, now)),
        ];
    };
    // Abre donde hay algo que hacer; después la etapa solo cambia si la tocan
    const [stage, setStage] = useState<OrderStage>(() => ["nuevos", "confirmar", "preparando", "listos"].find((id) => byStage(id as OrderStage).length > 0) as OrderStage | undefined ?? "nuevos");
    const [limit, setLimit] = useState(FIRST_COUNT);
    const [recipeLine, setRecipeLine] = useState<KitchenLine | null>(null);
    const [sheet, setSheet] = useState<{ kind: "missing" | "settle"; order: IKitchenOrder } | null>(null);
    const [undo, setUndo] = useState<{ order: IKitchenOrder; step: KitchenStep } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refundNotice, setRefundNotice] = useState<string | null>(null);

    // Reloj de los minutos de cada pedido; cada segundo mientras un cliente elige su cambio
    const hasCountdown = orders.some((order) => order.change?.status === "waiting" && new Date(order.change.expiresAt).getTime() > now);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), hasCountdown ? 1000 : 15000);
        return () => window.clearInterval(timer);
    }, [hasCountdown]);

    useEffect(() => {
        if (!undo) return;
        const timer = window.setTimeout(() => setUndo(null), UNDO_MS);
        return () => window.clearTimeout(timer);
    }, [undo]);

    /** Corre una acción; si falla, dice por qué y relee la lista (otra persona pudo adelantarse). */
    const attempt = async (action: () => Promise<void>, fallback: string) => {
        setError(null);
        try {
            await action();
            return true;
        } catch (requestError) {
            if (requestError instanceof HttpError && requestError.status === 401) onSessionExpired();
            else {
                setError(requestError instanceof HttpError && requestError.status < 500 ? requestError.message : fallback);
                void refresh();
            }
            return false;
        }
    };

    const runStep = async (order: IKitchenOrder, step: KitchenStep) => {
        setUndo(null);
        if (await attempt(() => updateOrder(order, step), `No pudimos actualizar el pedido de ${order.customerName}. Intenta de nuevo.`)) setUndo({ order, step });
    };

    const undoLast = async () => {
        if (!undo) return;
        setUndo(null);
        await attempt(() => undoStep(undo.order, undo.step), `No pudimos deshacer el pedido de ${undo.order.customerName}.`);
    };

    const rejectOrder = async (order: IKitchenOrder, restock: boolean) => {
        setRefundNotice(null);
        const isRejected = await attempt(
            async () => { await cancelDeliveryOrder(token, order.id, restock); },
            `No pudimos rechazar el pedido de ${order.customerName}. Intenta de nuevo.`
        );
        // Lo pagado con Yappy se devuelve a mano: queda el aviso hasta que lo cierren
        if (isRejected && order.paymentMethod === "yappy") {
            // Al número que pagó (el de Yappy), no al WhatsApp de contacto
            const phone = order.customerPhone;
            setRefundNotice(`Devuélvele ${formatPrice(order.total)} por Yappy a ${order.customerName}${phone ? ` al ${formatPhone(phone)}` : ""}, el número con que pagó.`);
        }
        await refresh();
    };

    const runChange = async (action: () => Promise<{ order: IKitchenOrder }>, fallback: string) => {
        await attempt(async () => replaceOrder((await action()).order), fallback);
    };
    const settle = (order: IKitchenOrder, replacement?: IReplacement) =>
        runChange(() => settleOrderChange(token, order.id, replacement), `No pudimos guardar el cambio de ${order.customerName}.`);

    const actions: IOrderCardActions = {
        onStep: (order, step) => void runStep(order, step),
        onOpenDelivery,
        onOpenRecipe: setRecipeLine,
        onReject: rejectOrder,
        onRequestChange: (order) => setSheet({ kind: "missing", order }),
        onWithdrawChange: (order) => runChange(() => withdrawOrderChange(token, order.id), "No pudimos retirar la solicitud."),
        onSettleChange: (order) => settle(order),
        onOpenSettle: (order) => setSheet({ kind: "settle", order }),
    };

    const shown = byStage(stage);
    const changeStage = (next: OrderStage) => {
        setStage(next);
        setLimit(FIRST_COUNT);
    };
    const closeSheet = () => setSheet(null);

    return (
        <div className="kitchen">
            {offlineSince !== null && (
                <div className="kitchen-banner" role="alert">
                    <span>
                        No estamos recibiendo pedidos desde las {formatClock(offlineSince)}: revisa el Wi-Fi. Reintentando…
                    </span>
                </div>
            )}

            {error && <div className="kitchen-banner" role="alert"><span>{error}</span></div>}
            {refundNotice && (
                <div className="kitchen-banner kitchen-banner--refund" role="status">
                    <span>{refundNotice}</span>
                    <button type="button" onClick={() => setRefundNotice(null)}>Listo, ya lo devolví</button>
                </div>
            )}

            {isWide ? (
                <div className="kitchen-board">
                    {STAGES.map(({ id, label, empty }) => {
                        const stageOrders = byStage(id);
                        return (
                            <section key={id} className={`kitchen-col${id === "nuevos" || id === "confirmar" ? " kitchen-col--new" : ""}`} aria-label={label}>
                                <h2 className="kitchen-col__head">{label} <span className="kitchen-count">{stageOrders.length}</span></h2>
                                <OrderList orders={stageOrders} empty={empty} now={now} actions={actions} />
                            </section>
                        );
                    })}
                </div>
            ) : (
                <>
                    <div className="ord-tabs" role="group" aria-label="Etapa de los pedidos">
                        {STAGES.map(({ id, label }) => {
                            const stageOrders = byStage(id);
                            // Un cambio de producto que espera al equipo se avisa aunque estén viendo otra etapa
                            const needsTeam = stageOrders.some((order) => isChangeForTeam(order.change, now));
                            return (
                                <button key={id} type="button" aria-pressed={stage === id} onClick={() => changeStage(id)}>
                                    <b className="ops-num">{stageOrders.length}</b>
                                    {label}
                                    {needsTeam ? <i><span className="sr-only">con un cambio de producto por acordar</span></i> : null}
                                </button>
                            );
                        })}
                    </div>
                    <div className="ord-stage" key={stage}>
                        <OrderList orders={shown.slice(0, limit)} empty={STAGES.find((one) => one.id === stage)!.empty} now={now} actions={actions} />
                        {shown.length > limit ? (
                            <button type="button" className="ges-btn ges-btn--block" onClick={() => setLimit(shown.length)}>Ver {shown.length - limit} más</button>
                        ) : null}
                    </div>
                </>
            )}

            <AnimatePresence>
                {undo ? (
                    <motion.div key={`${undo.order.id}-${undo.step}`} className="ord-snack" role="status" variants={toastMotion} initial="hidden" animate="shown" exit="gone">
                        <span>{undo.order.customerName} {STEP_DONE_TEXT[undo.step]}</span>
                        <button type="button" onClick={() => void undoLast()}>Deshacer</button>
                    </motion.div>
                ) : null}
            </AnimatePresence>

            {recipeLine ? <KitchenRecipeModal token={token} line={recipeLine} onClose={() => setRecipeLine(null)} /> : null}
            {sheet?.kind === "missing" ? (
                <MissingProductSheet
                    order={sheet.order}
                    onClose={closeSheet}
                    onSend={(input) => void runChange(() => requestOrderChange(token, sheet.order.id, input), "No pudimos pedir el cambio. Intenta de nuevo.")}
                />
            ) : null}
            {sheet?.kind === "settle" && sheet.order.change ? (
                <SettleChangeSheet order={sheet.order} change={sheet.order.change} onClose={closeSheet} onSettle={(replacement) => void settle(sheet.order, replacement)} />
            ) : null}
        </div>
    );
};

/** Entra subiendo y se va hacia abajo; el padre lo envuelve en AnimatePresence. */
const toastMotion = getFadeRise("ops");

/** Aviso de pedido nuevo: sale en cualquier seccion de gestion. */
export const KitchenToast = ({ order }: { order: IKitchenOrder }) => (
    <motion.div className="kitchen-toast" role="status" variants={toastMotion} initial="hidden" animate="shown" exit="gone">
        <span className="kitchen-toast__bell" aria-hidden>♪</span>
        <span>
            <b>Nuevo pedido{order.delivery ? " · Delivery" : ""} · {order.customerName}</b>
            <small>{getActiveKitchenLines(order.lines).map(formatKitchenLine).join(", ")}</small>
        </span>
    </motion.div>
);
