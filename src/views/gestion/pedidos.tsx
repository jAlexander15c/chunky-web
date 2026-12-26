import { useState } from "react";

import type { CollaboratorRole, IDeliveryOrder } from "@/helpers";
import type { ICourierTracking } from "@/hooks/useCourierTracking";
import type { IDeliveryFeed } from "@/hooks/useDeliveryFeed";
import type { IKitchenFeed } from "@/hooks/useKitchenFeed";

import { GestionCocina } from "./cocina";
import { DeliverySharingNotice, GestionDelivery } from "./delivery";
import { DeliveryOrderDialog } from "./delivery/order-dialog";

import "./pedidos.css";

interface IGestionPedidosProps {
    token: string;
    meId: number;
    roles: CollaboratorRole[];
    kitchen: IKitchenFeed;
    delivery: IDeliveryFeed;
    tracking: ICourierTracking;
    onSessionExpired: () => void;
}

/**
 * Los pedidos en un solo lugar. Caja ve el tablero por etapas, con retiro y domicilio juntos y
 * marcados en cada tarjeta; quien solo reparte ve su lista de entregas.
 */
export const GestionPedidos = ({ token, meId, roles, kitchen, delivery, tracking, onSessionExpired }: IGestionPedidosProps) => {
    const [openId, setOpenId] = useState<string | null>(null);
    const isCaja = roles.includes("caja");
    const openOrder = delivery.orders.find((order) => order.id === openId) ?? null;

    // Las dos listas se consultan aparte: tras cada paso se relee la de entregas
    const boardFeed: IKitchenFeed = {
        ...kitchen,
        updateOrder: (order, step) => kitchen.updateOrder(order, step).then(() => delivery.refresh()),
        undoStep: (order, step) => kitchen.undoStep(order, step).then(() => delivery.refresh()),
    };
    const changeOrder = (order: IDeliveryOrder) => {
        delivery.replaceOrder(order);
        if (isCaja) void kitchen.refresh();
    };

    return (
        <div className="ped">
            {isCaja ? (
                <>
                    <DeliverySharingNotice orders={delivery.orders} meId={meId} tracking={tracking} />
                    <GestionCocina feed={boardFeed} token={token} onSessionExpired={onSessionExpired} onOpenDelivery={setOpenId} />
                </>
            ) : (
                <GestionDelivery
                    meId={meId}
                    roles={roles}
                    feed={{ ...delivery, orders: delivery.orders.filter((order) => order.delivery) }}
                    tracking={tracking}
                    onOpenOrder={setOpenId}
                />
            )}

            {openOrder ? (
                <DeliveryOrderDialog
                    key={openOrder.id}
                    token={token}
                    order={openOrder}
                    meId={meId}
                    roles={roles}
                    onChanged={changeOrder}
                    onClose={() => setOpenId(null)}
                    onSessionExpired={onSessionExpired}
                />
            ) : null}
        </div>
    );
};
