import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import { fetchRecipeView } from "@/helpers/inventory";
import type { IRecipeView } from "@/helpers/inventory";

import { HttpError, KITCHEN_LATE_MINUTES, getFadeRise, cancelDeliveryOrder, formatModifierPhrases, formatPastaOptions, formatPhone, formatPrice, getMinutesSince, isUnpaidOrder } from "@/helpers";
import type { IKitchenOrder, KitchenStep } from "@/helpers";
import type { IKitchenFeed } from "@/hooks/useKitchenFeed";
import { useModalLock } from "@/hooks/useModalLock";
import { LiveItem, OpsEmpty, OpsSkeleton } from "@/components";

import "./cocina.css";

const formatClock = (date: Date | string | number) =>
    new Date(date).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", hour12: true });

/** "2× Café (leche especial)" para el aviso de pedido nuevo. */
const formatKitchenLine = (line: IKitchenOrder["lines"][number]) => {
    const details = [
        ...(line.options ? [formatPastaOptions(line.options, ", ")] : []),
        ...formatModifierPhrases(line.modifiers ?? []),
    ];
    return `${line.quantity}× ${line.name}${details.length ? ` (${details.join(", ")})` : ""}`;
};

/* ============ Tablero ============ */

const STEP_ACTION: Record<KitchenStep, string> = {
    accept: "Aceptar pedido",
    ready: "Marcar listo",
    deliver: "Entregado",
};

/** "#CB… · $10.75 Yappy", "#CB… · $10.75 Tarjeta", "#CB… · $10.75 por cobrar (WhatsApp)" o "Caja" para las comandas del local. */
const getTicketOrigin = (order: IKitchenOrder) => {
    if (order.channel === "mesa") return "Caja";
    const payment = isUnpaidOrder(order)
        ? "por cobrar (WhatsApp)"
        : order.paymentMethod === "whatsapp" ? "WhatsApp" : order.paymentMethod === "card" ? "Tarjeta" : "Yappy";
    return `${order.id} · ${formatPrice(order.total)} ${payment}`;
};

type KitchenLine = IKitchenOrder["lines"][number];

/** Las opciones de la línea como se leen en la comanda: "Leche Almendra · Extras Extra shot". */
const getLineDetails = (line: KitchenLine) =>
    [
        ...(line.options ? [formatPastaOptions(line.options)] : []),
        ...formatModifierPhrases(line.modifiers ?? []),
    ].join(" · ");

/** "Ver receta": lo que lleva la línea con sus opciones, ya multiplicado. Solo lectura. */
const KitchenRecipeModal = ({ token, line, onClose }: { token: string; line: KitchenLine; onClose: () => void }) => {
    const [recipe, setRecipe] = useState<IRecipeView | null>(null);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        fetchRecipeView(token, line.variantId ?? "", line.modifierOptionIds ?? [], line.quantity, controller.signal)
            .then((data) => setRecipe(data.recipe))
            .catch((requestError) => {
                if (!controller.signal.aborted)
                    setError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar la receta.");
            });
        return () => controller.abort();
    }, [token, line]);

    const details = getLineDetails(line);

    const dialog = useRef<HTMLDivElement>(null);
    useModalLock(dialog, onClose);

    return (
        <div className="ges-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={`Receta de ${line.name}`} onClick={onClose}>
            <div className="ges-modal__panel kit-recipe" onClick={(event) => event.stopPropagation()}>
                <h3>
                    {line.quantity}× {line.name}
                </h3>
                {details ? <p className="kit-recipe__sub">{details}</p> : null}
                {error ? <p className="ges-error" role="alert">{error}</p> : null}
                {!recipe && !error ? <OpsSkeleton label="Cargando…" /> : null}
                {recipe?.lines.map((entry) => (
                    <div key={entry.supplyId} className="kit-recipe__row">
                        <b>{entry.name}</b>
                        <strong>
                            {entry.quantity} {entry.unit}
                        </strong>
                        {entry.replaces ? (
                            <small>En lugar de {entry.replaces}</small>
                        ) : entry.fromOptions !== "0" && entry.fromRecipe !== "0" ? (
                            <small>
                                {entry.fromRecipe} {entry.unit} de la receta + {entry.fromOptions} {entry.unit} de las opciones
                            </small>
                        ) : entry.fromOptions !== "0" ? (
                            <small>Por las opciones</small>
                        ) : null}
                    </div>
                ))}
                {recipe?.removed.map((entry) => (
                    <p key={entry.name} className="kit-recipe__removed">
                        {entry.name} {entry.quantity} {entry.unit}
                    </p>
                ))}
                <button type="button" className="ges-btn ges-btn--block" onClick={onClose}>
                    Cerrar
                </button>
            </div>
        </div>
    );
};

