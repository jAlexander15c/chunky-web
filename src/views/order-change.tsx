import { useEffect, useRef, useState } from "react";
import { PiWhatsappLogoBold } from "react-icons/pi";

import { ReplacementPicker, YappyButton } from "@/components";
import { HttpError, askOrderChangeByWhatsapp, chooseOrderChange, formatPrice, getChoiceDifference, getCustomerChangeMessage, getWhatsAppUrl, toReplacement, trackEvent } from "@/helpers";
import type { IPublicOrder, IPublicOrderChange, IReplacementChoice, IYappyPaymentSession } from "@/helpers";

import "./order-change.css";

type OrderWithChange = IPublicOrder & { change: IPublicOrderChange };

const getErrorText = (error: unknown, fallback: string) =>
    error instanceof HttpError && error.status < 500 ? error.message : fallback;

/** Abrió la página con un pago en curso (la recargó o volvió de Yappy): otro intento podría cobrarle dos veces. */
const PayingChange = ({ change }: { change: IPublicOrderChange }) => (
    <>
        <span className="order-page__spinner" aria-hidden />
        <h1 className="order-page__title script">Confirmando tu Yappy</h1>
        <p className="order-page__lede" role="status">
            {change.newName ? `Cuando llegue el pago, va ${change.newName}. ` : "Cuando llegue el pago, hacemos el cambio. "}
            Si no lo completaste, en unos minutos puedes elegir otra vez.
        </p>
    </>
);

/**
 * Se acabó un producto: el cliente elige por cuál se lo cambian. Más caro y pagado con Yappy, paga
 * ahí mismo la diferencia; más barato, se coordina por WhatsApp.
 */
