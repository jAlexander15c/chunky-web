import "./promos.css";
import "./combo-sheet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "motion/react";
import { ResponsiveSheet, ResponsiveSheetBody, ResponsiveSheetClose, ResponsiveSheetTitle } from "./responsive-sheet";
import { Link } from "react-router";
import { PiArrowLeftBold, PiXBold } from "react-icons/pi";

import { useInventoryRevision } from "@/helpers/inventory-live";
import { fetchModifiersCached, hasSoldOutSelection } from "@/helpers/modifiers";
import { CartCheckout } from "./cart-checkout";
import type { CartStep } from "./cart-checkout";
import { ComboPhoto } from "./combo-photo";
import { useCart } from "./use-cart";
import { usePastaBuilder } from "./use-pasta-builder";
import { LiveItem } from "./live-item";
import { Mascot } from "./mascot";
import { QuantityStepper } from "./quantity-stepper";
import { Stamp } from "./stamp";

import { hasItemAvailableForSale, COMBO_LIMITS, formatCartLineDetails, formatPrice, getAvailableQuantity, getPromoLabel, getItemCartQuantity, getLineMax, getStockNote, isAcceptingOrders, isPastaOnlyNow, useCombos, useSettings } from "@/helpers";
import type { ICartLine, IPublicSettings } from "@/helpers";

/**
 * Lineas que ya no se venden hoy. Con solo pasta y bebidas quedan la pasta (lleva opciones) y las bebidas;
 * con el resto del menu se vende todo; los demas dias no hay pasta. Si aun no se sabe cual es la
 * categoria de bebidas no se quita nada.
 */
const getUnavailableLines = (lines: ICartLine[], settings: IPublicSettings) => {
    if (!settings.pastaMode) return lines.filter((line) => line.options);
    if (!isPastaOnlyNow(settings)) return [];
    if (!settings.beveragesCategoryId) return [];
    // Los combos no se quitan por el modo del día: su horario lo manda el API
    return lines.filter((line) => !line.combo && !line.options && line.item.category_id !== settings.beveragesCategoryId);
};

// La misma opción puede tener una receta distinta en cada bebida, incluso dentro de un combo.
const useSoldOutOptions = (lines: ICartLine[], isOpen: boolean) => {
    const revision = useInventoryRevision(isOpen && lines.length > 0);
    const [soldOut, setSoldOut] = useState<Map<string, string>>(new Map());
    useEffect(() => {
        if (!isOpen || !lines.length) return;
        let cancelled = false;
        const checks = lines.flatMap((line) => (line.combo?.choices ?? [line]).flatMap(({ item, modifiers }) => {
            const variantId = item.variants?.[0]?.variant_id;
            if (!modifiers?.length || !variantId) return [];
            const options = [...new Set(modifiers.map((choice) => choice.modifierOptionId))].sort().join(",");
            return fetchModifiersCached(false, variantId, options).then((available) => {
                const missing = modifiers.find((choice) => hasSoldOutSelection([choice], available));
                return missing ? [line.lineKey, missing.option] as const : null;
            });
        }));
        void Promise.all(checks).then((results) => {
            if (!cancelled) setSoldOut(new Map(results.filter((result) => result !== null)));
        });
        return () => { cancelled = true; };
    }, [lines, isOpen, revision]);
    return soldOut;
};

