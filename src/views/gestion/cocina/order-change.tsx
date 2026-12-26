import { useState } from "react";

import { FullSheet, ProductPhoto, ReplacementPicker } from "@/components";
import { formatChangeTimeLeft, formatPrice, getChangeMoneyNote, getChoiceDifference, getCustomerWhatsAppUrl, getStaffChangeMessage, isChangeForTeam, toReplacement } from "@/helpers";
import type { IKitchenOrder, IReplacement, IReplacementChoice, IStaffOrderChange } from "@/helpers";
import { useFullMenu } from "@/hooks/useFullMenu";
import { getLineDetails, isChangeableLine } from "./helpers";

interface IOrderChangePanelProps {
    order: IKitchenOrder;
    change: IStaffOrderChange;
    now: number;
    isWorking: boolean;
    onWithdraw: () => void;
    /** Anota lo acordado: con el producto que ya eligió el cliente, o abre la hoja para elegirlo. */
    onSettle: () => void;
    onOpenSettle: () => void;
}

/** En qué va el cambio de producto, dentro de la tarjeta del pedido. */
export const OrderChangePanel = ({ order, change, now, isWorking, onWithdraw, onSettle, onOpenSettle }: IOrderChangePanelProps) => {
    if (change.status === "done") {
        if (!change.newName) return null;
        return (
            <p className="ord-change ord-change--done">
                {change.newName} en lugar de {change.name} · {getChangeMoneyNote(change.difference, order)}
            </p>
        );
    }

    if (change.isPaying) {
        return (
            <p className="ord-change" role="status">
                {change.newName ? `Eligió ${change.newName}. ` : ""}Está pagando la diferencia
                {change.difference ? ` (${formatPrice(change.difference)})` : ""} por Yappy.
            </p>
        );
    }

    if (!isChangeForTeam(change, now)) {
        return (
            <>
                <p className="ord-change" role="status">
                    Le pedimos cambiar {change.quantity > 1 || (order.lines[change.lineIndex]?.quantity ?? 1) > 1 ? `${change.quantity} ` : ""}{change.name}. Está eligiendo. Quedan <b className="ops-num">{formatChangeTimeLeft(change.expiresAt, now)}</b>.
                </p>
                <button type="button" className="ges-btn ges-btn--block" disabled={isWorking} onClick={onWithdraw}>Retirar la solicitud</button>
            </>
        );
    }

    const hasChosen = change.status === "whatsapp" && Boolean(change.newName);
    const reason = change.status === "waiting"
        ? "No respondió en 5 minutos."
        : hasChosen
          ? `Eligió ${change.newName}${change.difference ? `, que cuesta ${formatPrice(Math.abs(change.difference))} ${change.difference < 0 ? "menos" : "más"}` : ""}.`
          : "Prefiere acordarlo por WhatsApp.";
    const message = getStaffChangeMessage(order, change);
    const phone = order.whatsappPhone ?? order.customerPhone;

    return (
        <>
            <p className="ord-change" role="status">{reason}{phone ? " Escríbele por WhatsApp." : ""}</p>
            <p className="ord-change__text">«{message}»</p>
            {phone ? (
                <a className="ges-btn ges-btn--block ord-wa" href={getCustomerWhatsAppUrl(phone, message)} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>
            ) : null}
            <button type="button" className="ges-btn ges-btn--block" disabled={isWorking} onClick={hasChosen ? onSettle : onOpenSettle}>
                {hasChosen ? `Acordado: va ${change.newName}` : "Anotar lo acordado"}
            </button>
            {/* Si por chat terminaron en otro producto que el que había elegido */}
            {hasChosen ? (
                <button type="button" className="ord-link" disabled={isWorking} onClick={onOpenSettle}>Acordamos otro producto</button>
            ) : null}
            <button type="button" className="ord-link" disabled={isWorking} onClick={onWithdraw}>Sí hay {change.name}: seguir sin cambio</button>
        </>
    );
};

interface IMissingSheetProps {
    order: IKitchenOrder;
    onClose: () => void;
    onSend: (input: { lineIndex: number; variantId: string; quantity: number }) => void;
}

