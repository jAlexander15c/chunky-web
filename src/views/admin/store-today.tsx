import { useState } from "react";
import { FullSheet } from "@/components";
import { formatTime, isWithinOperatingHours, isPastaDeliveryOnly, useSettings } from "@/helpers";
import { AdminStoreStatus } from "../admin-hours";
import { DeliveryModePanel } from "./delivery-panel";
import { PastaModePanel } from "./pasta-mode-panel";

export const StoreToday = ({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) => {
    const { settings, isReady } = useSettings();
    const [isOpen, setIsOpen] = useState(false);
    const now = new Date();
    const today = settings.openingHours[now.getDay()];
    const isStoreOpen = settings.storeOverride === "open" || (settings.storeOverride !== "closed" && isWithinOperatingHours(settings.openingHours, now));
    const status = !isReady ? "Leyendo el estado del local…" : settings.storeOverride === "open" ? "Abierto a mano por hoy" : settings.storeOverride === "closed" ? "Cerrado a mano por hoy" : isStoreOpen && today ? `Abierto hasta las ${formatTime(today.close)}` : "Cerrado según horario";
    return (
        <>
            <button className="adm-summary-row" type="button" aria-haspopup="dialog" onClick={() => setIsOpen(true)}>
                <span><b>{status}</b><small>Delivery {settings.deliveryMode || isPastaDeliveryOnly(settings) ? "activo" : "apagado"} · Pasta {settings.pastaMode ? "activa" : "apagada"}</small></span><span>Cambiar</span>
            </button>
            {isOpen ? <FullSheet title="El local hoy" onClose={() => setIsOpen(false)}>{() => <div className="adm-local-sheet"><AdminStoreStatus token={token} onSessionExpired={onSessionExpired} /><DeliveryModePanel token={token} onSessionExpired={onSessionExpired} /><PastaModePanel token={token} onSessionExpired={onSessionExpired} /></div>}</FullSheet> : null}
        </>
    );
};