interface IKitchenTicketProps {
    order: IKitchenOrder;
    now: number;
    onStep: (order: IKitchenOrder, step: KitchenStep) => void;
    onOpenDelivery?: (orderId?: string) => void;
    onOpenRecipe?: (line: KitchenLine) => void;
    /** Rechaza un pedido que se cobra al recibir o uno pagado con Yappy que no está listo. Sin esto no se muestra el botón. */
    onReject?: (order: IKitchenOrder, restock: boolean) => Promise<void>;
}

const KitchenTicket = ({ order, now, onStep, onOpenDelivery, onOpenRecipe, onReject }: IKitchenTicketProps) => {
    const [isConfirmingReject, setIsConfirmingReject] = useState(false);
    const [isRejecting, setIsRejecting] = useState(false);
    const isNew = !order.acceptedAt;
    const isReady = Boolean(order.readyAt);
    // Yappy mientras no esté listo. Tarjeta no se rechaza aquí
    const isYappyReject = order.paymentMethod === "yappy" && !isUnpaidOrder(order) && !isReady;
    // En preparación puede que ya se haya usado algo: cocina dice si vuelve al inventario
    const shouldAskUsed = isYappyReject && !isNew;
    const canReject = Boolean(onReject) && order.channel !== "mesa" &&
        ((order.paymentMethod === "whatsapp" && isUnpaidOrder(order)) || isYappyReject);
    const reject = (restock: boolean) => {
        setIsRejecting(true);
        void onReject?.(order, restock).finally(() => setIsRejecting(false));
    };
    const step: KitchenStep = isNew ? "accept" : isReady ? "deliver" : "ready";
    // Lo que va a domicilio o se cobra al entregar no se cierra aquí: lo cierra Delivery
    const isHandledByDelivery = isReady && order.channel !== "mesa" && (Boolean(order.delivery) || isUnpaidOrder(order));

    // Nuevo: desde el pago · Preparando: desde que se acepto · Listo: desde que se marco
    const minutes = getMinutesSince(isReady ? order.readyAt : isNew ? order.paidAt : order.acceptedAt, now);
    const isLate = !isNew && !isReady && minutes >= KITCHEN_LATE_MINUTES;
    const timeLabel = isReady ? "listo hace" : isNew ? "hace" : "preparando";
    // Las comandas de la caja no traen telefono: sin esto la tarjeta rompia y la pantalla quedaba en blanco
    const contactPhone = order.whatsappPhone
        ? `WhatsApp ${formatPhone(order.whatsappPhone)}`
        : order.customerPhone ? `Tel ${formatPhone(order.customerPhone)}` : null;

    return (
        <article className={`kitchen-ticket ${isNew ? "kitchen-ticket--new" : ""} ${isReady ? "kitchen-ticket--ready" : ""}`}>
            <header className="kitchen-ticket__top">
                <span className="kitchen-ticket__name">
                    {order.customerName}
                    {order.delivery && <span className="kitchen-ticket__badge">Delivery</span>}
                    {order.forSomeoneElse && <span className="kitchen-ticket__badge kitchen-ticket__badge--due">Para otra persona</span>}
                    {order.isAwaitingConfirmation
                        ? <span className="kitchen-ticket__badge kitchen-ticket__badge--wa">Por confirmar</span>
                        : isUnpaidOrder(order) && <span className="kitchen-ticket__badge kitchen-ticket__badge--due">Por cobrar</span>}
                </span>
                <span className={`kitchen-ticket__time ops-num ${isLate ? "kitchen-ticket__time--late" : ""}`}>
                    {timeLabel} <b>{minutes}</b> min
                </span>
            </header>
            <ul className="kitchen-ticket__items">
                {order.lines.map((line, index) => (
                    <li key={`${line.name}-${index}`}>
                        <b>{line.quantity}×</b>{line.name}
                        {line.hasRecipe && line.variantId && onOpenRecipe ? (
                            <button type="button" className="kit-recipe-btn" onClick={() => onOpenRecipe(line)}>
                                Ver receta
                            </button>
                        ) : null}
                        {(line.options || line.modifiers?.length) && (
                            <span className="kitchen-ticket__options">{getLineDetails(line)}</span>
                        )}
                        {line.note && <span className="kitchen-ticket__line-note">{line.note}</span>}
                    </li>
                ))}
            </ul>
            {order.delivery && (
                <div className="kitchen-ticket__dest">
                    <b>Entregar en</b>
                    <span>{order.delivery.address}{order.distanceKm != null ? ` · a ${order.distanceKm} km` : ""}</span>
                    {order.delivery.details && <span>{order.delivery.details}</span>}
                    <a href={order.delivery.mapUrl} target="_blank" rel="noopener noreferrer">Abrir en Maps</a>
                </div>
            )}
            {order.note && <p className="kitchen-ticket__note">Nota: {order.note}</p>}
            {order.cashTendered && isUnpaidOrder(order) ? (
                <p className="kitchen-ticket__note">
                    Paga con {formatPrice(order.cashTendered)}
                    {order.cashTendered > order.total + 0.005 ? ` · llevar ${formatPrice(order.cashTendered - order.total)} de vuelto` : ""}
                </p>
            ) : null}
            <div className="kitchen-ticket__meta">
                <span>{getTicketOrigin(order)} · {formatClock(order.paidAt)}</span>
                {contactPhone ? <span>{contactPhone}</span> : null}
            </div>
            {order.isAwaitingConfirmation ? (
                <button
                    type="button"
                    className="kitchen-ticket__action kitchen-ticket__action--confirm"
                    onClick={() => onOpenDelivery?.(order.id)}
                    disabled={!onOpenDelivery}
                >
                    Confirmar
                </button>
            ) : isHandledByDelivery ? (
                <button type="button" className="kitchen-ticket__action kitchen-ticket__action--deliver" onClick={() => onOpenDelivery?.(order.id)} disabled={!onOpenDelivery}>
                    {order.outAt ? `En camino con ${order.courierName ?? "el repartidor"}` : "Cobrar y entregar"}
                </button>
            ) : (
                <button type="button" className={`kitchen-ticket__action kitchen-ticket__action--${step}`} onClick={() => onStep(order, step)}>
                    {STEP_ACTION[step]}
                </button>
            )}
            {canReject ? (
                isConfirmingReject ? (
                    <div className="kitchen-ticket__reject">
                        <span>
                            ¿Rechazar el pedido de {order.customerName}?
                            {isYappyReject ? ` Queda el reembolso registrado y le devuelves ${formatPrice(order.total)} por Yappy.` : ""}
                            {shouldAskUsed ? " ¿Ya se usó algo del pedido?" : ""}
                        </span>
                        {shouldAskUsed ? (
                            <>
                                <button type="button" className="kitchen-ticket__reject-yes" disabled={isRejecting} onClick={() => reject(false)}>
                                    {isRejecting ? "Rechazando…" : "Sí, se usó"}
                                </button>
                                <button type="button" className="kitchen-ticket__reject-yes" disabled={isRejecting} onClick={() => reject(true)}>
                                    {isRejecting ? "Rechazando…" : "No, vuelve todo"}
                                </button>
                            </>
                        ) : (
                            <button type="button" className="kitchen-ticket__reject-yes" disabled={isRejecting} onClick={() => reject(true)}>
                                {isRejecting ? "Rechazando…" : "Sí, rechazar"}
                            </button>
                        )}
                        <button type="button" onClick={() => setIsConfirmingReject(false)} disabled={isRejecting}>
                            {shouldAskUsed ? "No rechazar" : "No"}
                        </button>
                    </div>
                ) : (
                    <button type="button" className="kitchen-ticket__reject-link" onClick={() => setIsConfirmingReject(true)}>
                        Rechazar pedido
                    </button>
                )
            ) : null}
        </article>
    );
};

