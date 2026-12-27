import { SUPPLY_CATEGORY_LABEL, formatQuantity } from "@/helpers";
import type { IProductStatus, ISupplyStatus } from "@/helpers";
import { PRODUCT_DISCONTINUED_LABEL, SUPPLY_DISCONTINUED_LABEL, formatDiscontinuedSince } from "@/helpers/discontinued";
import { isIntermediate } from "@/helpers/inventory";

/* ============ Lo que ya no se usa: conmutador y lista ============ */

/** Botón de la barra de herramientas. El que lo usa decide cuándo mostrarlo (solo si hay alguno). */
export const DiscontinuedToggle = ({ count, pressed, onToggle }: { count: number; pressed: boolean; onToggle: () => void }) => (
    <button type="button" className="adm-disc-toggle" aria-pressed={pressed} onClick={onToggle}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 7h18M5 7l1 13h12l1-13M9 7V4h6v3M10 11v6M14 11v6" />
        </svg>
        Ya no se usa
        <span className="adm-disc-toggle__count">{count}</span>
    </button>
);

interface IDiscontinuedCardProps {
    name: string;
    tag: string;
    line: string;
    actionLabel: string;
    isBusy: boolean;
    onRestore: () => void;
}

const DiscontinuedCard = ({ name, tag, line, actionLabel, isBusy, onRestore }: IDiscontinuedCardProps) => (
    <li className="adm-disc-card">
        <div className="adm-disc-card__body">
            <span className="adm-disc-card__name">
                {name}
                <span className="adm-disc-tag">{tag}</span>
            </span>
            <span className="adm-disc-card__line">{line}</span>
        </div>
        <button type="button" className="adm-btn adm-btn--sm" aria-label={`${actionLabel} ${name}`} disabled={isBusy} onClick={onRestore}>
            {isBusy ? "Un momento…" : actionLabel}
        </button>
    </li>
);

/** Tipo (o categoría) · desde cuándo · cuánto quedaba. */
const getSupplyLine = (supply: ISupplyStatus) => {
    const kind = isIntermediate(supply) ? "Preparación" : supply.subcategoryName || SUPPLY_CATEGORY_LABEL[supply.category];
    const since = formatDiscontinuedSince(supply.discontinuedAt);
    return [kind, since, `quedan ${formatQuantity(supply.stock)} ${supply.unit}`].filter(Boolean).join(" · ");
};

export const DiscontinuedSupplyList = ({
    supplies,
    busyId,
    onRestore,
}: {
    supplies: ISupplyStatus[];
    busyId: number | null;
    onRestore: (supply: ISupplyStatus) => void;
}) => (
    <ul className="adm-disc-list">
        {supplies.map((supply) => (
            <DiscontinuedCard
                key={supply.id}
                name={supply.name}
                tag={SUPPLY_DISCONTINUED_LABEL}
                line={getSupplyLine(supply)}
                actionLabel="Volver a usar"
                isBusy={busyId === supply.id}
                onRestore={() => onRestore(supply)}
            />
        ))}
    </ul>
);

export const DiscontinuedProductList = ({
    products,
    busyId,
    onRestore,
}: {
    products: IProductStatus[];
    /** Id del producto del menú (`itemId`) que se está volviendo a preparar. */
    busyId: string | null;
    onRestore: (product: IProductStatus) => void;
}) => (
    <ul className="adm-disc-list">
        {products.map((product) => (
            <DiscontinuedCard
                key={product.variantId}
                name={product.name}
                tag={PRODUCT_DISCONTINUED_LABEL}
                line="Producto del menú · oculto en la web, la Caja y Cocina"
                actionLabel="Volver a preparar"
                isBusy={busyId === product.itemId}
                onRestore={() => onRestore(product)}
            />
        ))}
    </ul>
);
