import { SHOW_MORE_STEP } from "@/helpers/use-show-more";

import "./show-more.css";

/** El botón al final de una lista cargada por partes (`useShowMore`); no se pinta si ya se ve todo. */
export const ShowMoreButton = ({ hiddenCount, onClick, className = "" }: { hiddenCount: number; onClick: () => void; className?: string }) =>
    hiddenCount > 0 ? (
        <button type="button" className={`show-more ${className}`} onClick={onClick}>
            Ver más ({Math.min(hiddenCount, SHOW_MORE_STEP)} de {hiddenCount})
        </button>
    ) : null;
