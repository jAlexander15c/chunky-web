import { Suspense, lazy, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router";
import { useReducedMotion } from "motion/react";
import { PiCheckBold, PiCheckCircleBold, PiCreditCardBold, PiDeviceMobileBold, PiHandCoinsBold, PiMapPinBold, PiWhatsappLogoBold } from "react-icons/pi";

import { AnimatedPrice } from "./animated-price";
import { useCart } from "./use-cart";
import { YappyButton } from "./yappy-button";

import {
    CARD_MIN_TOTAL,
    DEFAULT_CARD_SERVICE_FEE,
    HttpError,
    buildWhatsappOrderMessage,
    createCardOrder,
    createIdempotencyKey,
    createOrder,
    createWhatsappOrder,
    formatPhone,
    formatPrice,
    getCartCount,
    fetchCombosCached,
    fetchPromosCached,
    getPromoCart,
    getCheckoutErrors,
    getClosedLabel,
    getDeliveryReach,
    getFirstCheckoutErrorId,
    getMapsUrl,
    getMissingFieldsSummary,
    getOpeningHoursRows,
    getPhoneDigits,
    getWhatsAppUrl,
    isAcceptingOrders,
    parseMoney,
    readCheckoutDraft,
    rememberOrderAccess,
    saveCheckoutDraft,
    setLastOrderId,
    useSettings,
    trackEvent,
    isPastaDeliveryOnly,
} from "@/helpers";
import type { CheckoutErrors, Fulfillment, ICheckoutForm, OrderPaymentMethod } from "@/helpers";

// El mapa para marcar el punto de entrega: Leaflet va en su propio chunk, como el del seguimiento
const LocationPicker = lazy(() => import("./location-picker"));

const EMPTY_FORM: ICheckoutForm = {
    customerName: "",
    customerPhone: "",
    hasOtherWhatsapp: false,
    whatsappPhone: "",
    note: "",
    fulfillment: "pickup",
    deliveryAddress: "",
    deliveryDetails: "",
    deliveryLat: null,
    deliveryLng: null,
    isForSomeoneElse: false,
    privacyConsent: false,
};

/** Campos de texto del formulario (los demas son un casillero o coordenadas). */
type TextField = "customerName" | "customerPhone" | "whatsappPhone" | "note" | "deliveryAddress" | "deliveryDetails";

const MAX_DETAILS_LENGTH = 200;
const GEOLOCATION_TIMEOUT_MS = 10000;

// Seis decimales son ~11 cm: de sobra para encontrar una puerta
const roundCoordinate = (value: number) => Math.round(value * 1e6) / 1e6;

/**
 * El formulario completo sobrevive a cerrar y abrir el carrito, pero solo en memoria: la dirección,
 * la ubicación y la nota se pierden al recargar. Lo que sobrevive a una recarga es el borrador corto.
 */
const formInMemory: { current: ICheckoutForm | null } = { current: null };

const readStoredForm = (): ICheckoutForm => formInMemory.current ?? { ...EMPTY_FORM, ...readCheckoutDraft() };

const FULFILLMENT_OPTIONS: { value: Fulfillment; label: string; detail: string }[] = [
    { value: "pickup", label: "Retiro en el local", detail: "Pasas a buscarlo" },
    { value: "delivery", label: "Delivery", detail: "Envío gratis" },
];

// WhatsApp no es una forma de pagar: es pagar al recibir, coordinado por ahí. El valor interno no cambia
const PAYMENT_OPTIONS: { value: OrderPaymentMethod; label: string; detail: string; when: string }[] = [
    { value: "yappy", label: "Yappy", detail: "Te llega la solicitud al celular", when: "Pagas ahora" },
    { value: "card", label: "Tarjeta", detail: "Visa o Mastercard", when: "Pagas ahora" },
    { value: "whatsapp", label: "Al recibir", detail: "Efectivo, Yappy o tarjeta al entregar", when: "Después" },
];

/** Los dos pasos del carrito: 1 entrega y datos, 2 pago. */
export type CartStep = 1 | 2;

interface ICartCheckoutProps {
    step: CartStep;
    onStepChange: (step: CartStep) => void;
    /** Donde el carrito deja el pie fijo (total + botón del paso); hasta que existe no se pinta. */
    footSlot: HTMLElement | null;
}

/** Datos del cliente (paso 1) y pago (paso 2), con Yappy, con tarjeta o al recibir (coordinado por WhatsApp). */
export const CartCheckout = ({ step, onStepChange, footSlot }: ICartCheckoutProps) => {
    const { lines, total, subtotal, discount, comboSavings, setIsOpen, removeCombos } = useCart();
    const navigate = useNavigate();
    const reduceMotion = useReducedMotion();
    const { settings } = useSettings();
    const [form, setForm] = useState<ICheckoutForm>(readStoredForm);
    // El dia de solo pasta y bebidas todo pedido es con entrega a domicilio y no rige el horario semanal.
    // Los demas dias (tambien el de pasta con el resto del menu) el cliente elige solo si el delivery
    // esta activo; si no, es para retirar.
    const isDeliveryOnly = isPastaDeliveryOnly(settings);
    const canChooseDelivery = settings.deliveryMode && !isDeliveryOnly;
    const requiresDelivery = isDeliveryOnly || (canChooseDelivery && form.fulfillment === "delivery");
    const isBarOpen = isAcceptingOrders(settings);

    const [errors, setErrors] = useState<CheckoutErrors>({});
    const [paymentError, setPaymentError] = useState<string | null>(null);
    const [isYappyOnline, setIsYappyOnline] = useState(true);
    const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>("yappy");
    // La tarjeta se ofrece solo con el interruptor del tablero encendido
    const isCardEnabled = Boolean(settings.cardPayments);
    const paymentOptions = PAYMENT_OPTIONS.filter((option) => option.value !== "card" || isCardEnabled);
    useEffect(() => {
        if (!isCardEnabled && paymentMethod === "card") setPaymentMethod("yappy");
    }, [isCardEnabled, paymentMethod]);
    const [cashText, setCashText] = useState("");
    const [isSendingWhatsapp, setIsSendingWhatsapp] = useState(false);
    const [isOpeningCard, setIsOpeningCard] = useState(false);
    const [isLocating, setIsLocating] = useState(false);
    const [locationError, setLocationError] = useState<string | null>(null);
    // Quien no quiere (o no puede) compartir su ubicación marca su casa en el mapa
    const [isPinningHome, setIsPinningHome] = useState(false);
    const orderIdRef = useRef<string | null>(null);
    // Se repite en los reintentos (doble toque, red que falla) y se renueva cuando el pedido sale
    const idempotencyKeyRef = useRef<string | null>(null);

    useEffect(() => {
        formInMemory.current = form;
        saveCheckoutDraft(form);
    }, [form]);

    // El checkout empieza cuando escribe el primer dato, no al ver el carrito
    const hasStartedRef = useRef(false);
    const markCheckoutStart = () => {
        if (hasStartedRef.current) return;
        hasStartedRef.current = true;
        trackEvent("checkout_start");
    };

    const updateField = (field: TextField) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        markCheckoutStart();
        const value = field === "customerPhone" || field === "whatsappPhone"
            ? formatPhone(event.target.value)
            : event.target.value;
        setForm((current) => ({ ...current, [field]: value }));
        setErrors((current) => ({ ...current, [field]: undefined }));
    };

    const chooseFulfillment = (fulfillment: Fulfillment) => {
        setForm((current) => ({ ...current, fulfillment }));
        setErrors((current) => ({ ...current, deliveryAddress: undefined, deliveryLocation: undefined }));
        setPaymentError(null);
    };

    const togglePrivacyConsent = (event: ChangeEvent<HTMLInputElement>) => {
        setForm((current) => ({ ...current, privacyConsent: event.target.checked }));
        setErrors((current) => ({ ...current, privacyConsent: undefined }));
    };

    const toggleOtherWhatsapp =(event: ChangeEvent<HTMLInputElement>) => {
        setForm((current) => ({ ...current, hasOtherWhatsapp: event.target.checked }));
        setErrors((current) => ({ ...current, whatsappPhone: undefined }));
    };

    /**
     * Guarda la ubicacion del celular: con ella se sabe si llegamos. Si el navegador no la da,
     * se abre el mapa para marcar la casa a mano. Para otra persona se marca dónde recibe.
     */
    const captureLocation = () => {
        setLocationError(null);
        if (!navigator.geolocation) {
            setLocationError("Tu navegador no comparte la ubicación. Marca tu casa en el mapa o elige retirar.");
            setIsPinningHome(true);
            return;
        }

        setIsLocating(true);
        navigator.geolocation.getCurrentPosition(
            (position) => {
                setForm((current) => ({
                    ...current,
                    deliveryLat: roundCoordinate(position.coords.latitude),
                    deliveryLng: roundCoordinate(position.coords.longitude),
                }));
                setErrors((current) => ({ ...current, deliveryLocation: undefined }));
                setIsLocating(false);
            },
            (error) => {
                if (error.code === error.PERMISSION_DENIED) {
                    setLocationError("No tenemos permiso para ver tu ubicación. Marca tu casa en el mapa o elige retirar.");
                    setIsPinningHome(true);
                } else {
                    setLocationError("No pudimos ubicarte. Intenta de nuevo o marca tu casa en el mapa.");
                }
                setIsLocating(false);
            },
            { enableHighAccuracy: true, timeout: GEOLOCATION_TIMEOUT_MS, maximumAge: 60000 }
        );
    };

    const clearLocation = () => setForm((current) => ({ ...current, deliveryLat: null, deliveryLng: null }));

    const startPinningHome = () => {
        setLocationError(null);
        setIsPinningHome(true);
    };

    // Vuelve a "Usar mi ubicación": el pin marcado a mano no vale como ubicación del celular
    const stopPinningHome = () => {
        setIsPinningHome(false);
        setLocationError(null);
        clearLocation();
    };

    // Para otra persona no se mide a quien pide: marca en el mapa dónde recibe. Se paga con cualquier método
    const isForSomeoneElse = requiresDelivery && form.isForSomeoneElse;
    const toggleForSomeoneElse = (event: ChangeEvent<HTMLInputElement>) => {
        const checked = event.target.checked;
        // El punto cambia de dueño: la ubicación de quien pide no sirve como pin de quien recibe, ni al revés
        setForm((current) => ({ ...current, isForSomeoneElse: checked, deliveryLat: null, deliveryLng: null }));
        setErrors((current) => ({ ...current, deliveryLocation: undefined }));
        setLocationError(null);
        setIsPinningHome(false);
        setPaymentError(null);
    };

    const markPoint = (point: { lat: number; lng: number }) => {
        setForm((current) => ({ ...current, deliveryLat: point.lat, deliveryLng: point.lng }));
        setErrors((current) => ({ ...current, deliveryLocation: undefined }));
        setPaymentError(null);
    };

    // El punto se marcó en el mapa (no es la ubicación del celular)
    const isMapPoint = isForSomeoneElse || isPinningHome;
    // Con el punto (su ubicación o el pin), a cuántos km queda y si el delivery llega (el API mide igual)
    const reach = requiresDelivery && form.deliveryLat !== null && form.deliveryLng !== null
        ? getDeliveryReach(settings.store, { lat: form.deliveryLat, lng: form.deliveryLng })
        : null;
    const reachError = reach?.reach === "out"
        ? `${isMapPoint ? "Ese punto queda" : "Estás"} a ${reach.km} km: el delivery llega hasta ${settings.store?.deliveryMaxKm ?? 20} km. Puedes elegir retirar.`
        : null;

    // "Pagas con": solo al recibir, opcional, y tiene que alcanzar para el total
    // Con tarjeta se suma el servicio web; el API calcula lo mismo y es lo que cobra PagueloFacil
    const cardServiceFee = settings.cardServiceFee ?? DEFAULT_CARD_SERVICE_FEE;
    const cardTotal = Math.round((total + cardServiceFee) * 100) / 100;
    const isCardAvailable = cardTotal + 0.005 >= CARD_MIN_TOTAL;
    const cashTendered = parseMoney(cashText);
    const cashError = paymentMethod !== "whatsapp" || !cashText.trim()
        ? null
        : cashTendered === null
          ? "Escribe un monto, por ejemplo 20."
          : cashTendered + 0.005 < total ? `Con ${formatPrice(cashTendered)} no alcanza: el total es ${formatPrice(total)}.` : null;

    /** Lleva al primer dato que falta: el error queda arriba del botón y en el teléfono no se ve. */
    const focusFirstError = (formErrors: CheckoutErrors, isPaymentStep = true) => {
        const targetId = getFirstCheckoutErrorId(formErrors)
            ?? (isPaymentStep ? (cashError ? "checkout-cash" : null) : (reachError ? "checkout-location" : null));
        if (!targetId) return;
        // Espera a que se pinten los mensajes de error para que el scroll caiga en su lugar
        window.requestAnimationFrame(() => {
            const target = document.getElementById(targetId);
            if (!target) return;
            target.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
            target.focus({ preventScroll: true });
        });
    };

    /** Revisa todo lo que no deja enviar el pedido. true si se puede seguir. */
    const validateCheckout = () => {
        const formErrors = getCheckoutErrors(form, requiresDelivery);
        setErrors(formErrors);
        if (reachError) setPaymentError(reachError);
        // Si algo del paso 1 dejó de valer (ej. pasó a ser solo delivery), se vuelve ahí a corregirlo
        const isBackToStepOne = step === 2 && (Object.keys(formErrors).length > 0 || Boolean(reachError));
        if (isBackToStepOne) onStepChange(1);
        focusFirstError(formErrors, !isBackToStepOne);
        return Object.keys(formErrors).length === 0 && !reachError && !cashError;
    };

    /** Continuar: mismas reglas de los datos que al pagar; si falta algo, lleva al primer campo con error. */
    const goToPayment = () => {
        markCheckoutStart();
        setPaymentError(null);
        const formErrors = getCheckoutErrors(form, requiresDelivery);
        setErrors(formErrors);
        if (Object.keys(formErrors).length > 0 || reachError) {
            focusFirstError(formErrors, false);
            return;
        }
        onStepChange(2);
    };

    /** 409 COMBO_UNAVAILABLE: se terminó la hora de un combo. Se quita del carrito y se avisa el nuevo total. */
    const removeUnavailableCombos = async (error: unknown) => {
        if (!(error instanceof HttpError) || error.status !== 409 || error.code !== "COMBO_UNAVAILABLE") return false;
        // El pedido no se creó: el reintento lleva otro contenido, así que lleva otra clave
        idempotencyKeyRef.current = null;
        try {
            const active = await fetchCombosCached(true);
            const goneIds = lines.flatMap((line) => line.combo && !active.some((combo) => combo.id === line.combo!.comboId) ? [line.combo.comboId] : []);
            const remaining = lines.filter((line) => !line.combo || !goneIds.includes(line.combo.comboId));
            const promos = await fetchPromosCached().catch(() => []);
            const nextTotal = getPromoCart(remaining, promos).total + (paymentMethod === "card" && remaining.length > 0 ? cardServiceFee : 0);
            const message = `${error.message} Lo sacamos del carrito; tu total ahora es ${formatPrice(nextTotal)}.`;
            removeCombos(goneIds, message);
            setPaymentError(message);
        } catch {
            setPaymentError(`${error.message} Revisa tu carrito y vuelve a pagar. No pudimos recargar los combos; intenta de nuevo.`);
        }
        return true;
    };

    const refreshChangedPromo = async (error: unknown) => {
        if (await removeUnavailableCombos(error)) return true;
        if (!(error instanceof HttpError) || error.status !== 409 || error.code !== "PROMO_CHANGED") return false;
        try {
            const next = await fetchPromosCached(true);
            const nextTotal = error.total ?? (getPromoCart(lines, next).total + (paymentMethod === "card" ? cardServiceFee : 0));
            setPaymentError(`Una promo cambió y el total ahora es ${formatPrice(nextTotal)}. Revisa y vuelve a pagar.`);
        } catch {
            setPaymentError(`${error.message} Revisa y vuelve a pagar. No pudimos recargar las promos; intenta de nuevo.`);
        }
        return true;
    };

    const createPayment = async () => {
        markCheckoutStart();
        trackEvent("pay_click");
        setPaymentError(null);
        if (!validateCheckout()) return null;

        try {
            idempotencyKeyRef.current ??= createIdempotencyKey();
            const session = await createOrder(lines, form, requiresDelivery, idempotencyKeyRef.current, total);
            idempotencyKeyRef.current = null;
            rememberOrderAccess(session.orderId, session.accessToken);
            orderIdRef.current = session.orderId;
            setLastOrderId(session.orderId);
            return session;
        } catch (error) {
            if (await refreshChangedPromo(error)) return null;
            setPaymentError(error instanceof HttpError && error.status < 500
                ? error.message
                : "No pudimos iniciar el pago con Yappy. Intenta de nuevo o elige pagar al recibir.");
            return null;
        }
    };

    /**
     * Guarda el pedido y lleva al cliente a la página de PagueloFacil. Al pagar, PagueloFacil lo devuelve
     * a nuestro API, que verifica el cobro y lo manda a /pedido. El carrito se vacía allá, al confirmarse.
     */
    const payWithCard = async () => {
        markCheckoutStart();
        trackEvent("pay_click", "card");
        setPaymentError(null);
        if (!validateCheckout()) return;

        setIsOpeningCard(true);
        try {
            idempotencyKeyRef.current ??= createIdempotencyKey();
            const session = await createCardOrder(lines, form, requiresDelivery, idempotencyKeyRef.current, cardTotal);
            idempotencyKeyRef.current = null;
            rememberOrderAccess(session.orderId, session.accessToken);
            setLastOrderId(session.orderId);
            // El siguiente pedido vuelve a pedir la casilla del aviso
            setForm((current) => ({ ...current, note: "", privacyConsent: false }));
            window.location.assign(session.paymentUrl);
        } catch (error) {
            if (await refreshChangedPromo(error)) { setIsOpeningCard(false); return; }
            setPaymentError(error instanceof HttpError && error.status < 500
                ? error.message
                : "No pudimos abrir el pago con tarjeta. Intenta de nuevo o paga con Yappy.");
            setIsOpeningCard(false);
        }
    };

    const goToOrder = () => {
        if (!orderIdRef.current) return;
        // El siguiente pedido vuelve a pedir la casilla del aviso
        setForm((current) => ({ ...current, note: "", privacyConsent: false }));
        setIsOpen(false);
        navigate(`/pedido/${orderIdRef.current}`);
    };

    const choosePaymentMethod = (method: OrderPaymentMethod) => {
        setPaymentMethod(method);
        setPaymentError(null);
    };

    // Sin Yappy queda pagar al recibir: el pedido se guarda igual y se coordina por WhatsApp
    const changeYappyOnline = (isOnline: boolean) => {
        setIsYappyOnline(isOnline);
        if (!isOnline) setPaymentMethod("whatsapp");
    };

    /**
     * Guarda el pedido para coordinar por WhatsApp y abre el chat con el resumen y el código.
     * El chat se abre antes de esperar al API: iOS bloquea las ventanas que no salen directo del toque.
     * Si igual se bloquea, /pedido tiene el botón para abrirlo.
     */
    const sendWhatsappOrder = async () => {
        markCheckoutStart();
        trackEvent("pay_click", "whatsapp");
        setPaymentError(null);
        if (!validateCheckout()) return;
        const tendered = cashText.trim() ? cashTendered : null;

        const chat = window.open("", "_blank");
        if (chat) chat.opener = null;
        setIsSendingWhatsapp(true);
        try {
            idempotencyKeyRef.current ??= createIdempotencyKey();
            const session = await createWhatsappOrder(lines, form, requiresDelivery, idempotencyKeyRef.current, tendered, total);
            idempotencyKeyRef.current = null;
            rememberOrderAccess(session.orderId, session.accessToken);
            setLastOrderId(session.orderId);
            trackEvent("whatsapp_order");

            const orderUrl = `${window.location.origin}/pedido/${session.orderId}`;
            const message = buildWhatsappOrderMessage(
                lines,
                requiresDelivery ? form : { ...form, deliveryAddress: "" },
                session.orderId,
                orderUrl,
                tendered,
                total
            );
            setCashText("");
            if (chat) chat.location.href = getWhatsAppUrl(message);

            orderIdRef.current = session.orderId;
            goToOrder();
        } catch (error) {
            chat?.close();
            if (await refreshChangedPromo(error)) return;
            setPaymentError(error instanceof HttpError && error.status < 500
                ? error.message
                : "No pudimos guardar tu pedido. Revisa tu conexión e intenta de nuevo.");
        } finally {
            setIsSendingWhatsapp(false);
        }
    };

    // Cerrado no se reciben pedidos, tampoco por WhatsApp: fuera de horario nadie los atiende
    if (!isBarOpen) {
        return (
            <div className="checkout">
                <div className="checkout__closed" role="status">
                    <strong className="checkout__closed-title script">Ahora estamos cerrados</strong>
                    <span className="checkout__closed-when">{getClosedLabel(settings)}</span>
                    <span>Vuelve a esa hora para hacer tu pedido.</span>
                    <dl className="checkout__closed-hours">
                        {getOpeningHoursRows(settings.openingHours).map((row) => (
                            <div key={row.days}>
                                <dt>{row.days}</dt>
                                <dd>{row.hours}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
                <Link to="/menu" className="button button--ghost button--block" onClick={() => setIsOpen(false)}>
                    Seguir viendo el menú
                </Link>
            </div>
        );
    }

    const missingSummary = getMissingFieldsSummary(errors);
    const isPhoneComplete = getPhoneDigits(form.customerPhone).length === 8;
    const amountDue = paymentMethod === "card" ? cardTotal : total;
    const paymentLabel = PAYMENT_OPTIONS.find((option) => option.value === paymentMethod)?.label ?? "";
    const itemCount = getCartCount(lines);

    const footer = (
        <div className="carrito__foot carrito__foot--sticky">
            {step === 1 && missingSummary && <div className="checkout__notice" role="alert">{missingSummary}</div>}
            {step === 2 && paymentError && (
                <div className="checkout__notice checkout__notice--error" role="alert">
                    <strong>{paymentError}</strong>
                    {paymentMethod !== "whatsapp" && <span>Si el problema sigue, elige pagar al recibir.</span>}
                </div>
            )}
            {step === 1 && discount + comboSavings > 0 && <div className="comanda__row promo-note"><span>{comboSavings > 0 ? "Ahorras con combos y promos" : "Ahorras con promos"}</span><span>−{formatPrice(discount + comboSavings)}</span></div>}
            <div className="carrito__total">
                <span>{step === 2 && paymentMethod !== "whatsapp" ? "Vas a pagar" : "Total"}</span>
                <AnimatedPrice value={step === 2 ? amountDue : total} className="carrito__total-value" />
            </div>

            {step === 1 && (
                <button type="button" className="button button--primary button--block" onClick={goToPayment}>
                    Continuar →
                </button>
            )}

            {/* El botón de Yappy sigue montado con otro método o paso: así se sabe si vuelve a estar en línea */}
            <div
                className={`checkout__yappy${isYappyOnline ? "" : " checkout__yappy--off"}${step === 2 && paymentMethod === "yappy" ? "" : " checkout__yappy--hidden"}`}
                aria-hidden={step !== 2 || paymentMethod !== "yappy"}
            >
                <YappyButton
                    onCreatePayment={createPayment}
                    onSuccess={goToOrder}
                    onError={() => setPaymentError("El pago con Yappy no se completó. No se hizo ningún cobro.")}
                    onOnlineChange={changeYappyOnline}
                />
            </div>

            {step === 2 && paymentMethod === "card" && (
                <button
                    type="button"
                    className="button button--primary button--block"
                    onClick={() => void payWithCard()}
                    disabled={isOpeningCard || !isCardAvailable}
                >
                    <PiCreditCardBold aria-hidden /> {isOpeningCard ? "Abriendo el pago…" : `Pagar con tarjeta · ${formatPrice(cardTotal)}`}
                </button>
            )}
            {step === 2 && paymentMethod === "whatsapp" && (
                <button
                    type="button"
                    className="button button--whatsapp button--block"
                    onClick={() => void sendWhatsappOrder()}
                    disabled={isSendingWhatsapp}
                >
                    <PiWhatsappLogoBold aria-hidden /> {isSendingWhatsapp ? "Guardando tu pedido…" : "Enviar pedido por WhatsApp"}
                </button>
            )}
        </div>
    );

    return (
        <div className="checkout">
            <div className="checkout__fields" hidden={step !== 1}>
                {canChooseDelivery ? (
                    <>
                        <p className="checkout__section">¿Cómo lo recibes?</p>
                        <div className="checkout__seals checkout__seals--two" role="radiogroup" aria-label="Cómo recibes tu pedido">
                            {FULFILLMENT_OPTIONS.map((option) => (
                                <label key={option.value} className="checkout__seal">
                                    <input
                                        type="radio"
                                        name="checkout-fulfillment"
                                        value={option.value}
                                        checked={form.fulfillment === option.value}
                                        onChange={() => chooseFulfillment(option.value)}
                                    />
                                    <span className="checkout__seal-check" aria-hidden><PiCheckBold /></span>
                                    <span className="checkout__seal-text">
                                        <span className="checkout__seal-label">{option.label}</span>
                                        <span className="checkout__seal-detail">{option.detail}</span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    </>
                ) : !isDeliveryOnly ? (
                    <p className="checkout__pickup">
                        <strong>Pedido para retirar en el local.</strong> Te avisamos cuando esté listo.
                    </p>
                ) : null}

                {requiresDelivery && (
                    <>
                        <p className="checkout__section">Entrega a domicilio</p>

                        <div className="field">
                            <label htmlFor="checkout-address" className="field__label">Dirección</label>
                            <input
                                id="checkout-address"
                                className="field__input"
                                autoComplete="street-address"
                                maxLength={200}
                                placeholder="Calle, edificio o casa, corregimiento"
                                value={form.deliveryAddress}
                                onChange={updateField("deliveryAddress")}
                                aria-invalid={Boolean(errors.deliveryAddress)}
                                aria-describedby={errors.deliveryAddress ? "checkout-address-error" : undefined}
                            />
                            {errors.deliveryAddress && <span id="checkout-address-error" className="field__error">{errors.deliveryAddress}</span>}
                        </div>

                        <div className="field">
                            <label htmlFor="checkout-details" className="field__label">
                                Detalles para el repartidor <span className="field__optional">(opcional)</span>
                            </label>
                            <textarea
                                id="checkout-details"
                                className="field__input field__input--area"
                                rows={2}
                                maxLength={MAX_DETAILS_LENGTH}
                                placeholder="Ej. apto 12B, portón negro, llamar al llegar"
                                value={form.deliveryDetails}
                                onChange={updateField("deliveryDetails")}
                            />
                            <span className="field__help field__counter">{form.deliveryDetails.length}/{MAX_DETAILS_LENGTH}</span>
                        </div>

                        <label className="field__check" htmlFor="checkout-for-someone-else">
                            <input
                                id="checkout-for-someone-else"
                                type="checkbox"
                                checked={form.isForSomeoneElse}
                                onChange={toggleForSomeoneElse}
                            />
                            Es para otra persona
                        </label>

                        {/* Aquí aterriza el foco cuando falta el punto de entrega */}
                        <div id="checkout-location" className="checkout__where" tabIndex={-1}>
                            {isMapPoint ? (
                                <>
                                    <p className="checkout__section">{isForSomeoneElse ? "¿Dónde recibe?" : "Marca tu casa en el mapa"}</p>
                                    {locationError && !isForSomeoneElse && (
                                        <div className="checkout__notice" role="status">
                                            <strong>No pudimos usar tu ubicación.</strong>
                                            <span>{locationError}</span>
                                        </div>
                                    )}
                                    <Suspense fallback={<div className="delivery-map delivery-map--loading location-picker__map" />}>
                                        <LocationPicker
                                            value={form.deliveryLat !== null && form.deliveryLng !== null ? { lat: form.deliveryLat, lng: form.deliveryLng } : null}
                                            store={settings.store?.location ?? null}
                                            onChange={markPoint}
                                        />
                                    </Suspense>
                                    {reach && reach.reach !== "out" && (
                                        <div className="checkout__location" role="status">
                                            <PiCheckCircleBold aria-hidden />
                                            <span>Pin marcado · a {reach.km} km del local</span>
                                        </div>
                                    )}
                                    {!isForSomeoneElse && (
                                        <button type="button" className="checkout__help" onClick={stopPinningHome}>
                                            <PiMapPinBold aria-hidden /> Mejor uso mi ubicación
                                        </button>
                                    )}
                                </>
                            ) : form.deliveryLat !== null && form.deliveryLng !== null ? (
                                <div className="checkout__location" role="status">
                                    <PiCheckCircleBold aria-hidden />
                                    <span>Ubicación guardada{reach ? ` · a ${reach.km} km del local` : ""}</span>
                                    <a href={getMapsUrl(form.deliveryLat, form.deliveryLng)} target="_blank" rel="noopener noreferrer">Ver en Maps</a>
                                    <button type="button" className="checkout__location-clear" onClick={clearLocation}>Quitar</button>
                                </div>
                            ) : (
                                <>
                                    <button type="button" className="button button--ghost button--block" onClick={captureLocation} disabled={isLocating}>
                                        <PiMapPinBold aria-hidden /> {isLocating ? "Buscando tu ubicación…" : "Usar mi ubicación"}
                                    </button>
                                    <button type="button" className="checkout__help" onClick={startPinningHome}>
                                        Prefiero marcar mi casa en el mapa
                                    </button>
                                    {locationError && <span className="field__error" role="alert">{locationError}</span>}
                                </>
                            )}
                        </div>
                        {errors.deliveryLocation && (
                            <span className="field__error" role="alert">{errors.deliveryLocation}</span>
                        )}
                        {reach?.reach === "far" && (
                            <p className="checkout__reach checkout__reach--far" role="status">
                                {isMapPoint ? "Ese punto queda" : "Estás"} a {reach.km} km: llegamos, pero puede tardar un poco más.
                            </p>
                        )}
                        {reachError && <p className="checkout__reach checkout__reach--out" role="alert">{reachError}</p>}
                    </>
                )}

                <p className="checkout__section">Contacto</p>

                <div className="field">
                    <label htmlFor="checkout-name" className="field__label">Tu nombre</label>
                    <input
                        id="checkout-name"
                        className="field__input"
                        autoComplete="given-name"
                        maxLength={60}
                        value={form.customerName}
                        onChange={updateField("customerName")}
                        aria-invalid={Boolean(errors.customerName)}
                        aria-describedby={errors.customerName ? "checkout-name-error" : undefined}
                    />
                    {errors.customerName && <span id="checkout-name-error" className="field__error">{errors.customerName}</span>}
                </div>

                <div className="field">
                    <label htmlFor="checkout-phone" className="field__label">
                        Tu celular
                    </label>
                    <div className="field__phone">
                        <span className="field__prefix" aria-hidden>+507</span>
                        <input
                            id="checkout-phone"
                            className="field__input"
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel-national"
                            placeholder="6123-4567"
                            value={form.customerPhone}
                            onChange={updateField("customerPhone")}
                            aria-invalid={Boolean(errors.customerPhone)}
                            aria-describedby="checkout-phone-help"
                        />
                    </div>
                    <span id="checkout-phone-help" className={errors.customerPhone ? "field__error" : "field__help"}>
                        {errors.customerPhone ?? "Te escribimos a este número para confirmar el pedido. Con Yappy, aquí te llega la solicitud de pago."}
                    </span>
                </div>

                <label className="field__check" htmlFor="checkout-other-whatsapp">
                    <input
                        id="checkout-other-whatsapp"
                        type="checkbox"
                        checked={form.hasOtherWhatsapp}
                        onChange={toggleOtherWhatsapp}
                    />
                    Mi WhatsApp es otro número
                </label>

                {form.hasOtherWhatsapp && (
                    <div className="field">
                        <label htmlFor="checkout-whatsapp" className="field__label">WhatsApp</label>
                        <div className="field__phone">
                            <span className="field__prefix" aria-hidden>+507</span>
                            <input
                                id="checkout-whatsapp"
                                className="field__input"
                                type="tel"
                                inputMode="numeric"
                                placeholder="6123-4567"
                                value={form.whatsappPhone}
                                onChange={updateField("whatsappPhone")}
                                aria-invalid={Boolean(errors.whatsappPhone)}
                                aria-describedby={errors.whatsappPhone ? "checkout-whatsapp-error" : undefined}
                            />
                        </div>
                        {errors.whatsappPhone && <span id="checkout-whatsapp-error" className="field__error">{errors.whatsappPhone}</span>}
                    </div>
                )}

                <div className="field">
                    <label htmlFor="checkout-note" className="field__label">Nota del pedido <span className="field__optional">(opcional)</span></label>
                    <textarea
                        id="checkout-note"
                        className="field__input field__input--area"
                        rows={2}
                        maxLength={200}
                        placeholder="Ej. sin nueces, paso a las 10:30"
                        value={form.note}
                        onChange={updateField("note")}
                    />
                </div>

                <div className="checkout__privacy">
                    <label className="field__check checkout__consent" htmlFor="checkout-privacy">
                        <input
                            id="checkout-privacy"
                            type="checkbox"
                            checked={form.privacyConsent}
                            onChange={togglePrivacyConsent}
                            aria-invalid={Boolean(errors.privacyConsent)}
                            aria-describedby={errors.privacyConsent ? "checkout-privacy-error" : undefined}
                        />
                        <span>
                            Acepto el{" "}
                            <a href="/privacidad" target="_blank" rel="noopener">aviso de privacidad</a>: usan mi
                            nombre y celular para preparar y entregar mi pedido y guardar mis compras.
                        </span>
                    </label>
                    {errors.privacyConsent && (
                        <span id="checkout-privacy-error" className="field__error">{errors.privacyConsent}</span>
                    )}
                </div>
            </div>

            {/* Paso 2: el pago. Sigue montado en el paso 1 (oculto) para no perder lo que se eligió */}
            <div className="checkout__step" hidden={step !== 2}>
            <div className="checkout__recap">
                <span>
                    <strong>{requiresDelivery ? "Delivery" : "Retiro en el local"}{form.customerName.trim() ? ` · ${form.customerName.trim()}` : ""}</strong>
                    <small>{itemCount === 1 ? "1 producto" : `${itemCount} productos`}</small>
                </span>
                <b>{formatPrice(total)}</b>
            </div>

            <div className="checkout__fields">
                <p className="checkout__section">¿Cuándo pagas?</p>
                <div className="checkout__seals" role="radiogroup" aria-label="Cuándo pagas">
                    {paymentOptions.map((option) => (
                        <label key={option.value} className="checkout__seal checkout__seal--row">
                            <input
                                type="radio"
                                name="checkout-payment"
                                value={option.value}
                                checked={paymentMethod === option.value}
                                disabled={option.value === "card" && !isCardAvailable}
                                onChange={() => choosePaymentMethod(option.value)}
                            />
                            <span className="checkout__seal-check" aria-hidden><PiCheckBold /></span>
                            <span className="checkout__seal-text">
                                <span className="checkout__seal-label">{option.label}</span>
                                <span className="checkout__seal-detail">
                                    {option.value === "card"
                                        ? isCardAvailable ? `+${formatPrice(cardServiceFee)} servicio web` : `Mínimo ${formatPrice(CARD_MIN_TOTAL)}`
                                        : option.detail}
                                </span>
                            </span>
                            <span className={`checkout__seal-when${option.value === "whatsapp" ? " checkout__seal-when--later" : ""}`}>{option.when}</span>
                        </label>
                    ))}
                </div>

                {paymentMethod === "whatsapp" && (
                    <div className="field">
                        <label htmlFor="checkout-cash" className="field__label">
                            Si pagas en efectivo, ¿con cuánto? <span className="field__optional">(opcional)</span>
                        </label>
                        <div className="field__phone">
                            <span className="field__prefix" aria-hidden>$</span>
                            <input
                                id="checkout-cash"
                                className="field__input"
                                type="text"
                                inputMode="decimal"
                                placeholder="Ej. 20"
                                value={cashText}
                                onChange={(event) => setCashText(event.target.value)}
                                aria-invalid={Boolean(cashError)}
                                aria-describedby="checkout-cash-help"
                            />
                        </div>
                        <span id="checkout-cash-help" className={cashError ? "field__error" : "field__help"}>
                            {cashError ?? (cashTendered !== null && cashTendered > total + 0.005
                                ? `Vuelto ${formatPrice(cashTendered - total)}: el repartidor lleva el cambio justo.`
                                : "Así el repartidor lleva el cambio justo.")}
                        </span>
                    </div>
                )}
            </div>

            {/* La comanda antes de pagar: el monto queda junto al botón de abajo */}
            <section className="comanda" aria-label="Tu comanda">
                <div className="comanda__top">
                    <span>Tu comanda</span>
                    <span>{requiresDelivery ? "Delivery" : "Retiro en el local"}</span>
                </div>
                <div className="comanda__rows">
                    <div className="comanda__row">
                        <span>{itemCount === 1 ? "1 producto" : `${itemCount} productos`}</span>
                        <span>{formatPrice(subtotal)}</span>
                    </div>
                    {discount > 0 && <div className="comanda__row promo-note"><span>Ahorras con promos</span><span>−{formatPrice(discount)}</span></div>}
                    {paymentMethod === "card" && cardServiceFee > 0 && (
                        <div className="comanda__row">
                            <span>Servicio web (tarjeta)</span>
                            <span>{formatPrice(cardServiceFee)}</span>
                        </div>
                    )}
                    <div className="comanda__row">
                        <span>Pago</span>
                        <span>{paymentMethod === "whatsapp" ? "Al recibir" : `${paymentLabel}, ahora`}</span>
                    </div>
                </div>
                <div className="comanda__perf" aria-hidden />
                <div className="comanda__pay">
                    <div className="comanda__due">
                        <span>{paymentMethod === "whatsapp" ? "Pagas al recibir" : "Vas a pagar"}</span>
                        <strong>{formatPrice(amountDue)}</strong>
                    </div>

                    {paymentMethod === "yappy" && isYappyOnline && isPhoneComplete && (
                        <p className="comanda__to">
                            <PiDeviceMobileBold aria-hidden />
                            <span>La solicitud llega al <b>{form.customerPhone}</b></span>
                        </p>
                    )}

                    {!isYappyOnline && paymentMethod === "yappy" && (
                        <div className="checkout__notice">
                            <strong>Yappy no está disponible en este momento.</strong>
                            <span>Elige pagar al recibir: guardamos tu pedido y lo coordinamos por WhatsApp.</span>
                        </div>
                    )}

                    {paymentMethod === "card" ? (
                        <>
                            <p className="carrito__hint">
                                Te llevamos a la página segura de PagueloFacil para pagar con Visa o Mastercard, y vuelves aquí a ver tu pedido.
                            </p>
                        </>
                    ) : paymentMethod === "yappy" ? (
                        isYappyOnline ? (
                            <p className="carrito__hint">
                                Abre Yappy, busca la solicitud de Chunky Bites por {formatPrice(total)} y apruébala. Tienes 5 minutos.
                            </p>
                        ) : null
                    ) : (
                        <>
                            <p className="carrito__hint">
                                Guardamos tu pedido y se abre WhatsApp con el resumen. Te confirmamos por ahí y pagas al recibir.
                            </p>
                        </>
                    )}
                </div>
            </section>

            {paymentMethod !== "whatsapp" && (paymentMethod === "card" || isYappyOnline) && (
                <button type="button" className="checkout__help" onClick={() => choosePaymentMethod("whatsapp")}>
                    <PiHandCoinsBold aria-hidden /> ¿Problemas para pagar? Págalo al recibir
                </button>
            )}
            </div>

            {footSlot && createPortal(footer, footSlot)}
        </div>
    );
};
