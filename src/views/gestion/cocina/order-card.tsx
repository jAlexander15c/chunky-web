import { useState } from "react";

import { KITCHEN_LATE_MINUTES, formatPhone, formatPrice, formatQuantity, getCustomerWhatsAppUrl, getKitchenLineLeft, getMinutesSince, isChangeForTeam, isUnpaidOrder } from "@/helpers";
import type { IKitchenOrder, KitchenStep } from "@/helpers";
import { canRejectOrder, canRequestChange, formatClock, getLineDetails } from "./helpers";
import type { KitchenLine } from "./helpers";
import { OrderChangePanel } from "./order-change";

const STEP_ACTION: Record<KitchenStep, string> = {
    accept: "Aceptar pedido",
    ready: "Marcar listo",
    deliver: "Entregar",
};

const getPaymentLabel = (order: IKitchenOrder) => {
    if (isUnpaidOrder(order)) return "Por cobrar";
    if (order.paymentMethod === "yappy") return "Pagado con Yappy";
    return order.paymentMethod === "card" ? "Pagado con tarjeta" : "Pagado";
};

export interface IOrderCardActions {
    onStep: (order: IKitchenOrder, step: KitchenStep) => void;
    /** Abre el pedido para confirmarlo, cobrarlo al entregar o tomar el domicilio. */
    onOpenDelivery: (orderId: string) => void;
    onOpenRecipe: (line: KitchenLine) => void;
    onReject: (order: IKitchenOrder, restock: boolean) => Promise<void>;
    onRequestChange: (order: IKitchenOrder) => void;
    onWithdrawChange: (order: IKitchenOrder) => Promise<void>;
    onSettleChange: (order: IKitchenOrder) => Promise<void>;
    onOpenSettle: (order: IKitchenOrder) => void;
}

/** Rechazar pide confirmar; con Yappy en preparación, cocina dice si lo usado vuelve al inventario. */
const RejectConfirm = ({ order, onReject, onClose }: { order: IKitchenOrder; onReject: IOrderCardActions["onReject"]; onClose: () => void }) => {
    const [isRejecting, setIsRejecting] = useState(false);
    const isYappy = order.paymentMethod === "yappy";
    const shouldAskUsed = isYappy && Boolean(order.acceptedAt);
    const reject = (restock: boolean) => {
        setIsRejecting(true);
        void onReject(order, restock).finally(() => setIsRejecting(false));
    };

    return (
        <div className="kitchen-ticket__reject" role="group" aria-label={`Rechazar el pedido de ${order.customerName}`}>
            <span>
                ¿Rechazar el pedido de {order.customerName}?
                {isYappy ? ` Queda el reembolso registrado y le devuelves ${formatPrice(order.total)} por Yappy.` : ""}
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
            <button type="button" onClick={onClose} disabled={isRejecting}>{shouldAskUsed ? "No rechazar" : "No"}</button>
        </div>
    );
};

/** Teléfono, vuelto, código y dirección: se abren al tocar el nombre. */
const OrderDetails = ({ order }: { order: IKitchenOrder }) => {
    const phone = order.whatsappPhone ?? order.customerPhone;
    const change = order.cashTendered ? order.cashTendered - order.total : 0;
    return (
        <div className="ord-details">
            <span>{order.id} · {formatClock(order.paidAt)}</span>
            {phone ? <a href={getCustomerWhatsAppUrl(phone)} target="_blank" rel="noopener noreferrer">WhatsApp {formatPhone(phone)}</a> : null}
            {order.forSomeoneElse ? <span>Lo recibe otra persona</span> : null}
            {order.cashTendered && isUnpaidOrder(order) ? (
                <span>Paga con {formatPrice(order.cashTendered)}{change > 0.005 ? ` · vuelto ${formatPrice(change)}` : ""}</span>
            ) : null}
            {order.delivery ? (
                <>
                    <span>{order.delivery.address}{order.distanceKm != null ? ` · a ${order.distanceKm} km` : ""}</span>
                    {order.delivery.details ? <span>{order.delivery.details}</span> : null}
                    <a href={order.delivery.mapUrl} target="_blank" rel="noopener noreferrer">Abrir en Maps</a>
                </>
            ) : null}
        </div>
    );
};

