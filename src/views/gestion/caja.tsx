import { handleTabKeys } from "@/helpers/tab-keys";
import { getPaidNotice } from "@/helpers/payment-notice";
import { NetworkError } from "@/helpers/getHttp";
import { showSavedNotice } from "@/helpers/saved-notice";
import { continueIfOpen, getPayAction, getSettledNotice } from "@/helpers/ticket-closing";
import { willCloseAfterRemoval } from "@/helpers/ticket-removal";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { AnimatedPrice, FullSheet, OpsSkeleton, SheetSelect } from "@/components";
import {
    HttpError,
    assignTicketCustomer,
    buildPastaItem,
    fetchCajaCombos,
    fetchCredits,
    fetchCustomerMatches,
    fetchTables,
    fetchTicket,
    formatCash,
    getTicketLabel,
    giveTicketCredit,
    hasItemAvailableForSale,
    hasItemModifiers,
    moveTicketLine,
    openTable,
    openTableAccount,
    payTicket,
    releaseTicket,
    removeSentTicketLine,
    removeTicketPayment,
    renameTicket,
    sendTicketToKitchen,
    setTicketLineNote,
    useCategories,
    useItems,
    useModifiers,
    useSettings,
    voidTicket,
} from "@/helpers";
import type {
    IPublicCombo,
    IShiftDetail,
    ITableAccount,
    ITableSummary,
    ITicket,
    ITicketLine,
} from "@/helpers";
import type { IItem } from "@/interfaces";
import { GestionCreditos } from "./creditos";
import { InventoryExitDialog } from "./inventory-exit-dialog";
import { TicketTotals } from "./ticket-pricing";
import { getAccountName, getLowerLabel, roundMoney } from "./caja/helpers";
import { Catalog } from "./caja/catalog";
import { TableCard } from "./caja/table-card";
import { useTicketEdits } from "./caja/use-ticket-edits";
import { TicketLines } from "./caja/ticket-lines";
import { TogoDialog } from "./caja/togo-dialog";
import { useIsCompact } from "./caja/use-is-compact";
import { isNameMatch, useMenuSearch } from "./caja/use-menu-search";
import { useTopItems } from "./caja/use-top-items";
import { OptionsDialog } from "./caja/options-dialog";
import { ComboDialog } from "./caja/combo-dialog";
import { LineNoteDialog } from "./caja/line-note-dialog";
import { VoidDialog } from "./caja/void-dialog";
import { NewAccountDialog } from "./caja/new-account-dialog";
import { MoveDialog } from "./caja/move-dialog";
import { RemoveLineDialog } from "./caja/remove-line-dialog";
import { RemovedLines } from "./caja/removed-lines";
import { PayDialog } from "./caja/pay-dialog";
import { ShiftBar } from "./caja/shift-bar";
import type { ShiftSheet } from "./caja/shift-bar";
import { SoldOutButton } from "./caja/sold-out-button";

import "./caja.css";

/** El mapa de mesas se relee solo: dos dispositivos tienen que ver lo mismo. */
const TABLES_REFRESH_MS = 8000;

/** Pestaña de la pasta armable; no es una categoria del menu. */
const PASTA_TAB_ID = "pasta";
const COMBOS_TAB_ID = "combos";
const TOP_TAB_ID = "mas-vendidos";
/** Los combos entran y salen por horario: se releen cada minuto. */
const COMBOS_REFRESH_MS = 60000;

/** Solo lo que esta a la venta: un producto agotado o apagado no se ofrece en caja. */
const isItemOnSale = (item: IItem) => Boolean(item.variants?.[0]?.variant_id) && hasItemAvailableForSale(item);

/** Lo que se ve bajo la barra del turno: las mesas, las cuentas para llevar o los créditos. */
export type CajaView = "mesas" | "llevar" | "creditos";

interface IGestionCajaProps {
    token: string;
    onSessionExpired: () => void;
    onShiftChange: (shift: IShiftDetail | null) => void;
    /** Envuelve cada envío a cocina, para no avisarle del pedido al mismo equipo que lo mandó. */
    onKitchenSend: <T>(send: () => Promise<T>) => Promise<T>;
    /** Con qué vista se entra (los enlaces viejos `?s=creditos` llegan con "creditos"). */
    initialView?: CajaView;
    /** Con qué hoja del turno se entra (el enlace viejo `?s=turno` llega con "ver"). */
    initialSheet?: ShiftSheet | null;
}

