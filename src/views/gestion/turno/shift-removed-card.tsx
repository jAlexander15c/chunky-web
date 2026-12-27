import { formatClock, formatQuantity } from "@/helpers";
import type { IShiftRemovedLine } from "@/helpers";

/** Lo que se quitó de las cuentas del turno después de enviarlo a cocina, también de las anuladas. */
export const ShiftRemovedCard = ({ lines }: { lines?: IShiftRemovedLine[] }) =>
    lines?.length ? (
        <section className="ges-card">
            <h2>Quitado de cocina</h2>
            <div className="ges-rows">
                {lines.map((line, index) => (
                    <div className="ges-r is-ticket" key={`${line.ticketId}-${line.createdAt}-${index}`}>
                        <span>
                            {line.ticketLabel} · {formatQuantity(line.quantity)} × {line.name}{" "}
                            <em>{line.reason} · {line.actorName} · {formatClock(line.createdAt)}</em>
                        </span>
                    </div>
                ))}
            </div>
        </section>
    ) : null;
