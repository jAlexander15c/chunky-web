import { confirmUnsavedChanges, useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { showSavedNotice } from "@/helpers/saved-notice";
import { getDeliveryChangeUrl, getEditedLabel, getQuoteEditDraft } from "@/helpers/quote-edit";
import type { IQuoteEditDraft } from "@/helpers/quote-edit";
import { createPortal } from "react-dom";
import { FullSheet } from "./full-sheet";
import { ShowMoreButton } from "./show-more";
import { useShowMore } from "@/helpers/use-show-more";
import { groupQuotesByDelivery, sortQuotesByDelivery } from "@/helpers/quote-groups";
import { normalizeSearchText } from "@/helpers/search-picker";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
    HttpError,
    QUOTE_STATUSES,
    QUOTE_STATUS_LABEL,
    QUOTE_STATUS_PLURAL,
    changeQuoteStatus,
    downloadQuoteIcs,
    fetchQuote,
    fetchQuotes,
    formatPhone,
    formatPrice,
    formatQuoteDate,
    getQuoteQuantity,
    getQuoteSizeLabel,
    getQuoteSpecLines,
} from "@/helpers";
import type { IQuote, IQuoteDetail, QuoteStatus } from "@/helpers";

import { ManualQuoteForm } from "./manual-quote-form";
import { QuoteEditForm } from "./quote-edit-form";

import "./quotes-panel.css";

/** Llegan desde la web en cualquier momento: la lista se refresca sola. */
const REFRESH_MS = 60 * 1000;

interface IQuotesPanelProps {
    token: string;
    onSessionExpired: () => void;
}

const EMPTY_COUNTS: Record<QuoteStatus, number> = { nueva: 0, confirmada: 0, entregada: 0, cancelada: 0 };

/** El siguiente paso de cada estado. Entregada y cancelada ya no se mueven. */
const NEXT_STEP: Partial<Record<QuoteStatus, { to: QuoteStatus; label: string }>> = {
    nueva: { to: "confirmada", label: "Confirmar cotización" },
    confirmada: { to: "entregada", label: "Marcar entregada" },
};