export const GestionCaja = ({ token, onSessionExpired, onShiftChange, onKitchenSend, initialView = "mesas", initialSheet = null }: IGestionCajaProps) => {
    const [tables, setTables] = useState<ITableSummary[]>([]);
    const [isWorking, setIsWorking] = useState(false);
    const [shift, setShift] = useState<IShiftDetail | null>(null);
    const hasShift = Boolean(shift);
    const [view, setView] = useState<CajaView>(initialView);
    const [creditsCount, setCreditsCount] = useState(0);
    // El catálogo se pide por categoría, así que siempre hay una elegida
    const [categoryId, setCategoryId] = useState<string | null>(null);
    const [options, setOptions] = useState<IItem | null>(null);
    const [combos, setCombos] = useState<IPublicCombo[]>([]);
    const [comboToAdd, setComboToAdd] = useState<IPublicCombo | null>(null);
    const [isPaying, setIsPaying] = useState(false);
    const [isTicketOpen, setIsTicketOpen] = useState(false);
    const isCompact = useIsCompact();
    const [isVoiding, setIsVoiding] = useState(false);
    const [isReleasing, setIsReleasing] = useState(false);
    const [isConfirmingRelease, setIsConfirmingRelease] = useState(false);
    const [isRegisteringExit, setIsRegisteringExit] = useState(false);
    const [isOpeningTogo, setIsOpeningTogo] = useState(false);
    const [isOpeningAccount, setIsOpeningAccount] = useState(false);
    const [moving, setMoving] = useState<ITicketLine | null>(null);
    const [removing, setRemoving] = useState<ITicketLine | null>(null);
    const [noting, setNoting] = useState<ITicketLine | null>(null);
    const [error, setError] = useState("");
    const [tablesError, setTablesError] = useState("");
    const [isLoading, setIsLoading] = useState(true);

    const handleError = useCallback(
        (requestError: unknown, fallback: string) => {
            if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
            setError(requestError instanceof HttpError ? requestError.message : fallback);
        },
        [onSessionExpired]
    );

    /** Lo que quedaba ya estaba pagado y el API la cobró: se cierra igual que tras el último pago. */
    const closePaidTicket = async (paid: ITicket) => {
        setIsPaying(false);
        setIsTicketOpen(false);
        setIsConfirmingRelease(false);
        setError("");
        showSavedNotice(getSettledNotice(getTicketLabel(paid), paid.receiptNumber));
        const next = paid.tableAccounts.find((one) => one.id !== paid.id);
        if (!next) return null;
        try {
            return (await fetchTicket(token, next.id)).ticket;
        } catch (requestError) {
            handleError(requestError, "No pudimos abrir la siguiente cuenta.");
            return null;
        }
    };

    const { ticket, setTicket, applyTicket, addProduct, addCombo, changeQuantity, lastEdit, target, isSaving } =
        useTicketEdits(token, onSessionExpired, setError, closePaidTicket);
    const bar = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => {
        if (!lastEdit || !bar.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        bar.current.animate?.([
            { scale: "0.96", backgroundColor: "var(--sky)" },
            { scale: "1.02", offset: 0.45 },
            { scale: "1", backgroundColor: "transparent" },
        ], { duration: 290, easing: "ease-out" });
    }, [lastEdit]);
    const hasTicket = Boolean(ticket);
    const isLocked = isSaving || isWorking || isReleasing;

    const findCustomers = useCallback(
        async (name: string, signal: AbortSignal) => (await fetchCustomerMatches(token, name, signal)).matches,
        [token]
    );

    // La caja queda abierta todo el dia: revalida el menu para ver los cambios del tablero sin recargar
    const { categories: menuCategories } = useCategories({ live: true });
    // La pasta no tiene categoria propia: el dia de pasta va en su propia pestaña, de primera
    const { settings } = useSettings();
    const pastaItem = useMemo(
        () => (settings.pasta?.modifierIds ? { ...buildPastaItem(settings.pasta), modifier_ids: settings.pasta.modifierIds } : null),
        [settings.pasta]
    );
    const { topItems, isTopLoading, hasTop } = useTopItems(token, isItemOnSale);
    // Caja abre en lo más vendido (el día de pasta, en la pasta).
    // Los combos van en su pestaña solo mientras alguno está a la venta en caja
    const categories = useMemo(
        () => [
            ...(pastaItem ? [{ id: PASTA_TAB_ID, name: "Pasta" }] : []),
            ...(hasTop ? [{ id: TOP_TAB_ID, name: "Más vendidos" }] : []),
            ...(combos.length > 0 ? [{ id: COMBOS_TAB_ID, name: "Combos" }] : []),
            ...menuCategories,
        ],
        [pastaItem, hasTop, combos.length, menuCategories]
    );
    // Si la pestaña elegida desaparece (se acabó la hora del combo), vuelve a la primera
    const currentCategory = categories.some((category) => category.id === categoryId) ? categoryId! : categories[0]?.id;
    const isPastaTab = currentCategory === PASTA_TAB_ID;
    const isCombosTab = currentCategory === COMBOS_TAB_ID;
    const isTopTab = currentCategory === TOP_TAB_ID;
    const { items: categoryItems } = useItems(isPastaTab || isCombosTab || isTopTab ? undefined : currentCategory, "normal", { live: true });
    const items = useMemo(
        () => (isPastaTab && pastaItem ? [pastaItem] : isTopTab ? topItems : categoryItems),
        [isPastaTab, pastaItem, isTopTab, topItems, categoryItems]
    );
    const modifiers = useModifiers({ live: true });

    // Sin combos la caja sigue igual: un fallo aquí no se muestra como error
    useEffect(() => {
        const controller = new AbortController();
        const loadCombos = async () => {
            try {
                setCombos(await fetchCajaCombos(token, controller.signal));
            } catch (requestError) {
                if (requestError instanceof HttpError && requestError.status === 401) onSessionExpired();
            }
        };
        void loadCombos();
        const timer = window.setInterval(() => void loadCombos(), COMBOS_REFRESH_MS);
        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, [token, onSessionExpired]);

    /** El turno cambia desde la barra, la hoja del turno o los créditos: todos avisan aquí. */
    const handleShiftChange = useCallback(
        (next: IShiftDetail | null) => {
            setShift(next);
            onShiftChange(next);
        },
        [onShiftChange]
    );

    const loadTables = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const data = await fetchTables(token, signal);
                setTables(data.tables);
                handleShiftChange(data.shift);
                setTablesError("");
            } catch (requestError) {
                if (signal?.aborted) return;
                if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
                setTablesError(requestError instanceof HttpError ? requestError.message : "No pudimos cargar las mesas.");
            } finally {
                setIsLoading(false);
            }
            // Solo es el número de la pestaña Créditos: si falla, se queda el que había
            try {
                setCreditsCount((await fetchCredits(token, signal)).credits.length);
            } catch (requestError) {
                if (requestError instanceof HttpError && requestError.status === 401) onSessionExpired();
            }
        },
        [token, handleShiftChange, onSessionExpired]
    );

    // Con la cuenta abierta, los cambios del ticket no requieren volver a pedir todas las mesas.
    useEffect(() => {
        if (hasTicket) return;
        const controller = new AbortController();
        void loadTables(controller.signal);
        const timer = window.setInterval(() => void loadTables(controller.signal), TABLES_REFRESH_MS);

        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, [loadTables, hasTicket]);

    const withTicketReload = async <T,>(action: () => Promise<T>): Promise<T> => {
        try { return await action(); }
        catch (requestError) {
            if (requestError instanceof NetworkError && ticket) {
                setError(requestError.message);
                try {
                    const fresh = (await fetchTicket(token, ticket.id)).ticket;
                    if (fresh.status === "abierta") setTicket(fresh);
                    else { setIsPaying(false); setTicket(null); }
                } catch { setIsPaying(false); setTicket(null); }
            }
            throw requestError;
        }
    };

    const run = async (action: () => Promise<{ ticket: ITicket }>, fallback: string) => {
        if (isLocked) return null;
        setIsWorking(true);
        try {
            const data = await action();
            if (!hasTicket) {
                setOptions(null);
                setComboToAdd(null);
                setIsTicketOpen(false);
            }
            setIsConfirmingRelease(false);
            setError("");
            await applyTicket(data.ticket);
            return data.ticket;
        } catch (requestError) {
            if (requestError instanceof NetworkError && ticket) {
                try {
                    // Se cortó la respuesta, pero el envío ya la había cerrado
                    if (!(await applyTicket((await fetchTicket(token, ticket.id)).ticket))) return null;
                } catch { setTicket(null); }
            }
            handleError(requestError, fallback);
            return null;
        } finally {
            setIsWorking(false);
        }
    };

    // Solo lo que esta a la venta: un producto agotado o apagado no se ofrece en caja
    const visibleItems = useMemo(() => items.filter(isItemOnSale), [items]);

    // Con texto en el buscador se busca en todo el menú; sin texto, se ve la pestaña elegida
    const pastaSearchItems = useMemo(() => (pastaItem ? [pastaItem] : []), [pastaItem]);
    const menuSearch = useMenuSearch(menuCategories, pastaSearchItems, ticket?.id);
    const shownItems = menuSearch.isSearching ? menuSearch.matches.filter(isItemOnSale) : isCombosTab ? [] : visibleItems;
    const shownCombos = menuSearch.isSearching
        ? combos.filter((combo) => isNameMatch(combo.name, menuSearch.query))
        : isCombosTab
          ? combos
          : [];

    /* ---- Mapa de mesas ---- */
    if (!ticket) {
        const togoTables = tables.filter((table) => table.tableNumber === null);
        const diningTables = tables.filter((table) => table.tableNumber !== null);

        const openTogo = async (customerName: string) => {
            const opened = await run(() => openTable(token, 0, customerName), "No pudimos abrir el pedido para llevar.");
            if (opened) setIsOpeningTogo(false);
        };

        const renderTable = (table: ITableSummary) => (
            <TableCard
                key={table.ticketId ?? table.label}
                table={table}
                hasShift={hasShift}
                onOpen={() =>
                    void run(
                        // Las de para llevar se retoman por su cuenta: puede haber varias abiertas
                        () =>
                            table.tableNumber === null && table.ticketId !== null
                                ? fetchTicket(token, table.ticketId)
                                : openTable(token, table.tableNumber ?? 0),
                        "No pudimos abrir la mesa."
                    )
                }
            />
        );

        return (
            <>
                <ShiftBar
                    token={token}
                    shift={shift}
                    initialSheet={initialSheet}
                    onShiftChange={handleShiftChange}
                    onSessionExpired={onSessionExpired}
                />

                <div className="ges-cajafilters">
                    <div className="ges-seg ges-seg--filters" role="tablist" onKeyDown={handleTabKeys} aria-label="Qué vas a ver en Caja">
                        <button type="button" role="tab" aria-selected={view === "mesas"} onClick={() => setView("mesas")}>
                            Mesas
                        </button>
                        <button type="button" role="tab" aria-selected={view === "llevar"} onClick={() => setView("llevar")}>
                            Para llevar{togoTables.length > 0 ? ` · ${togoTables.length}` : ""}
                        </button>
                        <button type="button" role="tab" aria-selected={view === "creditos"} onClick={() => setView("creditos")}>
                            Créditos{creditsCount > 0 ? ` · ${creditsCount}` : ""}
                        </button>
                    </div>
                    <div className="ges-cajafilters__acts">
                        <button type="button" className="ges-btn ges-btn--sm" onClick={() => setIsRegisteringExit(true)}>Sacar sin cobrar</button>
                        <SoldOutButton token={token} onSessionExpired={onSessionExpired} />
                    </div>
                </div>

                {error || tablesError ? <p className="ges-error" role="alert">{error || tablesError}</p> : null}
                {!hasShift && !isLoading && view !== "creditos" ? (
                    <p className="ges-warning">
                        No hay turno abierto. Ábrelo arriba para tomar pedidos y cobrar.
                    </p>
                ) : null}

                {view === "creditos" ? (
                    <GestionCreditos
                        token={token}
                        onSessionExpired={onSessionExpired}
                        onShiftChange={handleShiftChange}
                        onCountChange={setCreditsCount}
                    />
                ) : isLoading ? (
                    <OpsSkeleton label="Cargando las mesas…" />
                ) : view === "llevar" ? (
                    <div className="ges-tables">
                        <button
                            type="button"
                            className="ges-table ges-table--new"
                            disabled={!hasShift}
                            onClick={() => setIsOpeningTogo(true)}
                        >
                            <b aria-hidden="true">+</b>
                            <span>Nuevo para llevar</span>
                        </button>
                        {togoTables.map(renderTable)}
                    </div>
                ) : (
                    <div className="ges-tables">{diningTables.map(renderTable)}</div>
                )}

                {isRegisteringExit ? <InventoryExitDialog token={token} onClose={() => setIsRegisteringExit(false)} onSessionExpired={onSessionExpired} /> : null}
                {isOpeningTogo ? <TogoDialog onOpen={openTogo} onClose={() => setIsOpeningTogo(false)} /> : null}
            </>
        );
    }

    /* ---- Cuenta abierta ---- */
    const pending = ticket.lines.filter((line) => !line.sentAt);
    const sent = ticket.lines.filter((line) => line.sentAt);
    // La cocina ya entregó todo lo enviado: solo falta cobrar
    const isDelivered = sent.length > 0 && ticket.inKitchen === 0;
    const label = getTicketLabel(ticket);
    const hasRemoved = Boolean(ticket.removedLines?.length);
    const tableNumber = ticket.tableNumber;
    // Una mesa con varias cuentas: los textos hablan de "la cuenta de Ana", no de cerrar la mesa
    const hasSiblings = ticket.tableAccounts.length > 1;
    const accountName = getAccountName(ticket);
    const otherAccounts = ticket.tableAccounts.filter((one) => one.id !== ticket.id);
    // Cobro Mixto por partes en curso: el dinero ya recibido se ve junto al total
    const partialsCount = ticket.payments?.length ?? 0;
    const hasPartials = partialsCount > 0;
    const missing = roundMoney(ticket.total - ticket.paidAmount);

    /** Tras cobrar o cerrar una cuenta, la siguiente de la mesa; si no queda ninguna, el mapa. */
    const showNextAccount = async (remaining: ITableAccount[]) => {
        const next = remaining.find((one) => one.id !== ticket.id);
        if (next) {
            await run(() => fetchTicket(token, next.id), "No pudimos abrir la siguiente cuenta.");
            return;
        }
        setTicket(null);
    };

    // Vacía se cierra al tocar; con productos sin enviar pide un segundo toque para no perderlos
    const release = async () => {
        if (pending.length > 0 && !isConfirmingRelease) {
            setIsConfirmingRelease(true);
            return;
        }

        setIsReleasing(true);
        try {
            await releaseTicket(token, ticket.id);
            setError("");
            await showNextAccount(otherAccounts);
        } catch (requestError) {
            handleError(requestError, "No pudimos cerrar la mesa.");
        } finally {
            setIsReleasing(false);
            setIsConfirmingRelease(false);
        }
    };

    const addItem = (item: IItem) => {
        const variantId = item.variants?.[0]?.variant_id;
        if (!variantId) return;

        if (hasItemModifiers(item, modifiers)) {
            setOptions(item);
            return;
        }
        setIsConfirmingRelease(false);
        addProduct(item);
        menuSearch.setQuery("");
    };

    const ticketTitle = tableNumber !== null ? `Mesa ${tableNumber}` : `Cuenta de ${getLowerLabel(label)}`;
    // Una cuenta que quedó vacía se cierra al salir: abierta y en cero no deja cerrar el turno.
    // En una mesa con varias cuentas no, porque pudo abrirse a propósito para alguien que ya llega
    const isEmptyAlone = ticket.lines.length === 0 && !hasRemoved && !hasPartials && !hasSiblings;
    const showTables = async () => {
        setIsConfirmingRelease(false);
        if (isEmptyAlone) {
            setIsReleasing(true);
            // Si no se pudo cerrar se sale igual: la cuenta sigue en el mapa
            await releaseTicket(token, ticket.id, true).catch(() => undefined);
            setIsReleasing(false);
        }
        setTicket(null);
    };

    /** Lo pendiente sale a cocina antes de cobrar. Tras un corte se relee la cuenta para no enviarlo dos veces. */
    const sendPending = async () => {
        let sentTicket: ITicket;
        try {
            sentTicket = (await onKitchenSend(() => sendTicketToKitchen(token, ticket.id))).ticket;
        } catch (requestError) {
            sentTicket = (await fetchTicket(token, ticket.id)).ticket;
            if (sentTicket.lines.some((line) => !line.sentAt)) {
                await applyTicket(sentTicket);
                throw requestError;
            }
        }
        return applyTicket(sentTicket);
    };

    /** Se cerró la hoja de Quitar tras un corte: se mira la cuenta real antes de seguir. */
    const reloadTicket = async () => {
        setIsWorking(true);
        try {
            const { ticket: fresh } = await fetchTicket(token, ticket.id);
            if (fresh.status === "abierta" || fresh.status === "cobrada") await applyTicket(fresh);
            else setTicket(null);
        } catch (requestError) {
            setTicket(null);
            if (requestError instanceof HttpError && requestError.status === 401) onSessionExpired();
            else setError("No pudimos confirmar si se quitó. Vuelve a abrir la cuenta para revisarla.");
        } finally {
            setIsWorking(false);
        }
    };
    const productsCount = ticket.lines.reduce((sum, line) => sum + line.quantity, 0);
    // En el teléfono la cuenta no se pinta junto al catálogo: la barra de abajo abre el ticket en una hoja
    const hasBar = isCompact && ticket.lines.length > 0;
    const payAction = getPayAction(ticket, pending.length, formatCash);
    const payLabel = hasShift ? payAction.label : "Abre el turno primero";

    const openAccount = (id: number) => {
        if (isLocked || id === ticket.id) return;
        void run(() => fetchTicket(token, id), "No pudimos abrir esa cuenta.");
    };

    const renderAccountPicker = () => (
        <>
            {tableNumber !== null ? (
                <SheetSelect<number>
                    label="Cuenta"
                    className="ges-select"
                    value={ticket.id}
                    options={ticket.tableAccounts.map((one) => ({
                        id: one.id,
                        label: getAccountName(one),
                        count: formatCash(one.id === ticket.id ? ticket.total : one.total),
                    }))}
                    onChange={openAccount}
                    action={{ label: "+ Cuenta", disabled: isLocked || !hasShift, onSelect: () => setIsOpeningAccount(true) }}
                />
            ) : null}

            {tableNumber !== null ? (
                <div className="ges-accounts fsheet-wide" role="group" aria-label="Cuentas de la mesa">
                    {ticket.tableAccounts.map((one) => (
                        <button
                            key={one.id}
                            type="button"
                            className="ges-account-chip"
                            aria-pressed={one.id === ticket.id}
                            disabled={isLocked}
                            onClick={() => openAccount(one.id)}
                        >
                            <b>{getAccountName(one)}</b>
                            <span>{formatCash(one.id === ticket.id ? ticket.total : one.total)}</span>
                        </button>
                    ))}
                    <button
                        type="button"
                        className="ges-account-chip is-add"
                        disabled={isLocked || !hasShift}
                        onClick={() => setIsOpeningAccount(true)}
                    >
                        + Cuenta
                    </button>
                </div>
            ) : null}
        </>
    );

    /** `afterClose` cierra la hoja antes de abrir un diálogo (los diálogos quedan debajo de la hoja). */
    const renderLines = (afterClose: (after: () => void) => void = (after) => after()) => (
        <TicketLines
            lines={ticket.lines}
            pending={pending}
            sent={sent}
            removed={ticket.removedLines}
            isDelivered={isDelivered}
            tableNumber={tableNumber}
            isLocked={isLocked}
            isWorking={isWorking || isReleasing}
            target={target}
            lastEdit={lastEdit}
            onChangeQuantity={(id, quantity) => {
                setIsConfirmingRelease(false);
                changeQuantity(id, quantity);
            }}
            onMove={(line) => afterClose(() => setMoving(line))}
            onRemove={ticket.removedLines ? (line) => afterClose(() => setRemoving(line)) : undefined}
            onNote={(line) => afterClose(() => setNoting(line))}
        />
    );

    const renderTotals = () => (
        <>
            <TicketTotals ticket={ticket} />

            {hasPartials ? (
                <div className="ges-paid-strip">
                    <span>
                        Pagado {formatCash(ticket.paidAmount)} en {partialsCount}{" "}
                        {partialsCount === 1 ? "pago" : "pagos"}
                    </span>
                    <b>Falta {formatCash(missing)}</b>
                    <span className="ges-paid-strip__bar" aria-hidden="true">
                        <i style={{ width: `${Math.min(100, (ticket.paidAmount / Math.max(ticket.total, 0.01)) * 100)}%` }} />
                    </span>
                </div>
            ) : null}
        </>
    );

    const sendToKitchen = () =>
        void run(() => onKitchenSend(() => sendTicketToKitchen(token, ticket.id)), "No pudimos enviar a cocina.");

    /** Con todo pagado no se abre el cobro: enviar lo que falta cierra la cuenta. */
    const openPay = () => (payAction.onlySends ? sendToKitchen() : setIsPaying(true));

    const renderSendButton = () => (
        <button
            type="button"
            className="ges-btn ges-btn--block"
            disabled={isLocked || pending.length === 0 || !hasShift}
            onClick={sendToKitchen}
        >
            {pending.length > 0 ? `Enviar ${pending.length} a cocina` : isDelivered ? "Todo entregado" : "Todo está en cocina"}
        </button>
    );

    const renderPayButton = (onPay: () => void) => (
        <button
            type="button"
            className="ges-btn ges-btn--solid ges-btn--block"
            disabled={isLocked || ticket.lines.length === 0 || !hasShift}
            onClick={onPay}
        >
            {isSaving ? "Actualizando…" : payLabel}
        </button>
    );

    /** Sin nada en cocina la mesa se cierra sin motivo; con algo enviado, aunque se quitara, se anula. */
    const renderCloseButton = (afterClose: (after: () => void) => void = (after) => after()) =>
        sent.length === 0 && !hasRemoved ? (
            <button
                type="button"
                className="ges-btn ges-btn--sm ges-btn--block"
                disabled={isLocked}
                // El primer toque con productos solo pide confirmar: la hoja sigue abierta hasta el segundo
                onClick={() => (pending.length > 0 && !isConfirmingRelease ? void release() : afterClose(() => void release()))}
            >
                {isReleasing
                    ? "Cerrando…"
                    : isConfirmingRelease
                      ? `Sí, cerrar y borrar ${pending.length} ${pending.length === 1 ? "producto" : "productos"}`
                      : hasSiblings
                        ? `Cerrar la cuenta de ${accountName}`
                        : "Cerrar la mesa"}
            </button>
        ) : (
            <button
                type="button"
                className="ges-btn ges-btn--sm ges-btn--block"
                disabled={isLocked}
                onClick={() => afterClose(() => setIsVoiding(true))}
            >
                Anular la cuenta
            </button>
        );

    return (
        <>

            {isCompact ? (
                <div className="ges-ticket__head ges-ticket__head--compact">
                    <h2>{ticketTitle}</h2>
                    <button type="button" className="ges-btn ges-btn--sm" disabled={isLocked} onClick={() => void showTables()}>
                        Ver mesas
                    </button>
                </div>
            ) : null}

            {/* Vacía no hay barra ni ticket que abrir: el botón de cerrar queda aquí */}
            {isCompact && ticket.lines.length === 0 ? <RemovedLines lines={ticket.removedLines} /> : null}
            {isCompact && ticket.lines.length === 0 ? renderCloseButton() : null}

            <div className={`ges-account${hasBar ? " has-bar" : ""}`}>
                <Catalog
                    categories={categories}
                    currentCategory={currentCategory}
                    error={error}
                    hasShift={hasShift}
                    search={menuSearch.query}
                    onSearchChange={menuSearch.setQuery}
                    combos={shownCombos}
                    visibleItems={shownItems}
                    isLoading={isTopTab && isTopLoading && !menuSearch.isSearching}
                    modifiers={modifiers}
                    onCategoryChange={setCategoryId}
                    onPickCombo={setComboToAdd}
                    isWorking={isWorking || isReleasing}
                    onAddItem={addItem}
                />

                {!isCompact ? (
                    <aside className="ges-ticket">
                        <div className="ges-ticket__head">
                            <h2>{ticketTitle}</h2>
                            <button type="button" className="ges-btn ges-btn--sm" disabled={isLocked} onClick={() => void showTables()}>
                                Ver mesas
                            </button>
                        </div>

                        {renderAccountPicker()}

                        {renderLines()}

                        <div className="ges-ticket__foot">
                            {renderTotals()}
                            {renderSendButton()}
                            {renderPayButton(openPay)}
                            {renderCloseButton()}
                        </div>
                    </aside>
                ) : null}
            </div>

            {hasBar ? (
                <div className="ges-accountbar">
                    <button type="button" ref={bar} className="ges-accountbar__sum" aria-haspopup="dialog" onClick={() => setIsTicketOpen(true)}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
                            <path d="M9 8h6M9 12h6" />
                        </svg>
                        <span>
                            <small>
                                {productsCount} {productsCount === 1 ? "producto" : "productos"} · ver cuenta
                            </small>
                            <b><AnimatedPrice value={hasPartials ? missing : ticket.total} format={formatCash} live={false} /></b>
                        </span>
                    </button>
                    <button
                        type="button"
                        className="ges-btn"
                        disabled={isLocked || pending.length === 0 || !hasShift}
                        aria-label={pending.length > 0 ? `Enviar ${pending.length} a cocina` : undefined}
                        onClick={sendToKitchen}
                    >
                        {pending.length > 0 ? `Enviar ${pending.length}` : isDelivered ? "Entregado" : "En cocina"}
                    </button>
                    <button
                        type="button"
                        className="ges-btn ges-btn--solid"
                        disabled={isLocked || !hasShift}
                        onClick={openPay}
                    >
                        {isSaving ? "Guardando" : hasShift ? payAction.shortLabel : "Sin turno"}
                    </button>
                </div>
            ) : null}

            {isCompact && isTicketOpen ? (
                <FullSheet
                    title={ticketTitle}
                    onClose={() => setIsTicketOpen(false)}
                    footer={(close) => (
                        <>
                            <div className="fsheet__foot-sum">
                                <small>{hasPartials ? "Falta" : "Total"}</small>
                                <b><AnimatedPrice value={hasPartials ? missing : ticket.total} format={formatCash} live={false} /></b>
                            </div>
                            {renderPayButton(() => close(openPay))}
                        </>
                    )}
                >
                    {(close) => (
                        <div className="ges-ticketsheet">
                            {renderAccountPicker()}
                            {error ? <p className="ges-error" role="alert">{error}</p> : null}
                            {renderLines(close)}
                            <div className="ges-ticketsheet__totals">{renderTotals()}</div>
                            {renderSendButton()}
                            {renderCloseButton(close)}
                        </div>
                    )}
                </FullSheet>
            ) : null}

            {options ? (
                <OptionsDialog
                    item={items.find((item) => item.id === options.id) ?? menuSearch.matches.find((item) => item.id === options.id) ?? options}
                    isEveryGroupRequired={options.id === pastaItem?.id}
                    onClose={() => setOptions(null)}
                    onAdd={(chosen, note) => {
                        setIsConfirmingRelease(false);
                        addProduct(options, chosen, note);
                        menuSearch.setQuery("");
                        setOptions(null);
                    }}
                />
            ) : null}

            {comboToAdd ? (
                <ComboDialog
                    combo={comboToAdd}
                    onClose={() => setComboToAdd(null)}
                    onAdd={(choices, note) => {
                        setIsConfirmingRelease(false);
                        addCombo(comboToAdd, choices, note);
                        menuSearch.setQuery("");
                        setComboToAdd(null);
                    }}
                />
            ) : null}

            {noting ? (
                <LineNoteDialog
                    line={noting}
                    onClose={() => setNoting(null)}
                    onSave={async (note) => {
                        const data = await setTicketLineNote(token, ticket.id, noting.id, note);
                        setNoting(null);
                        setError("");
                        await applyTicket(data.ticket);
                    }}
                />
            ) : null}

            {isVoiding ? (
                <VoidDialog
                    label={label}
                    onClose={() => setIsVoiding(false)}
                    onVoid={async (reason) => {
                        await voidTicket(token, ticket.id, reason);
                        setIsVoiding(false);
                        await showNextAccount(otherAccounts);
                    }}
                />
            ) : null}

            {isOpeningAccount && tableNumber !== null ? (
                <NewAccountDialog
                    tableLabel={`Mesa ${tableNumber}`}
                    askCurrentName={ticket.tableAccounts.length === 1 && !ticket.customerName}
                    onClose={() => setIsOpeningAccount(false)}
                    onOpen={async (customerName, currentName) => {
                        if (currentName) await renameTicket(token, ticket.id, currentName);
                        const data = await openTableAccount(token, tableNumber, customerName);
                        setTicket(data.ticket);
                        setIsOpeningAccount(false);
                        setError("");
                    }}
                />
            ) : null}

            {moving && tableNumber !== null ? (
                <MoveDialog
                    line={moving}
                    accounts={otherAccounts}
                    willClose={(quantity) => willCloseAfterRemoval(ticket, moving.id, quantity)}
                    onClose={() => setMoving(null)}
                    onMove={async (target, quantity) => {
                        const toTicketId =
                            "ticketId" in target
                                ? target.ticketId
                                : (await openTableAccount(token, tableNumber, target.newName)).ticket.id;
                        const data = await withTicketReload(() => moveTicketLine(token, ticket.id, moving.id, toTicketId, quantity));
                        setMoving(null);
                        setError("");
                        await applyTicket(data.ticket);
                    }}
                />
            ) : null}

            {removing ? (
                <RemoveLineDialog
                    line={removing}
                    willClose={(quantity) => willCloseAfterRemoval(ticket, removing.id, quantity)}
                    onClose={(isUncertain) => {
                        setRemoving(null);
                        if (isUncertain) void reloadTicket();
                    }}
                    onRemove={async (content, requestId) => {
                        const data = await removeSentTicketLine(token, ticket.id, removing.id, { ...content, requestId });
                        setRemoving(null);
                        setError("");
                        // Si lo que queda ya estaba pagado, el aviso es el del cobro
                        if (await applyTicket(data.ticket)) showSavedNotice("Quitado de la cuenta. Cocina ya lo ve.");
                    }}
                />
            ) : null}

            {isPaying ? (
                <PayDialog
                    ticket={ticket}
                    pendingCount={pending.length}
                    onClose={() => setIsPaying(false)}
                    onPay={async (payments, shouldSend, change = 0) => {
                        try {
                            // Si al enviar lo pendiente la cuenta se cerró sola, no se cobra otra vez
                            const data = await continueIfOpen(shouldSend ? sendPending : null, () => payTicket(token, ticket.id, payments));
                            if (!data) return;
                            showSavedNotice(getPaidNotice(label, change));
                            setIsPaying(false);
                            await showNextAccount(data.ticket.tableAccounts);
                        } catch (requestError) {
                            if (requestError instanceof NetworkError) {
                                setError(requestError.message);
                                // Antes de repetir se consulta el estado real; nunca se supone que el cobro falló.
                                try {
                                    const fresh = await fetchTicket(token, ticket.id);
                                    if (fresh.ticket.status === "cobrada") {
                                        setIsPaying(false);
                                        setError("");
                                        showSavedNotice(getPaidNotice(label, change));
                                        await showNextAccount(fresh.ticket.tableAccounts);
                                    } else setTicket(fresh.ticket);
                                } catch { setIsPaying(false); setTicket(null); }
                            }
                            throw requestError;
                        }
                    }}
                    onRemovePayment={async (index) => {
                        const data = await withTicketReload(() => removeTicketPayment(token, ticket.id, index));
                        setTicket(data.ticket);
                    }}
                    onCredit={async (customerName, shouldSend) => {
                        // Igual que al cobrar: sale de la mesa y se salta a la siguiente cuenta
                        const data = await continueIfOpen(shouldSend ? sendPending : null, () =>
                            withTicketReload(() => giveTicketCredit(token, ticket.id, customerName)));
                        if (!data) return;
                        setIsPaying(false);
                        await showNextAccount(data.ticket.tableAccounts);
                    }}
                    onFindCustomers={findCustomers}
                    onAssignCustomer={async (customerId) => {
                        const data = await withTicketReload(() => assignTicketCustomer(token, ticket.id, customerId));
                        setTicket((current) => (current ? { ...current, customer: data.customer } : current));
                    }}
                />
            ) : null}
        </>
    );
};