const KitchenColumn = ({ title, orders, empty, isNew, now, onStep, onOpenDelivery, onOpenRecipe, onReject }: {
    title: string;
    orders: IKitchenOrder[];
    empty: string;
    isNew?: boolean;
    now: number;
    onStep: (order: IKitchenOrder, step: KitchenStep) => void;
    onOpenDelivery?: (orderId?: string) => void;
    onOpenRecipe?: (line: KitchenLine) => void;
    onReject?: (order: IKitchenOrder, restock: boolean) => Promise<void>;
}) => (
    <section className={`kitchen-col ${isNew ? "kitchen-col--new" : ""}`} aria-label={title}>
        <h2 className="kitchen-col__head">{title} <span className="kitchen-count">{orders.length}</span></h2>
        <div className="kitchen-col__list">
            {orders.length === 0 ? <OpsEmpty title={empty} /> : null}
            {/* El pedido que avanza sale de esta columna y entra en la siguiente; los demás se reacomodan */}
            <AnimatePresence initial={false} mode="popLayout">
                {orders.map((order) => (
                    <LiveItem key={order.id} surface="ops">
                        <KitchenTicket order={order} now={now} onStep={onStep} onOpenDelivery={onOpenDelivery} onOpenRecipe={onOpenRecipe} onReject={onReject} />
                    </LiveItem>
                ))}
            </AnimatePresence>
        </div>
    </section>
);