const formatReceivedAt = (value: string) =>
    new Date(value).toLocaleString("es-PA", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

const getClientWhatsAppUrl = (quote: IQuote & { customerPhone: string }) => {
    const firstName = quote.customerName.split(" ")[0];
    const text = `Hola ${firstName}, te escribimos de Chunky Bites por tu cotización ${quote.code}.`;
    return `https://wa.me/507${quote.customerPhone}?text=${encodeURIComponent(text)}`;
};

/** Confirmar o cancelar una que tiene correo le avisa al cliente: antes se puede escribir una nota. */
const MAILED_STATUSES: QuoteStatus[] = ["confirmada", "cancelada"];

/** Cómo salió el último cambio de estado: si el correo no salió, la pastelera le escribe por WhatsApp. */
export interface IStatusNotice {
    quoteId: number;
    status: QuoteStatus;
    emailSent: boolean | null;
}

const StatusNotice = ({ notice, quote }: { notice: IStatusNotice; quote: IQuoteDetail }) => {
    if (notice.emailSent === null) return null;
    const label = notice.status === "cancelada" ? "Cancelada" : "Confirmada";
    const firstName = quote.customerName.split(" ")[0];

    return notice.emailSent ? (
        <p className="qp-notice" role="status">
            <b>{label}.</b> Le mandamos el correo a {firstName}.
        </p>
    ) : (
        <p className="qp-notice qp-notice--error" role="alert">
            <b>{label}, pero el correo no salió.</b> Escríbele por WhatsApp para avisarle.
        </p>
    );
};

interface IStatusComposerProps {
    quote: IQuoteDetail & { customerEmail: string };
    status: QuoteStatus;
    isChanging: boolean;
    onSubmit: (note: string) => void;
    onBack: () => void;
}

/** La nota va en el correo que le llega al cliente. Es opcional. */
const StatusComposer = ({ quote, status, isChanging, onSubmit, onBack }: IStatusComposerProps) => {
    const [note, setNote] = useState("");
    const form = useRef<HTMLFormElement>(null);
    useUnsavedChanges(form, Boolean(note), isChanging);
    const isCancel = status === "cancelada";
    const firstName = quote.customerName.split(" ")[0];

    return (
        <form
            ref={form}
            className="qp-compose"
            onSubmit={(event) => {
                event.preventDefault();
                onSubmit(note);
            }}
        >
            <h3 className="qp-compose__title">
                {isCancel ? "Cancelar" : "Confirmar"} {quote.code}
            </h3>
            <p className="qp-compose__lead">
                {isCancel
                    ? `Le avisamos por correo a ${quote.customerEmail} que esta vez no la pueden hacer.`
                    : `Le mandamos un correo a ${quote.customerEmail} con el detalle y el total de ${formatPrice(quote.total)}.`}
            </p>
            <div className="qp-field">
                <label htmlFor="qp-status-note">
                    Nota para {firstName} <small>(opcional)</small>
                </label>
                <textarea
                    id="qp-status-note"
                    maxLength={500}
                    placeholder={isCancel ? "Por qué no se puede, o qué otra fecha le sirve…" : "Hora de entrega, abono, algún detalle del diseño…"}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                />
            </div>
            <div className="qp-compose__actions">
                <button type="submit" className={`qp-btn ${isCancel ? "qp-btn--danger" : "qp-btn--solid"}`} disabled={isChanging}>
                    {isChanging ? "Guardando…" : isCancel ? "Cancelar y avisarle" : "Confirmar y mandar correo"}
                </button>
                <button type="button" className="qp-btn" disabled={isChanging} data-discard-close="true" onClick={onBack}>
                    Volver
                </button>
            </div>
        </form>
    );
};

interface IStatusConfirmProps {
    quote: IQuoteDetail;
    status: QuoteStatus;
    isChanging: boolean;
    onConfirm: () => void;
    onBack: () => void;
}

/** Cancelar sin correo o marcar entregada no tiene vuelta atrás: se confirma antes, sin nota. */
const StatusConfirm = ({ quote, status, isChanging, onConfirm, onBack }: IStatusConfirmProps) => {
    const isCancel = status === "cancelada";

    return (
        <div className="qp-compose" role="group" aria-label={`${isCancel ? "Cancelar" : "Entregar"} ${quote.code}`}>
            <h3 className="qp-compose__title">
                {isCancel ? `¿Cancelar ${quote.code}?` : `¿Ya se entregó ${quote.code}?`}
            </h3>
            <p className="qp-compose__lead">
                {isCancel
                    ? `${quote.customerName} no dejó correo: avísale tú. Una cotización cancelada no se puede reabrir.`
                    : `Suma ${formatPrice(quote.total)} a los ingresos y no se puede deshacer.`}
            </p>
            <div className="qp-compose__actions">
                <button type="button" className={`qp-btn ${isCancel ? "qp-btn--danger" : "qp-btn--solid"}`} disabled={isChanging} onClick={onConfirm}>
                    {isChanging ? "Guardando…" : isCancel ? "Sí, cancelar cotización" : "Sí, marcar entregada"}
                </button>
                <button type="button" className="qp-btn" disabled={isChanging} data-discard-close="true" onClick={onBack}>
                    Volver
                </button>
            </div>
        </div>
    );
};

const QuoteDetail = ({
    quote,
    isChanging,
    notice,
    isDeliveryMoved,
    onChangeStatus,
    onEdit,
    actionsTarget,
}: {
    quote: IQuoteDetail;
    actionsTarget?: HTMLElement | null;
    isChanging: boolean;
    notice: IStatusNotice | null;
    /** Se acaba de cambiar la entrega: falta avisarle al cliente. */
    isDeliveryMoved: boolean;
    onEdit: () => void;
    onChangeStatus: (status: QuoteStatus, note?: string) => void;
}) => {
    const { selection } = quote;
    const next = NEXT_STEP[quote.status];
    const canCancel = quote.status === "nueva" || quote.status === "confirmada";
    // El API anterior no manda editedAt ni sabe editar
    const canEdit = canCancel && quote.editedAt !== undefined;
    const isShared = quote.ownerId === null;
    const [composing, setComposing] = useState<QuoteStatus | null>(null);

    const hasNote = (to: QuoteStatus) => Boolean(quote.customerEmail) && MAILED_STATUSES.includes(to);

    // Con correo, confirmar o cancelar pide antes la nota. Sin correo, confirmar se guarda directo;
    // cancelar y entregar no tienen vuelta atrás y se preguntan siempre
    const requestStatus = (to: QuoteStatus) => {
        if (hasNote(to) || to === "cancelada" || to === "entregada") setComposing(to);
        else onChangeStatus(to);
    };

    const actions = (composing && quote.customerEmail && hasNote(composing) ? (
                <StatusComposer
                    quote={{ ...quote, customerEmail: quote.customerEmail }}
                    status={composing}
                    isChanging={isChanging}
                    onSubmit={(note) => onChangeStatus(composing, note)}
                    onBack={() => setComposing(null)}
                />
            ) : composing ? (
                <StatusConfirm
                    quote={quote}
                    status={composing}
                    isChanging={isChanging}
                    onConfirm={() => onChangeStatus(composing)}
                    onBack={() => setComposing(null)}
                />
            ) : (
                <div className="qp-actions">
                    {quote.status !== "cancelada" ? (
                        <button type="button" className="qp-btn qp-btn--calendar" onClick={() => downloadQuoteIcs(quote)}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="3" y="5" width="18" height="16" rx="3" />
                                <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
                            </svg>
                            Agregar al calendario
                        </button>
                    ) : null}
                    {quote.customerPhone ? (
                        <a
                            className="qp-btn"
                            href={getClientWhatsAppUrl({ ...quote, customerPhone: quote.customerPhone })}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            Abrir WhatsApp de {quote.customerName.split(" ")[0]}
                        </a>
                    ) : null}
                    {next ? (
                        <button type="button" className="qp-btn qp-btn--solid" disabled={isChanging} onClick={() => requestStatus(next.to)}>
                            {isChanging ? "Guardando…" : isShared ? "Confirmar y quedármela" : next.label}
                        </button>
                    ) : null}
                    {canCancel ? (
                        <button type="button" className="qp-btn qp-btn--danger qp-actions__end" disabled={isChanging} onClick={() => requestStatus("cancelada")}>
                            Cancelar cotización
                        </button>
                    ) : null}
                </div>
            ));

    return (
        <article className="qp-detail" aria-label={`Cotización ${quote.code}`}>
            <div className="qp-detail__head">
                <div>
                    <div className="qp-detail__code script">{quote.code}</div>
                    <p>
                        {quote.source === "manual"
                            ? `Registrada ${quote.createdBy ? `por ${quote.createdBy} ` : ""}el ${formatReceivedAt(quote.createdAt)}`
                            : `Recibida el ${formatReceivedAt(quote.createdAt)}`}
                    </p>
                </div>
                <span className="qp-pills">
                    {isShared ? <span className="qp-pill qp-pill--shared">Bandeja común</span> : null}
                    {quote.source === "manual" ? <span className="qp-pill qp-pill--manual">Manual</span> : null}
                    <span className={`qp-pill qp-pill--${quote.status}`}>{QUOTE_STATUS_LABEL[quote.status]}</span>
                    {canEdit && !composing ? (
                        <button type="button" className="qp-btn" disabled={isChanging} onClick={onEdit}>Editar</button>
                    ) : null}
                </span>
            </div>

            {notice && notice.quoteId === quote.id ? <StatusNotice notice={notice} quote={quote} /> : null}

            {isDeliveryMoved && quote.customerPhone ? (
                <section className="qp-moved" aria-label="Cambió la entrega">
                    <b>Cambió la entrega</b>
                    <p>No se envía correo. Avísale para que esté al tanto.</p>
                    <a className="qp-btn qp-btn--solid" href={getDeliveryChangeUrl(quote, quote.customerPhone)} target="_blank" rel="noopener noreferrer">
                        Avisar por WhatsApp
                    </a>
                </section>
            ) : null}

            {isShared ? (
                <p className="qp-shared">
                    Llegó por la web y la ven todas las pasteleras. La que la confirme se la queda: desde ahí solo ella la ve y
                    cuenta en sus ingresos.
                </p>
            ) : null}

            {/* Las recetas sin foto (flan, cheesecake…) se cotizan sin fotos */}
            {quote.cakeImage ? (
                <div className="qp-photos">
                    <figure className="qp-photo">
                        <figcaption>Referencia del cake</figcaption>
                        <a className="qp-photo__frame" href={quote.cakeImage} target="_blank" rel="noopener noreferrer">
                            <img src={quote.cakeImage} alt={`Foto de referencia del cake de ${quote.customerName}`} />
                        </a>
                    </figure>
                    <figure className="qp-photo">
                        <figcaption>Referencia del topper</figcaption>
                        {quote.topperImage ? (
                            <a className="qp-photo__frame" href={quote.topperImage} target="_blank" rel="noopener noreferrer">
                                <img src={quote.topperImage} alt={`Foto de referencia del topper de ${quote.customerName}`} />
                            </a>
                        ) : (
                            <div className="qp-photo__frame qp-photo__none">Sin topper</div>
                        )}
                    </figure>
                </div>
            ) : null}

            <div className="qp-cols">
                <section>
                    <h3 className="qp-h">Lo que pidió</h3>
                    <ul className="qp-spec">
                        <li>
                            <span>{getQuoteSizeLabel(selection)}</span>
                            <span>{formatPrice(selection.basePrice)}</span>
                        </li>
                        {getQuoteSpecLines(selection).map((line, index) => (
                            <li key={`${line.label}-${index}`}>
                                <span>{line.name ? `${line.label} · ${line.name}` : line.label}</span>
                                {line.price ? <span>+{formatPrice(line.price)}</span> : <span className="is-free">incluido</span>}
                            </li>
                        ))}
                        {/* Los precios de arriba son de una unidad */}
                        {getQuoteQuantity(selection) > 1 ? (
                            <li>
                                <span>Cantidad</span>
                                <span>× {getQuoteQuantity(selection)}</span>
                            </li>
                        ) : null}
                        <li className="qp-spec__sum">
                            <span>Total estimado</span>
                            <span>{formatPrice(quote.total)}</span>
                        </li>
                    </ul>
                </section>
                <section>
                    <h3 className="qp-h">Cliente</h3>
                    <dl className="qp-client">
                        <div><dt>Nombre</dt><dd>{quote.customerName}</dd></div>
                        <div>
                            <dt>WhatsApp</dt>
                            <dd>{quote.customerPhone ? formatPhone(quote.customerPhone) : <span className="qp-muted">Sin celular</span>}</dd>
                        </div>
                        {quote.customerEmail ? (
                            <div>
                                <dt>Correo</dt>
                                <dd className="qp-client__email">
                                    <a href={`mailto:${quote.customerEmail}`}>{quote.customerEmail}</a>
                                </dd>
                            </div>
                        ) : null}
                        <div><dt>{quote.source === "manual" ? "Entrega" : "Fecha deseada"}</dt><dd>{formatQuoteDate(quote.desiredDate)}</dd></div>
                    </dl>
                </section>
            </div>

            {quote.note ? (
                <section>
                    <h3 className="qp-h">{quote.source === "manual" ? "Nota" : "Nota del cliente"}</h3>
                    <p className="qp-note">{quote.note}</p>
                </section>
            ) : null}

            {quote.statusNote ? (
                <section>
                    <h3 className="qp-h">Nota que le mandaste</h3>
                    <p className="qp-note qp-note--sent">{quote.statusNote}</p>
                </section>
            ) : null}

            {quote.editedAt ? <p className="qp-changed">{getEditedLabel(quote.editedAt, quote.editedByName)}</p> : null}
            {quote.statusChangedBy ? (
                <p className="qp-changed">Último cambio: {quote.statusChangedBy}</p>
            ) : null}

            {actionsTarget ? createPortal(actions, actionsTarget) : actions}
        </article>
    );
};

/** Lista y detalle de las cotizaciones de cakes. Solo la ve la pastelera en /gestion. */
export const QuotesPanel = ({ token, onSessionExpired }: IQuotesPanelProps) => {
    const [isCompact, setIsCompact] = useState(() => window.matchMedia("(max-width: 999px)").matches);
    const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(null);
    const [search, setSearch] = useState("");
    useEffect(() => {
        const media = window.matchMedia("(max-width: 999px)");
        const update = () => setIsCompact(media.matches);
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, []);
    const [status, setStatus] = useState<QuoteStatus>("nueva");
    const [quotes, setQuotes] = useState<IQuote[]>([]);
    const [counts, setCounts] = useState(EMPTY_COUNTS);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [detail, setDetail] = useState<IQuoteDetail | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isLoadingDetail, setIsLoadingDetail] = useState(false);
    const [isChanging, setIsChanging] = useState(false);
    const [error, setError] = useState("");
    const [isRegistering, setIsRegistering] = useState(false);
    const [notice, setNotice] = useState<IStatusNotice | null>(null);
    const [edit, setEdit] = useState<{ quoteId: number; draft: IQuoteEditDraft } | null>(null);
    const [movedQuoteId, setMovedQuoteId] = useState<number | null>(null);
    // Mientras se edita la lista no se refresca sola: podría quitar la selección y con ella lo escrito
    const isEditing = useRef(false);
    useEffect(() => { isEditing.current = edit !== null; }, [edit]);

    const handleError = useCallback(
        (requestError: unknown, fallback: string) => {
            if (requestError instanceof HttpError && requestError.status === 401) {
                onSessionExpired();
                return;
            }
            setError(requestError instanceof HttpError ? requestError.message : fallback);
        },
        [onSessionExpired]
    );

    const loadList = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const data = await fetchQuotes(token, status, signal);
                if (signal?.aborted) return;
                setQuotes(sortQuotesByDelivery(data.quotes));
                setCounts(data.counts);
                setError("");
                // Si sale del filtro se deja la lista sin selección: en el teléfono nada se abre solo.
                setSelectedId((current) =>
                    current && data.quotes.some((one) => one.id === current) ? current : null
                );
            } catch (requestError) {
                if (signal?.aborted) return;
                handleError(requestError, "No pudimos cargar las cotizaciones.");
            } finally {
                if (!signal?.aborted) setIsLoading(false);
            }
        },
        [token, status, handleError]
    );

    useEffect(() => {
        const controller = new AbortController();
        setIsLoading(true);
        void loadList(controller.signal);
        const timer = window.setInterval(() => {
            if (!isEditing.current) void loadList();
        }, REFRESH_MS);
        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, [loadList]);

    // Las fotos pesan: solo se piden al abrir una cotización
    useEffect(() => {
        if (!selectedId) {
            setDetail(null);
            return;
        }
        if (detail?.id === selectedId) return;

        const controller = new AbortController();
        setIsLoadingDetail(true);
        fetchQuote(token, selectedId, controller.signal)
            .then(({ quote }) => setDetail(quote))
            .catch((requestError) => {
                if (!controller.signal.aborted) handleError(requestError, "No pudimos abrir la cotización.");
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsLoadingDetail(false);
            });
        return () => controller.abort();
    }, [token, selectedId, detail?.id, handleError]);

    const changeStatus = async (to: QuoteStatus, note?: string) => {
        if (!detail) return;
        setIsChanging(true);
        setNotice(null);
        try {
            const { quote, emailSent } = await changeQuoteStatus(token, detail.id, to, note);
            setDetail(quote);
            setNotice({ quoteId: quote.id, status: to, emailSent });
            // Se va al filtro nuevo para que quien la movió la siga viendo
            setSelectedId(quote.id);
            setStatus(to);
        } catch (requestError) {
            handleError(requestError, "No pudimos cambiar el estado.");
            void loadList();
        } finally {
            setIsChanging(false);
        }
    };

    /** Cambiar de cotización o de filtro cierra el formulario: antes pregunta si hay algo sin guardar. */
    const leaveEdit = () => {
        if (edit && !confirmUnsavedChanges()) return false;
        setEdit(null);
        return true;
    };

    const handleEdited = (quote: IQuoteDetail) => {
        setMovedQuoteId(quote.desiredDate !== detail?.desiredDate ? quote.id : null);
        setDetail(quote);
        setQuotes((current) => sortQuotesByDelivery(current.map((one) => (one.id === quote.id ? { ...one, ...quote } : one))));
        setEdit(null);
        setError("");
        showSavedNotice("Cambios guardados.");
        void loadList();
    };

    // Al guardar se abre la nueva en su filtro, como después de cambiar un estado
    const handleSaved = (quote: IQuote) => {
        setIsRegistering(false);
        setSelectedId(quote.id);
        if (quote.status === status) void loadList();
        else setStatus(quote.status);
    };

    const matching = useMemo(() => quotes.filter((quote) => normalizeSearchText(quote.customerName).includes(normalizeSearchText(search))), [quotes, search]);
    const { visible, hiddenCount, showMore } = useShowMore(matching, status + "|" + search);
    const groups = status === "nueva" || status === "confirmada"
        ? groupQuotesByDelivery(visible) : [{ label: "", quotes: visible }];
    const detailContent = detail && detail.id === selectedId && edit?.quoteId === detail.id ? (
        <QuoteEditForm
            key={detail.id}
            token={token}
            quote={detail}
            draft={edit.draft}
            onDraftChange={(draft) => setEdit({ quoteId: detail.id, draft })}
            actionsTarget={isCompact ? actionsTarget : null}
            onSaved={handleEdited}
            onCancel={() => setEdit(null)}
            onSessionExpired={onSessionExpired}
        />
    ) : detail && detail.id === selectedId ? (
        <QuoteDetail key={`${detail.id}-${detail.status}`} quote={detail} isChanging={isChanging} notice={notice} isDeliveryMoved={movedQuoteId === detail.id} onChangeStatus={changeStatus}
            onEdit={() => { setNotice(null); setMovedQuoteId(null); setEdit({ quoteId: detail.id, draft: getQuoteEditDraft(detail) }); }} actionsTarget={isCompact ? actionsTarget : null} />
    ) : <div className="qp-detail qp-detail--empty">{isLoadingDetail ? "Abriendo la cotización…" : "Elige una cotización de la lista."}</div>;

    if (isRegistering) {
        return (
            <div className="qp">
                <ManualQuoteForm
                    token={token}
                    onSaved={handleSaved}
                    onCancel={() => setIsRegistering(false)}
                    onSessionExpired={onSessionExpired}
                />
            </div>
        );
    }

    return (
        <div className="qp">
            <div className="qp-bar">
                <div className="qp-filters" role="group" aria-label="Estado">
                    {QUOTE_STATUSES.map((one) => (
                        <button key={one} type="button" aria-pressed={status === one} onClick={() => { if (leaveEdit()) setStatus(one); }}>
                            {QUOTE_STATUS_PLURAL[one]} <span className="qp-filters__n">{counts[one]}</span>
                        </button>
                    ))}
                </div>
                <button type="button" className="qp-btn qp-btn--solid qp-bar__add" onClick={() => { if (leaveEdit()) setIsRegistering(true); }}>
                    + Registrar cotización
                </button>
            </div>

            {error ? <p className="qp-error" role="alert">{error}</p> : null}

            <div className="qp-split">
                <div>
                    <input className="ges-search" type="search" aria-label="Buscar cliente" placeholder="Buscar cliente" value={search} onChange={(event) => setSearch(event.target.value)} />
                    {isLoading && !quotes.length ? (
                        <p className="qp-empty">Cargando…</p>
                    ) : matching.length === 0 ? (
                        <p className="qp-empty">No hay cotizaciones {QUOTE_STATUS_PLURAL[status].toLowerCase()}.</p>
                    ) : (
                        <div>
                        {groups.map((group) => <section key={group.label}>
                        {group.label ? <h3 className="qp-group">{group.label}</h3> : null}
                        <ul className="qp-list">
                            {group.quotes.map((quote) => (
                                <li key={quote.id}>
                                    <button
                                        type="button"
                                        className="qp-row"
                                        aria-current={quote.id === selectedId}
                                        onClick={() => { if (quote.id !== selectedId && leaveEdit()) setSelectedId(quote.id); }}
                                    >
                                        <span className="qp-row__main">
                                            <b>
                                                {quote.customerName}
                                                {quote.source === "manual" ? <span className="qp-tag">Manual</span> : null}
                                                {quote.ownerId === null ? <span className="qp-tag qp-tag--shared">Común</span> : null}
                                            </b>
                                            <small>{getQuoteSizeLabel(quote.selection)}</small>
                                            <small>Para el {formatQuoteDate(quote.desiredDate)}</small>
                                        </span>
                                        <span className="qp-row__end">
                                            <span className="qp-row__total">{formatPrice(quote.total)}</span>
                                            <span className="qp-row__code">{quote.code}</span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                        </section>)}
                        <ShowMoreButton hiddenCount={hiddenCount} onClick={showMore} />
                        </div>
                    )}
                </div>

                {!isCompact ? detailContent : null}
                {isCompact && selectedId !== null ? (
                    <FullSheet title={detail?.id === selectedId ? detail.customerName : "Cotización"} onClose={() => { setEdit(null); setSelectedId(null); }}
                        isBusy={isChanging} footer={() => <div className="qp-sheet-actions" ref={setActionsTarget} />}>
                        {() => <>{error ? <p className="qp-error" role="alert">{error}</p> : null}{detailContent}</>}
                    </FullSheet>
                ) : null}
            </div>
        </div>
    );
};