/** "¿Qué no hay?": el equipo solo marca lo que falta; el reemplazo lo elige el cliente. */
export const MissingProductSheet = ({ order, onClose, onSend }: IMissingSheetProps) => {
    const { items } = useFullMenu();
    const lines = order.lines.map((line, lineIndex) => ({ line, lineIndex })).filter(({ line }) => isChangeableLine(line));
    // Con un solo producto no hay nada que elegir
    const [lineIndex, setLineIndex] = useState<number | null>(lines.length === 1 ? lines[0].lineIndex : null);
    const [quantity, setQuantity] = useState(lines.length === 1 ? lines[0].line.quantity : 1);
    const line = lineIndex === null ? null : order.lines[lineIndex];
    const canChooseQuantity = line !== null && line.quantity > 1 && !line.isBundled;

    return (
        <FullSheet
            title="¿Qué no hay?"
            onClose={onClose}
            footer={(close) => (
                <button
                    type="button"
                    className="ges-btn ges-btn--solid ord-foot"
                    disabled={line === null}
                    onClick={() => close(() => onSend({ lineIndex: lineIndex!, variantId: line!.variantId!, quantity }))}
                >
                    {line === null ? "Elige el producto" : "Pedir el cambio al cliente"}
                </button>
            )}
        >
            {() => (
                <>
                    <div className="pgrid" role="group" aria-label="Productos del pedido">
                        {lines.map((entry) => (
                            <button
                                key={entry.lineIndex}
                                type="button"
                                className="pgrid__item"
                                aria-pressed={lineIndex === entry.lineIndex}
                                onClick={() => {
                                    setLineIndex(entry.lineIndex);
                                    setQuantity(entry.line.quantity);
                                }}
                            >
                                <ProductPhoto name={entry.line.name} url={items.find((item) => item.variants?.[0]?.variant_id === entry.line.variantId)?.image_url} />
                                <b>{entry.line.quantity}× {entry.line.name}</b>
                                <small>{getLineDetails(entry.line)}</small>
                            </button>
                        ))}
                    </div>
                    {canChooseQuantity ? (
                        <div className="ord-qty" role="group" aria-label="Cuántos faltan">
                            <b>¿Cuántos faltan?</b>
                            <button type="button" aria-label="Uno menos" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}>−</button>
                            <output className="ops-num">{quantity} de {line.quantity}</output>
                            <button type="button" aria-label="Uno más" disabled={quantity >= line.quantity} onClick={() => setQuantity(quantity + 1)}>+</button>
                        </div>
                    ) : null}
                    <p className="ord-hint">
                        {order.customerName} elige por cuál cambiarlo, entre lo que hay disponible. Tiene 5 minutos; si no responde, le escribes por WhatsApp.
                    </p>
                </>
            )}
        </FullSheet>
    );
};

interface ISettleSheetProps {
    order: IKitchenOrder;
    change: IStaffOrderChange;
    onClose: () => void;
    onSettle: (replacement: IReplacement) => void;
}

/** "¿Qué acordaron?": el producto que el cliente dijo por WhatsApp. */
export const SettleChangeSheet = ({ order, change, onClose, onSettle }: ISettleSheetProps) => {
    const [choice, setChoice] = useState<IReplacementChoice | null>(null);
    const difference = choice ? getChoiceDifference(change.pricing, choice) : null;

    return (
        <FullSheet
            title="¿Qué acordaron?"
            onClose={onClose}
            footer={(close) => (
                <div className="ord-foot">
                    {difference ? <p>Diferencia: {getChangeMoneyNote(difference, order)}.</p> : null}
                    <button
                        type="button"
                        className="ges-btn ges-btn--solid ges-btn--block"
                        disabled={!choice}
                        onClick={() => close(() => onSettle(toReplacement(choice!)))}
                    >
                        {choice ? `Cambiar por ${choice.item.item_name}` : "Elige el producto"}
                    </button>
                </div>
            )}
        >
            {() => (
                <ReplacementPicker
                    missing={{ name: change.name, variantId: order.lines[change.lineIndex]?.variantId ?? "", categoryId: null, quantity: change.quantity }}
                    pricing={change.pricing}
                    value={choice}
                    onChange={setChoice}
                />
            )}
        </FullSheet>
    );
};