interface IGestionCocinaProps {
    feed: IKitchenFeed;
    /** Para "Ver receta". Sin token no se muestra el botón. */
    token?: string;
    onSessionExpired: () => void;
    /** Abre el pedido para confirmarlo o cobrarlo al entregar (cobro al entregar y pedidos de WhatsApp). */
    onOpenDelivery?: (orderId?: string) => void;
    /** "prep": solo Nuevos y Preparando (los pedidos a domicilio, que lo demás lo ve Domicilio). */
    part?: "all" | "prep";
    /** El aviso de "sin conexión" se muestra una sola vez por pantalla. */
    showOffline?: boolean;
}

export const GestionCocina = ({ feed, token, onSessionExpired, onOpenDelivery, part = "all", showOffline = true }: IGestionCocinaProps) => {
    const [now, setNow] = useState(() => Date.now());
    const [recipeLine, setRecipeLine] = useState<KitchenLine | null>(null);
    const openRecipe = token ? setRecipeLine : undefined;
    const [stepError, setStepError] = useState<string | null>(null);
    const [refundNotice, setRefundNotice] = useState<string | null>(null);

    // Reloj de los minutos de cada pedido
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 15000);
        return () => window.clearInterval(timer);
    }, []);

    const { orders, offlineSince, updateOrder, refresh } = feed;
    // Los de WhatsApp sin confirmar van aparte: se ven, pero todavía no se preparan
    const awaitingOrders = orders.filter((order) => order.isAwaitingConfirmation);
    const newOrders = orders.filter((order) => !order.acceptedAt && !order.isAwaitingConfirmation);
    const preparingOrders = orders.filter((order) => order.acceptedAt && !order.readyAt);
    const readyOrders = orders.filter((order) => order.readyAt);

    const runStep = async (order: IKitchenOrder, step: KitchenStep) => {
        setStepError(null);
        try {
            await updateOrder(order, step);
        } catch (error) {
            if (error instanceof HttpError && error.status === 401) return onSessionExpired();
            setStepError(`No pudimos actualizar el pedido de ${order.customerName}. Intenta de nuevo.`);
            refresh();
        }
    };

    // Sin token no se puede llamar al API: no se ofrece rechazar
    const rejectOrder = token
        ? async (order: IKitchenOrder, restock: boolean) => {
            setStepError(null);
            setRefundNotice(null);
            try {
                await cancelDeliveryOrder(token, order.id, restock);
                // Lo pagado con Yappy se devuelve a mano: queda el aviso hasta que lo cierren
                if (order.paymentMethod === "yappy") {
                    // Al número que pagó (el de Yappy), no al WhatsApp de contacto
                    const phone = order.customerPhone;
                    setRefundNotice(`Devuélvele ${formatPrice(order.total)} por Yappy a ${order.customerName}${phone ? ` al ${formatPhone(phone)}` : ""}, el número con que pagó.`);
                }
            } catch (error) {
                if (error instanceof HttpError && error.status === 401) return onSessionExpired();
                setStepError(error instanceof HttpError && error.status < 500
                    ? error.message
                    : `No pudimos rechazar el pedido de ${order.customerName}. Intenta de nuevo.`);
            }
            await refresh();
        }
        : undefined;

    return (
        <div className="kitchen">
            {showOffline && offlineSince !== null && (
                <div className="kitchen-banner" role="alert">
                    <span>
                        No estamos recibiendo pedidos desde las {formatClock(offlineSince)}: revisa el Wi-Fi. Reintentando…
                    </span>
                </div>
            )}

            {stepError && <div className="kitchen-banner" role="alert"><span>{stepError}</span></div>}
            {refundNotice && (
                <div className="kitchen-banner kitchen-banner--refund" role="status">
                    <span>{refundNotice}</span>
                    <button type="button" onClick={() => setRefundNotice(null)}>Listo, ya lo devolví</button>
                </div>
            )}

            <div className={`kitchen-board${part === "prep" ? " kitchen-board--prep" : awaitingOrders.length > 0 ? " kitchen-board--four" : ""}`}>
                {part === "all" && awaitingOrders.length > 0 ? (
                    <KitchenColumn title="Por confirmar" orders={awaitingOrders} empty="" isNew now={now} onStep={runStep} onOpenDelivery={onOpenDelivery} onOpenRecipe={openRecipe} onReject={rejectOrder} />
                ) : null}
                <KitchenColumn title="Nuevos" orders={newOrders} empty="Sin pedidos nuevos" isNew now={now} onStep={runStep} onOpenRecipe={openRecipe} onReject={rejectOrder} />
                <KitchenColumn title="Preparando" orders={preparingOrders} empty="Nada en preparación" now={now} onStep={runStep} onOpenRecipe={openRecipe} onReject={rejectOrder} />
                {part === "all" ? (
                    <KitchenColumn title="Listos para retirar" orders={readyOrders} empty="Nada por entregar" now={now} onStep={runStep} onOpenDelivery={onOpenDelivery} onOpenRecipe={openRecipe} onReject={rejectOrder} />
                ) : null}
            </div>
            {recipeLine && token ? <KitchenRecipeModal token={token} line={recipeLine} onClose={() => setRecipeLine(null)} /> : null}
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
            <small>{order.lines.map(formatKitchenLine).join(", ")}</small>
        </span>
    </motion.div>
);