export const OrderChangePicker = ({ order, onChanged }: { order: OrderWithChange; onChanged: () => Promise<void> }) => {
    const { change } = order;
    const [choice, setChoice] = useState<IReplacementChoice | null>(null);
    const [isSending, setIsSending] = useState(false);
    const [isYappyOnline, setIsYappyOnline] = useState(true);
    const [error, setError] = useState("");
    // El pago se abrió en esta pantalla: el botón de Yappy tiene que seguir montado hasta que termine
    const [paying, setPaying] = useState<"open" | "paid" | null>(null);
    const title = useRef<HTMLHeadingElement>(null);

    // La pantalla cambia sola mientras espera: que también lo anuncie el lector de pantalla
    useEffect(() => title.current?.focus(), []);

    const isYappyOrder = !order.paymentMethod || order.paymentMethod === "yappy";
    const difference = choice ? getChoiceDifference(change.pricing, choice) : null;
    const isYappyPayment = isYappyOrder && difference !== null && difference > 0;
    // Con tarjeta no hay cómo cobrar o devolver aparte
    const isByWhatsapp = difference !== null && (difference < 0 || (difference > 0 && order.paymentMethod === "card"));

    /** Manda la elección. Devuelve el pago por hacer cuando hay diferencia que pagar. */
    const choose = async () => {
        if (!choice || difference === null) return null;
        setIsSending(true);
        setError("");
        try {
            const result = await chooseOrderChange(order, toReplacement(choice), difference);
            if (result.result === "payment") return result.payment;
            await onChanged();
        } catch (requestError) {
            setError(getErrorText(requestError, "No pudimos hacer el cambio. Intenta otra vez."));
            // Otra persona del equipo pudo resolverlo mientras tanto
            void onChanged();
        } finally {
            setIsSending(false);
        }
        return null;
    };

    const createPayment = async (): Promise<IYappyPaymentSession | null> => {
        const payment = await choose();
        if (!payment) return null;
        setPaying("open");
        return { orderId: order.id, accessToken: "", ...payment };
    };

    const askByWhatsapp = async () => {
        setIsSending(true);
        setError("");
        try {
            await askOrderChangeByWhatsapp(order);
            await onChanged();
        } catch (requestError) {
            setError(getErrorText(requestError, "No pudimos avisarle al equipo. Escríbenos por WhatsApp."));
        } finally {
            setIsSending(false);
        }
    };

    if (change.isPaying && paying === null) return <PayingChange change={change} />;

    const missingName = change.quantity > 1 ? `${change.quantity} ${change.name}` : change.name;

    return (
        <div className="order-change">
            <h1 ref={title} tabIndex={-1} className="order-change__title">Se nos acabó {missingName}</h1>
            <p className="order-page__lede">Elige por cuál te lo cambiamos. Tu pedido te espera.</p>

            <ReplacementPicker missing={change} pricing={change.pricing} value={choice} onChange={setChoice} isDisabled={isSending || paying !== null} />

            <div className="order-change__foot">
                {error ? <p className="order-change__error" role="alert">{error}</p> : null}
                {paying === "paid" ? (
                    <p role="status">Recibimos tu pago. Estamos haciendo el cambio…</p>
                ) : choice && difference !== null && difference !== 0 ? (
                    <p>
                        {isByWhatsapp
                            ? `Cuesta ${formatPrice(Math.abs(difference))} ${difference < 0 ? "menos" : "más"}: coordinamos la diferencia por WhatsApp.`
                            : isYappyPayment
                              ? <>Va {choice.item.item_name}. Pagas solo la diferencia: <b>{formatPrice(difference)}</b></>
                              : <>Tu total sube a <b>{formatPrice(order.total + difference)}</b>. Pagas al recibir.</>}
                    </p>
                ) : null}

                {/* Montado aunque no se use: así ya cargó y se sabe si Yappy está en línea */}
                {isYappyOrder ? (
                    <div
                        className={`checkout__yappy${isYappyOnline ? "" : " checkout__yappy--off"}${isYappyPayment && paying !== "paid" ? "" : " checkout__yappy--hidden"}`}
                        aria-hidden={!isYappyPayment}
                    >
                        <YappyButton
                            onCreatePayment={createPayment}
                            onSuccess={() => {
                                setPaying("paid");
                                void onChanged();
                            }}
                            onError={() => {
                                setPaying(null);
                                setError("El pago no se completó y no se hizo ningún cobro. Intenta otra vez o elige otro producto.");
                            }}
                            onOnlineChange={setIsYappyOnline}
                        />
                    </div>
                ) : null}
                {isYappyPayment && !isYappyOnline ? <p role="status">Yappy no está disponible ahora. Hablémoslo por WhatsApp.</p> : null}

                {!isYappyPayment ? (
                    <button
                        type="button"
                        className={`button button--block ${isByWhatsapp ? "button--whatsapp" : "button--primary"}`}
                        disabled={!choice || isSending}
                        onClick={() => void choose()}
                    >
                        {isSending ? "Un momento…" : !choice ? "Elige un producto" : isByWhatsapp ? "Cambiar y seguir por WhatsApp" : `Cambiar por ${choice.item.item_name}`}
                    </button>
                ) : null}
                {paying === null ? (
                    <button type="button" className="order-change__chat" disabled={isSending} onClick={() => void askByWhatsapp()}>
                        Prefiero hablarlo por WhatsApp
                    </button>
                ) : null}
            </div>
        </div>
    );
};

/** El cambio ya respondido, arriba del pedido: falta hablarlo por WhatsApp, o ya quedó hecho. */
export const OrderChangeNotice = ({ order }: { order: IPublicOrder }) => {
    const change = order.change;
    if (!change || change.status === "waiting") return null;

    if (change.status === "whatsapp") {
        return (
            <div className="order-callout" role="status">
                <b>{change.newName ? `Elegiste ${change.newName}` : "Hablemos del cambio"}</b>
                <span>
                    {change.newName && change.difference
                        ? `Cuesta ${formatPrice(Math.abs(change.difference))} ${change.difference < 0 ? "menos" : "más"}. Coordinamos la diferencia por WhatsApp.`
                        : `Se nos acabó ${change.name}. Cuéntanos por WhatsApp qué prefieres.`}
                </span>
                <a
                    className="button button--whatsapp button--block"
                    href={getWhatsAppUrl(getCustomerChangeMessage(order.id, change))}
                    target="_blank"
                    rel="noopener"
                    onClick={() => trackEvent("whatsapp_click", "cambio-producto")}
                >
                    <PiWhatsappLogoBold aria-hidden /> Abrir WhatsApp
                </a>
            </div>
        );
    }

    // Ya listo o en camino, el aviso solo estorba: el pedido muestra lo que va
    if (order.readyAt || !change.newName) return null;
    return (
        <div className="order-change__done" role="status">
            <b>Listo, va {change.newName}</b>
            <span>Lo cambiamos por {change.name}.</span>
        </div>
    );
};