export const OrderCard = ({ order, now, actions }: { order: IKitchenOrder; now: number; actions: IOrderCardActions }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [isConfirmingReject, setIsConfirmingReject] = useState(false);
    const [isWorking, setIsWorking] = useState(false);
    const isNew = !order.acceptedAt;
    const isReady = Boolean(order.readyAt);
    const isMesa = order.channel === "mesa";
    const isPaused = Boolean(order.isPaused);
    const step: KitchenStep = isNew ? "accept" : isReady ? "deliver" : "ready";
    // Lo que va a domicilio o se cobra al entregar se cierra en la ficha del pedido
    const isHandledByDelivery = isReady && !isMesa && (Boolean(order.delivery) || isUnpaidOrder(order));

    // Nuevo: desde el pago · Preparando: desde que se acepto · Listo: desde que se marco
    const minutes = getMinutesSince(isReady ? order.readyAt : isNew ? order.paidAt : order.acceptedAt, now);
    const isLate = !isNew && !isReady && minutes >= KITCHEN_LATE_MINUTES;

    const canChange = canRequestChange(order);
    // En pausa se rechaza solo cuando ya le toca al equipo: mientras el cliente elige o paga, no
    const canReject = canRejectOrder(order) && (!isPaused || isChangeForTeam(order.change, now));

    const run = (action: (order: IKitchenOrder) => Promise<void>) => {
        setIsWorking(true);
        void action(order).finally(() => setIsWorking(false));
    };

    return (
        <article className={`kitchen-ticket ord${isNew && !isPaused ? " kitchen-ticket--new" : ""}${isReady ? " kitchen-ticket--ready" : ""}`}>
            <header className="ord-top">
                {isMesa ? <b className="ord-name">{order.customerName}</b> : (
                    <button type="button" className="ord-name" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
                        {order.customerName} <i aria-hidden="true">{isOpen ? "–" : "+"}</i>
                    </button>
                )}
                <span className={`ord-time ops-num${isLate ? " is-late" : ""}`}>hace {minutes} min</span>
            </header>
            <div className="ord-pills">
                <span className={`ges-pill ${order.delivery ? "ord-pill--home" : "is-idle"}`}>{isMesa ? "Caja" : order.delivery ? "Domicilio" : "Retiro"}</span>
                {!isMesa ? <span className={`ges-pill ${isUnpaidOrder(order) ? "is-warn" : "is-ok"}`}>{getPaymentLabel(order)}</span> : null}
            </div>

            <ul className="kitchen-ticket__items">
                {order.lines.map((line, index) => {
                    const left = getKitchenLineLeft(line);
                    const details = line.options || line.modifiers?.length ? getLineDetails(line) : "";
                    return (
                    <li key={`${line.name}-${index}`}>
                        {left > 0 ? (
                            <>
                                <b>{left}×</b>
                                {line.hasRecipe && line.variantId ? (
                                    <button type="button" className="ord-recipe" aria-label={`Ver la receta de ${line.name}`} onClick={() => actions.onOpenRecipe({ ...line, quantity: left })}>{line.name}</button>
                                ) : <span>{line.name}</span>}
                                {details ? <span className="kitchen-ticket__options">{details}</span> : null}
                                {line.note && <span className="kitchen-ticket__line-note">{line.note}</span>}
                            </>
                        ) : null}
                        {line.removedQuantity ? (
                            <span className="kitchen-ticket__removed">
                                <strong>Quitado</strong>{" "}
                                <s>{formatQuantity(line.removedQuantity)}× {line.name}{left === 0 && details ? ` · ${details}` : ""}</s>
                            </span>
                        ) : null}
                    </li>
                    );
                })}
            </ul>
            {order.note && <p className="kitchen-ticket__note">Nota: {order.note}</p>}
            {isOpen ? <OrderDetails order={order} /> : null}

            {order.change ? (
                <div className="ord-changebox">
                    <OrderChangePanel
                        order={order}
                        change={order.change}
                        now={now}
                        isWorking={isWorking}
                        onWithdraw={() => run(actions.onWithdrawChange)}
                        onSettle={() => run(actions.onSettleChange)}
                        onOpenSettle={() => actions.onOpenSettle(order)}
                    />
                </div>
            ) : null}

            <div className="ord-main">
                {!isMesa ? <b className="ops-num">{formatPrice(order.total)}</b> : null}
                {isPaused ? (
                    <span className="ord-paused">En pausa hasta acordar</span>
                ) : order.isAwaitingConfirmation && isNew ? (
                    <button type="button" className="kitchen-ticket__action kitchen-ticket__action--confirm" onClick={() => actions.onOpenDelivery(order.id)}>
                        Confirmar
                    </button>
                ) : isHandledByDelivery ? (
                    <button type="button" className="kitchen-ticket__action kitchen-ticket__action--deliver" onClick={() => actions.onOpenDelivery(order.id)}>
                        {order.outAt ? `En camino con ${order.courierName ?? "el repartidor"}` : "Entregar"}
                    </button>
                ) : (
                    <button type="button" className={`kitchen-ticket__action kitchen-ticket__action--${step}`} onClick={() => actions.onStep(order, step)}>
                        {STEP_ACTION[step]}
                    </button>
                )}
            </div>

            {isConfirmingReject && canReject ? (
                <RejectConfirm order={order} onReject={actions.onReject} onClose={() => setIsConfirmingReject(false)} />
            ) : canChange || canReject ? (
                <div className="ord-second">
                    {canChange ? <button type="button" onClick={() => actions.onRequestChange(order)}>Pedir cambio</button> : null}
                    {canReject ? <button type="button" className="is-danger" onClick={() => setIsConfirmingReject(true)}>{isPaused ? "Rechazar el pedido" : "Rechazar"}</button> : null}
                </div>
            ) : null}
        </article>
    );
};
