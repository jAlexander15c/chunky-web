import { SHOW_MORE_STEP } from "@/helpers/use-show-more";

import "./show-more.css";

/** El botón al final de una lista cargada por partes (`useShowMore`); no se pinta si ya se ve todo. */
export const ShowMoreButton = ({ hiddenCount, onClick, className = "", step = SHOW_MORE_STEP }: { hiddenCount: number; onClick: () => void; className?: string; step?: number }) =>
    hiddenCount > 0 ? (
        <button type="button" className={`show-more ${className}`} onClick={onClick}>
            Ver más ({Math.min(hiddenCount, step)} de {hiddenCount})
        </button>
    ) : null;
