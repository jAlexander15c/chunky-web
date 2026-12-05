import type { CSSProperties } from "react";

import type { ISupplyStatus } from "@/helpers";
import { COVERAGE_FULL_DAYS, formatDays, getCoverageTone } from "./inventory-helpers";

/**
 * Cuántos días alcanza el insumo, en anillo y en texto. Lleno = 14 días o más; ámbar solo si quedan menos de 3.
 * Sin dos conteos no hay consumo y no se inventa un número: anillo punteado y "Sin conteo".
 */
export const CoverageRing = ({ supply }: { supply: Pick<ISupplyStatus, "daysLeft" | "dailyUse"> }) => {
    const { daysLeft, dailyUse } = supply;

    if (daysLeft === null || dailyUse === null) {
        return (
            <span className="adm-cov" role="img" aria-label="Alcanza: sin conteo, falta contar para calcularlo">
                <i className="adm-ring is-none" aria-hidden="true" />
                <span className="adm-cov__text" aria-hidden="true">
                    <b>Sin conteo</b>
                    <small>Cuenta para calcular</small>
                </span>
            </span>
        );
    }

    const tone = getCoverageTone(daysLeft);
    const progress = Math.round(Math.min(daysLeft / COVERAGE_FULL_DAYS, 1) * 100);
    const text = formatDays(daysLeft);

    return (
        <span className={`adm-cov${tone === "low" ? " is-low" : ""}`} role="img" aria-label={`Alcanza: ${text}`}>
            <i className={`adm-ring${tone === "low" ? " is-low" : ""}`} style={{ "--p": progress } as CSSProperties} aria-hidden="true" />
            <span className="adm-cov__text" aria-hidden="true">
                <b>{text}</b>
                <small>al ritmo actual</small>
            </span>
        </span>
    );
};
