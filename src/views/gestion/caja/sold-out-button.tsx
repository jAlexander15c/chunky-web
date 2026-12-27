import { useCallback, useEffect, useState } from "react";

import { FullSheet } from "@/components";
import { HttpError, fetchGestionAvailability, fetchGestionModifierAvailability, isOptionAvailable } from "@/helpers";
import { useInventoryRevision } from "@/helpers/inventory-live";

import { DisponibilidadTabs } from "../disponibilidad-tabs";

interface ISoldOutButtonProps {
    token: string;
    onSessionExpired: () => void;
}

/** «Agotados» en Caja: quien cobra marca lo que se acabó, o lo que ya volvió, sin salir de las mesas. */
export const SoldOutButton = ({ token, onSessionExpired }: ISoldOutButtonProps) => {
    const [isOpen, setIsOpen] = useState(false);
    const [count, setCount] = useState<number | null>(null);
    // Un API anterior solo se lo permite a Inventario: el botón no se ofrece
    const [isForbidden, setIsForbidden] = useState(false);
    const revision = useInventoryRevision();
    const close = useCallback(() => setIsOpen(false), []);

    // Con la hoja abierta no se pide: ella ya trae la lista, y al cerrarla se vuelve a contar
    useEffect(() => {
        if (isOpen) return;
        const controller = new AbortController();
        const loadCount = async () => {
            try {
                const [{ products }, { modifiers }] = await Promise.all([
                    fetchGestionAvailability(token, controller.signal),
                    fetchGestionModifierAvailability(token, controller.signal),
                ]);
                const options = modifiers.flatMap((modifier) => modifier.options);
                setCount(products.filter((product) => !product.isAvailable).length + options.filter((option) => !isOptionAvailable(option)).length);
                setIsForbidden(false);
            } catch (requestError) {
                if (controller.signal.aborted || !(requestError instanceof HttpError)) return;
                if (requestError.status === 401) return onSessionExpired();
                // Otro fallo deja el botón sin número: la lista igual se puede abrir
                setIsForbidden(requestError.status === 403);
            }
        };
        void loadCount();
        return () => controller.abort();
    }, [token, isOpen, revision, onSessionExpired]);

    if (isForbidden) return null;

    return (
        <>
            <button type="button" className="ges-btn ges-btn--sm" aria-haspopup="dialog" onClick={() => setIsOpen(true)}>
                Agotados{count ? ` · ${count}` : ""}
            </button>
            {isOpen ? (
                <FullSheet title="Agotados" onClose={close}>
                    {() => (
                        <div className="ges-sheetpanel">
                            <p className="ges-note">Lo que apagues deja de venderse en la web y en Caja hasta que lo prendas.</p>
                            <DisponibilidadTabs token={token} onSessionExpired={onSessionExpired} canQuickActivate={false} />
                        </div>
                    )}
                </FullSheet>
            ) : null}
        </>
    );
};
