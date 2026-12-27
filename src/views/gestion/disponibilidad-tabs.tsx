import { useState } from "react";

import { handleTabKeys } from "@/helpers/tab-keys";

import { GestionDisponibilidad } from "./disponibilidad";
import { GestionOpciones } from "./disponibilidad-opciones";

/** Productos u opciones de modificador. */
type AvailabilityView = "productos" | "opciones";

interface IDisponibilidadTabsProps {
    token: string;
    onSessionExpired: () => void;
    /** "Activar rápido" registra insumos: solo desde Inventario, no desde Caja. */
    canQuickActivate?: boolean;
}

/** Prender o apagar lo que se vende: en Inventario → Disponibilidad y en la hoja «Agotados» de Caja. */
export const DisponibilidadTabs = ({ token, onSessionExpired, canQuickActivate = true }: IDisponibilidadTabsProps) => {
    const [view, setView] = useState<AvailabilityView>("productos");
    const [soldOutOptions, setSoldOutOptions] = useState<number | null>(null);

    return (
        <>
            <div className="ges-seg ges-seg--sub" role="tablist" onKeyDown={handleTabKeys} aria-label="Qué vas a prender o apagar">
                <button type="button" role="tab" aria-selected={view === "productos"} onClick={() => setView("productos")}>
                    Productos
                </button>
                <button type="button" role="tab" aria-selected={view === "opciones"} onClick={() => setView("opciones")}>
                    Opciones
                    {soldOutOptions ? <small className="ges-avail-kind__count"> · {soldOutOptions} agotada{soldOutOptions === 1 ? "" : "s"}</small> : null}
                </button>
            </div>
            {view === "opciones" ? (
                <GestionOpciones token={token} onSessionExpired={onSessionExpired} onSoldOutCountChange={setSoldOutOptions} />
            ) : (
                <GestionDisponibilidad token={token} onSessionExpired={onSessionExpired} canQuickActivate={canQuickActivate} />
            )}
        </>
    );
};