export const Cart = () => {
    const { lines, prices, isOpen, setIsOpen, setQuantity, removeUnavailable, removedNames, cartNotice, dismissRemoved } = useCart();
    const soldOutOptions = useSoldOutOptions(lines, isOpen);
    const { combos, isReady: areCombosReady } = useCombos();
    const { open: openPastaBuilder } = usePastaBuilder();
    const { settings, isReady } = useSettings();
    // Paso 1: lo que pides, la entrega y tus datos. Paso 2: el pago. Siempre arranca en el 1
    const [step, setStep] = useState<CartStep>(1);
    const bodyRef = useRef<HTMLDivElement>(null);
    // Aquí el checkout pinta el pie fijo (total + botón del paso), al final del cuerpo con scroll.
    const [footSlot, setFootSlot] = useState<HTMLElement | null>(null);
    // El checkout conserva estado, claves de reintento y listeners de Yappy aun con el cajón oculto.
    const [checkoutContainer] = useState(() => {
        const container = document.createElement("div");
        container.style.display = "contents";
        return container;
    });
    const mountCheckout = useCallback((node: HTMLDivElement | null) => {
        if (node && checkoutContainer.parentNode !== node) node.appendChild(checkoutContainer);
    }, [checkoutContainer]);
    const isStepFlow = lines.length > 0 && isAcceptingOrders(settings);
    if (step !== 1 && (!isOpen || !isStepFlow)) setStep(1);
    const changeStep = (next: CartStep) => {
        setStep(next);
        bodyRef.current?.scrollTo({ top: 0 });
    };

    // El carrito puede haberse armado antes de que cambiara el modo del dia: se quita lo que ya no se vende
    useEffect(() => {
        if (!isReady) return;
        const unavailable = getUnavailableLines(lines, settings);
        if (unavailable.length === 0) return;

        removeUnavailable(unavailable);
    }, [isReady, settings, lines, removeUnavailable]);

    // El aviso se muestra mientras el carrito esta abierto y se descarta al cerrarlo
    useEffect(() => {
        if (!isOpen) dismissRemoved();
    }, [isOpen, dismissRemoved]);

    const addAnotherPasta = () => {
        setIsOpen(false);
        openPastaBuilder();
    };

    return (
        <>
        <ResponsiveSheet open={isOpen} onOpenChange={setIsOpen} className="carrito" keepMounted>
            <header className="carrito__head">
                <span className="carrito__grip" aria-hidden />
                {step === 2 && (
                    <button type="button" className="icon-button carrito__back" aria-label="Volver a tu pedido" onClick={() => changeStep(1)}>
                        <PiArrowLeftBold aria-hidden />
                    </button>
                )}
                <ResponsiveSheetTitle asChild>
                    <h2 className="carrito__title">{step === 2 ? "Pago" : isStepFlow ? "Tu pedido" : "Tu carrito"}</h2>
                </ResponsiveSheetTitle>
                <ResponsiveSheetClose asChild>
                    <button type="button" className="icon-button carrito__close" aria-label="Cerrar carrito">
                        <PiXBold aria-hidden />
                    </button>
                </ResponsiveSheetClose>
            </header>

            <ResponsiveSheetBody ref={bodyRef} className="carrito__body">
                {removedNames.length > 0 && (
                    <div className="checkout__notice" role="status">
                        <strong>Quitamos de tu carrito: {removedNames.join(", ")}.</strong>
                        <span>{settings.pastaMode ? "Hoy solo vendemos pasta y bebidas." : "La pasta solo está disponible los días de pasta."}</span>
                    </div>
                )}

                {cartNotice && <div className="checkout__notice" role="status"><strong>{cartNotice}</strong></div>}

                {isStepFlow && (
                    <div className="carrito__steps">
                        <div className="carrito__bars" aria-hidden>
                            <span className="carrito__bar carrito__bar--on" />
                            <span className={`carrito__bar ${step === 2 ? "carrito__bar--on" : ""}`} />
                        </div>
                        <p className="carrito__step-label">Paso {step} de 2 · {step === 1 ? "Entrega y datos" : "Pago"}</p>
                    </div>
                )}

                {lines.length === 0 ? (
                    <div className="carrito__empty">
                        <Mascot className="carrito__empty-mascot" />
                        <p>Tu carrito está vacío.</p>
                        <Link to="/menu" className="text-link" onClick={() => setIsOpen(false)}>Ver el menú</Link>
                    </div>
                ) : (
                    <ul className="carrito__lines" hidden={step !== 1}>
                        {/* Lo que se agrega entra arriba y lo que se quita se va; las demás se reacomodan */}
                        <AnimatePresence initial={false} mode="popLayout">
                        {[...lines].reverse().map((line, index) => {
                            const liveCombo = line.combo ? combos.find((combo) => combo.id === line.combo!.comboId) : undefined;
                            // Sin la primera consulta no se sabe: no se marca como "ya no está" lo que aún no cargó
                            const missingOption = soldOutOptions.get(line.lineKey);
                            const soldOut = line.combo
                                ? line.combo.choices.some((choice) => !hasItemAvailableForSale(choice.item))
                                : !hasItemAvailableForSale(line.item);
                            const isComboGone = Boolean(line.combo) && areCombosReady && !liveCombo;
                            return (
                            <LiveItem as="li" surface="web" key={line.lineKey} className="carrito__line">
                                {line.combo ? (
                                    <ComboPhoto combo={liveCombo ?? { id: line.combo.comboId, imageVersion: null }} className="carrito__thumb" />
                                ) : (
                                <Stamp
                                    src={line.item.image_url}
                                    alt=""
                                    size="sm"
                                    rotate={index % 2 === 0 ? -4 : 4}
                                    className="carrito__thumb"
                                />
                                )}
                                <div className="carrito__info">
                                    <span className="carrito__name">{line.combo && <span className="carrito__badge">Combo</span>}{line.combo ? line.combo.name : line.item.item_name}</span>
                                    {formatCartLineDetails(line) && (
                                        <span className="carrito__options">{formatCartLineDetails(line)}</span>
                                    )}
                                    {prices[line.lineKey]?.promo && <small className="promo-note">{getPromoLabel(prices[line.lineKey].promo!)} · {prices[line.lineKey].promo!.name}</small>}
                                    {prices[line.lineKey]?.hasOddUnit && <small className="promo-note">Agrega otra {line.item.item_name} y te sale gratis</small>}
                                    {isComboGone || soldOut || missingOption ? (
                                        <>
                                            <span className="carrito__gone" role="status">{soldOut ? "Agotado" : missingOption ? missingOption + " · Agotado" : "Ya no está a la venta a esta hora"}</span>
                                            <button type="button" className="carrito__remove" onClick={() => setQuantity(line.lineKey, 0)}>Quitar</button>
                                        </>
                                    ) : line.combo ? (
                                        <QuantityStepper
                                            size="sm"
                                            quantity={line.quantity}
                                            itemName={`Combo ${line.combo.name}`}
                                            onChange={(quantity) => setQuantity(line.lineKey, quantity)}
                                            max={COMBO_LIMITS.quantityMax}
                                        />
                                    ) : (
                                    <QuantityStepper
                                        size="sm"
                                        quantity={line.quantity}
                                        itemName={formatCartLineDetails(line) ? `${line.item.item_name} (${formatCartLineDetails(line)})` : line.item.item_name}
                                        onChange={(quantity) => setQuantity(line.lineKey, quantity)}
                                        max={getLineMax(lines, line.item, line.lineKey)}
                                        note={getStockNote(getAvailableQuantity(line.item), getItemCartQuantity(lines, line.item))}
                                    />
                                    )}
                                </div>
                                <span className="carrito__price">{prices[line.lineKey]?.discount > 0 && <del className="promo-original">{formatPrice(prices[line.lineKey].subtotal)}</del>}{formatPrice(prices[line.lineKey]?.total ?? 0)}</span>
                            </LiveItem>
                            );
                        })}
                        </AnimatePresence>
                    </ul>
                )}

                {settings.pastaMode && settings.pasta && lines.length > 0 && step === 1 && (
                    <button type="button" className="text-link carrito__more" onClick={addAnotherPasta}>
                        Armar otra pasta
                    </button>
                )}

                {/* Datos y pago dentro del area con scroll; el total y el botón del paso van en el pie fijo de abajo */}
                {lines.length > 0 && <div ref={mountCheckout} style={{ display: "contents" }} />}
            </ResponsiveSheetBody>
        </ResponsiveSheet>
        {lines.length > 0 && createPortal(<>
            <CartCheckout step={step} onStepChange={changeStep} footSlot={footSlot} />
            <div ref={setFootSlot} className="carrito__dock" />
        </>, checkoutContainer)}
        </>
    );
};
