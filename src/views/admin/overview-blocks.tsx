import { useState } from "react";
import { Link } from "react-router";

import { OpsEmpty } from "@/components";
import { getActiveKitchenLines } from "@/helpers";
import type { IKitchenSummary, IProductStatus, ISupplyStatus, KitchenSummaryStep } from "@/helpers";

import { getMinutesSince, getRestockItems } from "./overview-helpers";
import type { IRestockItem } from "./overview-helpers";
import { ShoppingListSheet } from "./shopping-list-sheet";

import "./overview-blocks.css";

/** Cuántos pedidos y cuántos ítems se listan antes de mandar a la sección completa. */
const ORDERS_SHOWN = 5;
const ITEMS_SHOWN = 3;

const STEP_TAG: Record<KitchenSummaryStep, { label: string; tone: "crit" | "warn" | "info" | "good" }> = {
    "por-confirmar": { label: "Por confirmar", tone: "info" },
    nuevo: { label: "Nuevo", tone: "warn" },
    preparando: { label: "Preparando", tone: "warn" },
    listo: { label: "Listo", tone: "good" },
    "en-camino": { label: "En camino", tone: "info" },
};

const formatClock = (value: string) =>
    new Date(value).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", timeZone: "America/Panama" });

const formatWaiting = (minutes: number) => (minutes < 60 ? `hace ${minutes} min` : `hace ${Math.floor(minutes / 60)} h ${minutes % 60} min`);

/** "2 Rum cake, 1 Matcha Latte" y "y 2 más" si no cabe. */
const formatLines = (sentLines: IKitchenSummary["orders"][number]["lines"]) => {
    // Lo que la caja quitó ya no se prepara
    const lines = getActiveKitchenLines(sentLines);
    const shown = lines.slice(0, 2).map((line) => `${line.quantity} ${line.name}`);
    return lines.length > 2 ? `${shown.join(", ")} y ${lines.length - 2} más` : shown.join(", ");
};

/* ============ Pedidos por preparar (estampilla) ============ */

/* ============ Próximas entregas ============ */

export const UpcomingOrders = ({ summary }: { summary: IKitchenSummary | null | "error" }) => (
    <section className="adm-card">
        <div className="adm-card-head">
            <h3 className="script grow">Próximas entregas</h3>
            <Link className="adm-link" to="/gestion?s=pedidos">Ver pedidos</Link>
        </div>
        <p className="adm-note">Lo que está en la cocina ahora, del más viejo al más nuevo.</p>

        {summary === null ? (
            <div className="adm-skeleton adm-skeleton--list" aria-hidden="true" />
        ) : summary === "error" ? (
            <OpsEmpty title="No pudimos cargar los pedidos en esta carga: vuelve a intentar en un minuto." />
        ) : summary.orders.length === 0 ? (
            <OpsEmpty title="No hay pedidos en la cocina." />
        ) : (
            <ul className="ovw-rows">
                {summary.orders.slice(0, ORDERS_SHOWN).map((order) => {
                    const tag = STEP_TAG[order.step];
                    return (
                        <li key={order.id} className="ovw-row">
                            <span className="ovw-row__when ops-num">
                                {formatClock(order.since)}
                                <small>{formatWaiting(getMinutesSince(order.since, summary.serverTime))}</small>
                            </span>
                            <span className="ovw-row__what">
                                <span className="ovw-kind">{order.channel === "mesa" ? "Local" : order.isDelivery ? "Delivery" : "Retiro"}</span>
                                {order.code ?? "Pedido"} · {order.customerName}
                                <small>{formatLines(order.lines)}</small>
                            </span>
                            <span className={`adm-attention__tag is-${tag.tone}`}>{tag.label}</span>
                        </li>
                    );
                })}
                {summary.orders.length > ORDERS_SHOWN ? (
                    <li className="ovw-more">y {summary.orders.length - ORDERS_SHOWN} más en Pedidos</li>
                ) : null}
            </ul>
        )}
    </section>
);

/* ============ Por comprar y por preparar ============ */

const RestockList = ({ title, items }: { title: string; items: IRestockItem[] }) =>
    items.length === 0 ? null : (
        <div className="ovw-restock">
            <p className="ovw-restock__head">{title}</p>
            <ul>
                {items.slice(0, ITEMS_SHOWN).map((item) => (
                    <li key={item.key} className="ovw-restock__item">
                        <span>
                            {item.name}
                            <small>{item.detail}</small>
                        </span>
                        <span className={`ovw-restock__badge is-${item.tone}`}>{item.badge}</span>
                    </li>
                ))}
            </ul>
            {items.length > ITEMS_SHOWN ? <p className="ovw-more">y {items.length - ITEMS_SHOWN} más</p> : null}
        </div>
    );

export const RestockCard = ({ supplies, products }: { supplies: ISupplyStatus[]; products: IProductStatus[] }) => {
    const [isListOpen, setIsListOpen] = useState(false);
    const { toBuy, toPrepare } = getRestockItems(supplies, products);

    return (
        <section className="adm-card">
            <div className="adm-card-head">
                <h3 className="script grow">Por comprar y por preparar</h3>
                <button type="button" className="adm-link" onClick={() => setIsListOpen(true)}>Lista completa</button>
            </div>
            {toBuy.length === 0 && toPrepare.length === 0 ? (
                <OpsEmpty title="Nada que comprar ni preparar por ahora." />
            ) : (
                <>
                    <RestockList title="Comprar" items={toBuy} />
                    <RestockList title="Preparar" items={toPrepare} />
                </>
            )}
            {isListOpen ? <ShoppingListSheet supplies={supplies} onClose={() => setIsListOpen(false)} /> : null}
        </section>
    );
};
