import { formatClock, formatQuantity } from "@/helpers";
import type { ITicketRemovedLine } from "@/helpers";

/** Lo que se quitó después de enviarlo a cocina: no se cobra, pero queda a la vista con su motivo. */
export const RemovedLines = ({ lines }: { lines?: ITicketRemovedLine[] }) =>
    lines?.length ? (
        <section className="ges-removed" aria-label="Quitado">
            <p className="ges-grp">Quitado</p>
            <ul>
                {lines.map((line, index) => (
                    <li key={`${line.createdAt}-${index}`}>
                        <s>{formatQuantity(line.quantity)} × {line.name}</s>
                        <small>{line.reason} · {line.actorName} · {formatClock(line.createdAt)}</small>
                    </li>
                ))}
            </ul>
        </section>
    ) : null;
