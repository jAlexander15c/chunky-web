import type { ReactNode } from "react";

interface IOpsRowProps {
    title: ReactNode;
    /** Segunda línea, corta. */
    detail?: ReactNode;
    /** A la derecha: la cifra o la etiqueta que se busca de un vistazo. */
    aside?: ReactNode;
    onClick: () => void;
}

/** Fila de dos líneas para las listas largas del teléfono: el resto y las acciones se abren al tocarla. */
export const OpsRow = ({ title, detail, aside, onClick }: IOpsRowProps) => (
    <button type="button" className="ops-row" aria-haspopup="dialog" onClick={onClick}>
        <span className="ops-row__main">
            <span className="ops-row__title">{title}</span>
            {detail ? <span className="ops-row__detail">{detail}</span> : null}
        </span>
        {aside ? <span className="ops-row__aside">{aside}</span> : null}
        <svg className="ops-row__go" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
        </svg>
    </button>
);

/** Los datos de una fila ya abierta: nombre a la izquierda, valor a la derecha. */
export const OpsFacts = ({ items }: { items: { label: string; value: ReactNode }[] }) => (
    <dl className="ops-facts">
        {items.map((item) => (
            <div key={item.label}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
            </div>
        ))}
    </dl>
);
