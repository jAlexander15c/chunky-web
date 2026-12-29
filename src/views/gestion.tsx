import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { AnimatePresence } from "motion/react";

import {
    COLLABORATOR_ROLES,
    HttpError,
    ROLE_LABEL,
    fetchShift,
    fetchStaffMe,
    formatCash,
    getEffectiveRoles,
    getGestionToken,
    isChangeForTeam,
    logoutGestion,
    setGestionToken,
} from "@/helpers";
import type { CollaboratorRole, IGestionSession, IShiftDetail, IStaffLogin } from "@/helpers";
import { useCourierTracking } from "@/hooks/useCourierTracking";
import { useDeliveryFeed } from "@/hooks/useDeliveryFeed";
import { useKitchenFeed } from "@/hooks/useKitchenFeed";
import { useOrderAlerts } from "@/hooks/useOrderAlerts";
import type { OrderAlertsStatus } from "@/hooks/useOrderAlerts";
import { shouldOfferFaceId } from "@/hooks/useStaffAccess";

import { confirmUnsavedChanges, useUnsavedNavigation } from "@/hooks/useUnsavedChanges";
import { SavedNotice } from "@/components/saved-notice";
import { FullSheet } from "@/components";

import { GestionCaja } from "./gestion/caja";
import type { CajaView } from "./gestion/caja";
import type { ShiftSheet } from "./gestion/caja/shift-bar";
import { KitchenToast } from "./gestion/cocina";
import { GestionInventario } from "./gestion/inventario";
import { GestionPasteleria } from "./gestion/pasteleria";
import { GestionPedidos } from "./gestion/pedidos";
import { GestionChoosePin, GestionLogin } from "./gestion/login";
import { ADMIN_SECTIONS, getAdminSectionHref } from "./admin-sections";
import { SECTIONS } from "./gestion/sections";
import type { Section } from "./gestion/sections";
import { AccessPanel, FaceIdOffer } from "./staff-access";

import "@/styles/ops.css";
import "./gestion.css";
import "./admin.css";

/** Si el grupo Administración del menú se dejó abierto en este equipo. */
const ADMIN_OPEN_KEY = "chunky-gestion-admin-open";

const readAdminOpen = () => {
    try {
        return window.localStorage.getItem(ADMIN_OPEN_KEY) === "1";
    } catch {
        return false;
    }
};

const storeAdminOpen = (isOpen: boolean) => {
    try {
        window.localStorage.setItem(ADMIN_OPEN_KEY, isOpen ? "1" : "0");
    } catch {
        return;
    }
};

/** Por que no se pueden activar los avisos aqui, al tocar "Activar avisos". */
const ALERT_HINT: Record<OrderAlertsStatus, string> = {
    homeScreen:
        "Para recibir avisos con la pantalla apagada, abre Gestión desde su ícono: en Safari toca Compartir → Agregar a inicio, entra desde ese ícono y toca Activar avisos.",
    denied: "Las notificaciones están bloqueadas. Actívalas en Ajustes → Notificaciones → Gestión y vuelve a entrar.",
    unsupported: "Este navegador no recibe avisos. Usa Safari en el iPad o Chrome.",
    loading: "",
    off: "",
    on: "",
};

const useGestionHead = () => {
    useEffect(() => {
        const previousTitle = document.title;
        document.title = "Gestión · Chunky Bites";
        return () => {
            document.title = previousTitle;
        };
    }, []);
};

interface IGestionShellProps {
    token: string;
    meId: number;
    name: string;
    roles: CollaboratorRole[];
    onLogout: () => void;
    onTokenChange: (login: IStaffLogin) => void;
}

/** En el teléfono la barra de abajo muestra hasta cinco; con más, cuatro y "Más" abre el resto a pantalla completa. */
const MAX_BOTTOM_ITEMS = 5;

const MoreIcon = () => (
    <svg className="ges-nav__ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="5" cy="12" r="1.5" />
        <circle cx="12" cy="12" r="1.5" />
        <circle cx="19" cy="12" r="1.5" />
    </svg>
);

/** El icono de una sección del tablero, con el mismo tamaño que los de Gestión. */
const AdminSectionIcon = ({ icon }: { icon: ReactNode }) => (
    <svg className="ges-nav__ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {icon}
    </svg>
);

const ChevronIcon = ({ isOpen }: { isOpen: boolean }) => (
    <svg className={`ges-chevron${isOpen ? " is-open" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 6l6 6-6 6" />
    </svg>
);

/** Texto de un aviso de la cabecera: completo en pantalla ancha, corto en el teléfono. */
const ChipText = ({ full, short }: { full: string; short: string }) => (
    <>
        <span className="ges-chip__full">{full}</span>
        <span className="ges-chip__short">{short}</span>
    </>
);

const GestionShell = ({ token, meId, name, roles, onLogout, onTokenChange }: IGestionShellProps) => {
    const navigate = useNavigate();
    useUnsavedNavigation();
    const [shift, setShift] = useState<IShiftDetail | null>(null);
    // El tablero (/admin) es de quien tiene el rol admin: sus secciones van en el mismo menú
    const isAdmin = roles.includes("admin");

    // Solo se ofrece lo que esta persona puede hacer
    const available = useMemo(() => SECTIONS.filter((one) => one.roles.some((role) => roles.includes(role))), [roles]);
    // Al tocar una notificacion se llega con ?s=cocina o ?s=delivery (hoy, Pedidos). Turno y Créditos ya no son secciones:
    // los enlaces viejos (?s=turno, ?s=creditos) llevan a Caja con la hoja del turno o la pestaña Créditos
    const [sectionParams, setSectionParams] = useSearchParams();
    const requested = sectionParams.get("s");
    const section: Section = (() => {
        const target =
            requested === "turno" || requested === "creditos" ? "caja" : requested === "cocina" || requested === "delivery" ? "pedidos" : requested;
        return available.find((one) => one.id === target)?.id ?? available[0]?.id ?? "inventario";
    })();
    useEffect(() => {
        if (requested === section) return;
        setSectionParams((params) => { params.set("s", section); params.delete("f"); return params; }, { replace: true });
    }, [requested, section, setSectionParams]);
    // Solo vale para la primera entrada a Caja: al volver desde otra sección, Caja abre normal
    const [cajaStart, setCajaStart] = useState<{ view: CajaView; sheet: ShiftSheet | null } | null>(() =>
        requested === "turno"
            ? { view: "mesas", sheet: "ver" }
            : requested === "creditos"
              ? { view: "creditos", sheet: null }
              : null
    );
    const [isAdminOpen, setIsAdminOpen] = useState(readAdminOpen);
    const toggleAdmin = () => {
        const next = !isAdminOpen;
        setIsAdminOpen(next);
        storeAdminOpen(next);
    };

    const current = available.find((one) => one.id === section) ?? available[0];

    // Caja avisa el turno al cargar. Quien entra directo a otra sección
    // (un aviso de pedido abre Cocina) también tiene que ver el turno como está
    const isCaja = roles.includes("caja");
    const isPedidosOpen = current?.id === "pedidos";
    useEffect(() => {
        // Sin pasar por el router: solo se ajusta la dirección para poder compartirla o recargarla
        if (!isPedidosOpen) return;
        const url = new URL(window.location.href);
        url.searchParams.set("s", "pedidos");
        // Enlaces viejos con el filtro de Retiro o Domicilio: ya no hay filtro
        url.searchParams.delete("f");
        if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
    }, [isPedidosOpen]);
    const reportsShift = current?.id === "caja";
    useEffect(() => {
        if (!isCaja || reportsShift) return;
        const controller = new AbortController();
        fetchShift(token, controller.signal)
            .then((data) => setShift(data.shift))
            .catch(() => {
                // Si falla, el aviso se queda como estaba: no es motivo para sacar a nadie
            });
        return () => controller.abort();
    }, [token, isCaja, reportsShift]);

    // Los pedidos de la web se siguen en cualquier seccion: quien cobra tambien atiende la cocina
    const kitchen = useKitchenFeed(token, roles.includes("caja"), onLogout);
    // Y los avisos llegan aunque la tablet este bloqueada. A la pastelera le llegan las cotizaciones nuevas
    const canReceiveAlerts = roles.includes("caja") || roles.includes("pastelera");
    const alerts = useOrderAlerts(token, canReceiveAlerts, onLogout);
    const [isAlertHintOpen, setIsAlertHintOpen] = useState(false);
    const alertHint = alerts.error || (isAlertHintOpen ? ALERT_HINT[alerts.status] : "");
    // Sonido y avisos se piden con un solo toque; lo que ya está activo no se vuelve a pedir
    const isSoundMissing = isCaja && !kitchen.isSoundOn;
    const areAlertsMissing = canReceiveAlerts && alerts.status !== "on" && alerts.status !== "loading";
    const soundAlertsLabel = isSoundMissing && areAlertsMissing ? "Activar sonido y avisos" : isSoundMissing ? "Activar sonido" : "Activar avisos";
    const activeSoundAlertsLabel = isCaja && canReceiveAlerts ? "Sonido y avisos" : isCaja ? "Sonido" : "Avisos";
    const activateSoundAndAlerts = () => {
        if (isSoundMissing) kitchen.turnSoundOn();
        if (!areAlertsMissing) return;
        if (alerts.status === "off") void alerts.activate();
        else setIsAlertHintOpen((isOpen) => !isOpen);
    };

    // Delivery tambien: suena el pedido nuevo por WhatsApp y el repartidor sigue compartiendo
    // su ubicacion aunque cambie de seccion
    const canDeliver = roles.includes("caja") || roles.includes("repartidor");
    const delivery = useDeliveryFeed(token, canDeliver, onLogout, roles.includes("caja"));
    const myOutOrderIds = delivery.orders.filter((order) => order.outAt && order.courierId === meId).map((order) => order.id);
    const tracking = useCourierTracking(token, myOutOrderIds, onLogout);
    // Quien cobra ve lo que espera a cocina o a confirmación (sin contar dos veces el mismo pedido); el repartidor, lo listo para salir
    const pedidosBadge = isCaja
        ? new Set([
            // En pausa cuenta solo si el cambio de producto ya le toca al equipo
            ...kitchen.orders.filter((order) => (order.isPaused ? isChangeForTeam(order.change) : !order.acceptedAt)).map((order) => order.id),
            ...delivery.orders.filter((order) => order.status === "PENDING_CONFIRMATION" && !order.isPaused).map((order) => order.id),
        ]).size
        : delivery.readyToGoCount;

    const [isMoreOpen, setIsMoreOpen] = useState(false);
    const closeMore = useCallback(() => setIsMoreOpen(false), []);

    const openSection = (id: Section) => {
        if (id === section) return;
        if (!confirmUnsavedChanges()) return;
        setSectionParams((params) => { params.set("s", id); params.delete("f"); return params; });
        setCajaStart(null);
    };

    /** Pedidos que esperan a caja o a cocina; al repartidor, los listos para salir. */
    const getBadge = (id: Section) => {
        if (id === "pedidos" && pedidosBadge > 0)
            return (
                <span className="ges-nav__badge" aria-label={isCaja ? `${pedidosBadge} pedidos por atender` : `${pedidosBadge} listos para salir`}>
                    {pedidosBadge}
                </span>
            );
        return null;
    };

    // En el teléfono, "Más" aparece si no caben las secciones o si es admin: ahí está el grupo Administración
    const hasMore = available.length > MAX_BOTTOM_ITEMS || isAdmin;
    const overflow = hasMore ? available.slice(MAX_BOTTOM_ITEMS - 1) : [];
    const currentInOverflow = overflow.find((one) => one.id === current?.id);

    if (!current) {
        return (
            <div className="ges ges-gate">
                <div className="ges-gate__panel">
                    <span className="ges-gate__mark script">Gestión</span>
                    <h1>Sin permisos</h1>
                    <p>Tu PIN funciona, pero todavía no tiene ninguna sección asignada. Pídele al administrador que te dé caja, inventario, repostería o repartidor.</p>
                    <button type="button" className="ges-btn ges-btn--block" onClick={() => { if (confirmUnsavedChanges()) onLogout(); }}>Salir</button>
                </div>
            </div>
        );
    }

    return (
        <div className="ges ges-shell">
            <nav className="ges-nav" aria-label="Secciones de gestión">
                <div className="ges-nav__brand script">Gestión</div>
                {available.map((one, index) => (
                    <button
                        key={one.id}
                        type="button"
                        className={`ges-nav__item${hasMore && index >= MAX_BOTTOM_ITEMS - 1 ? " is-overflow" : ""}`}
                        aria-current={current.id === one.id}
                        onClick={() => openSection(one.id)}
                    >
                        {one.icon}
                        {one.label}
                        {getBadge(one.id)}
                    </button>
                ))}
                {hasMore ? (
                    <button
                        type="button"
                        className="ges-nav__item ges-nav__more"
                        aria-current={Boolean(currentInOverflow)}
                        aria-haspopup="dialog"
                        onClick={() => setIsMoreOpen(true)}
                    >
                        {currentInOverflow ? currentInOverflow.icon : <MoreIcon />}
                        {currentInOverflow ? currentInOverflow.label : "Más"}
                        {overflow.some((one) => one.id !== currentInOverflow?.id && getBadge(one.id)) ? (
                            <span className="ges-nav__dot" aria-label="Hay pendientes en otras secciones" />
                        ) : null}
                    </button>
                ) : null}
                {isAdmin ? (
                    <div className="ges-nav__admin">
                        <button
                            type="button"
                            className="ges-nav__label ges-nav__toggle"
                            aria-expanded={isAdminOpen}
                            aria-controls="ges-nav-admin-list"
                            onClick={toggleAdmin}
                        >
                            Administración
                            <ChevronIcon isOpen={isAdminOpen} />
                        </button>
                        {isAdminOpen ? (
                            <div id="ges-nav-admin-list" role="group" aria-label="Administración">
                                {ADMIN_SECTIONS.map((one) => (
                                    <Link key={one.id} className="ges-nav__item ges-nav__item--sub" to={getAdminSectionHref(one.id)}>
                                        <AdminSectionIcon icon={one.icon} />
                                        {one.label}
                                    </Link>
                                ))}
                            </div>
                        ) : null}
                    </div>
                ) : null}
                <div className="ges-nav__foot">
                    {name || "equipo"}
                    <span>{roles.map((role) => ROLE_LABEL[role]).join(" · ") || "sin permisos"}</span>
                </div>
            </nav>

            {isMoreOpen ? (
                <FullSheet title="Ir a…" onClose={closeMore}>
                    {(close) => (
                        <>
                            {isAdmin ? (
                                <button type="button" className="ges-btn ges-btn--solid ges-back-admin" onClick={() => close(() => navigate(getAdminSectionHref("resumen")))}>
                                    Volver al tablero
                                </button>
                            ) : null}
                            <div className="fsheet__group">
                                {available.map((one) => (
                                    <button
                                        key={one.id}
                                        type="button"
                                        className="fsheet__opt"
                                        aria-current={current.id === one.id}
                                        onClick={() => close(() => openSection(one.id))}
                                    >
                                        <span className="fsheet__ico">{one.icon}</span>
                                        <span className="fsheet__text">
                                            <b>{one.label}</b>
                                            <small>{one.sub}</small>
                                        </span>
                                        {getBadge(one.id)}
                                    </button>
                                ))}
                            </div>
                            {isAdmin ? (
                                <div className="fsheet__group">
                                    <button
                                        type="button"
                                        className="fsheet__label ges-sheet-toggle"
                                        aria-expanded={isAdminOpen}
                                        aria-controls="ges-sheet-admin-list"
                                        onClick={toggleAdmin}
                                    >
                                        Otras secciones del tablero
                                        <ChevronIcon isOpen={isAdminOpen} />
                                    </button>
                                    {isAdminOpen ? (
                                        <div id="ges-sheet-admin-list" role="group" aria-label="Otras secciones del tablero">
                                            {ADMIN_SECTIONS.filter((one) => one.id !== "resumen").map((one) => (
                                                <button
                                                    key={one.id}
                                                    type="button"
                                                    className="fsheet__opt"
                                                    onClick={() => close(() => navigate(getAdminSectionHref(one.id)))}
                                                >
                                                    <span className="fsheet__ico"><AdminSectionIcon icon={one.icon} /></span>
                                                    <span className="fsheet__text">
                                                        <b>{one.label}</b>
                                                        <small>{one.subtitle}</small>
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                    ) : null}
                                </div>
                            ) : null}
                        </>
                    )}
                </FullSheet>
            ) : null}

            <div className="ges-panel">
                <header className="ges-top">
                    <div>
                        <h1>{current.label}</h1>
                        <p className="ges-top__sub">{current.sub}</p>
                    </div>
                    <div className="ges-top__right">
                        {/* En el teléfono la cabecera es una sola fila: lo que está bien no ocupa lugar (is-wide) */}
                        {current.id === "pedidos" && isCaja ? (
                            <span className={`ges-chip${kitchen.offlineSince !== null ? " is-off" : " is-wide"}`} role="status">
                                <i aria-hidden="true" />
                                {kitchen.offlineSince !== null ? "Sin conexión" : "En línea"}
                            </span>
                        ) : null}
                        {isSoundMissing || areAlertsMissing ? (
                            <button
                                type="button"
                                className="ges-chip is-off"
                                aria-label={alerts.isSaving ? "Activando avisos" : soundAlertsLabel}
                                disabled={alerts.isSaving}
                                onClick={activateSoundAndAlerts}
                            >
                                <i aria-hidden="true" />
                                <ChipText full={alerts.isSaving ? "Activando…" : soundAlertsLabel} short="Avisos" />
                            </button>
                        ) : isCaja || canReceiveAlerts ? (
                            <span className="ges-chip" role="status">
                                <i aria-hidden="true" />
                                <ChipText full={activeSoundAlertsLabel} short="Avisos" />
                            </span>
                        ) : null}
                        {tracking.status !== "off" ? (
                            <span
                                className={`ges-chip${tracking.status === "sharing" ? "" : " is-off"}`}
                                role="status"
                            >
                                <i aria-hidden="true" />
                                <ChipText
                                    full={tracking.status === "sharing" ? "Compartiendo ubicación" : "Ubicación sin compartir"}
                                    short={tracking.status === "sharing" ? "Ubicación" : "Sin ubicación"}
                                />
                            </span>
                        ) : null}
                        {/* Dentro de Caja la barra del turno ya lo dice */}
                        {roles.includes("caja") && current.id !== "caja" ? (
                            <span className={`ges-chip is-wide${shift ? "" : " is-off"}`} role="status">
                                <i aria-hidden="true" />
                                {shift ? `Turno abierto · ${formatCash(shift.expected)}` : "Sin turno abierto"}
                            </span>
                        ) : null}
                        <button type="button" className="ges-btn ges-btn--sm" onClick={() => { if (confirmUnsavedChanges()) onLogout(); }}>Salir</button>
                    </div>
                </header>
                {alertHint ? <p className="ges-top__hint" role="status">{alertHint}</p> : null}

                {/* key: al cambiar de sección entra con un fundido corto en lugar del corte seco */}
                <SavedNotice />
                <main className="ges-body" key={current.id}>
                    {current.id === "caja" ? (
                        <GestionCaja
                            token={token}
                            onSessionExpired={onLogout}
                            onShiftChange={setShift}
                            onKitchenSend={kitchen.runOwnSend}
                            initialView={cajaStart?.view}
                            initialSheet={cajaStart?.sheet}
                        />
                    ) : current.id === "pedidos" ? (
                        <GestionPedidos
                            token={token}
                            meId={meId}
                            roles={roles}
                            kitchen={kitchen}
                            delivery={delivery}
                            tracking={tracking}
                            onSessionExpired={onLogout}
                        />
                    ) : current.id === "pasteleria" ? (
                        <GestionPasteleria token={token} onSessionExpired={onLogout} />
                    ) : current.id === "acceso" ? (
                        <AccessPanel
                            kind="ges"
                            scope="gestion"
                            token={token}
                            personName={name}
                            onSessionExpired={onLogout}
                            onTokenChange={onTokenChange}
                        />
                    ) : (
                        <GestionInventario token={token} onSessionExpired={onLogout} hasCaja={isCaja} />
                    )}
                </main>
            </div>

            {/* popLayout: si llega otro pedido con el aviso abierto, el viejo sale mientras el nuevo entra */}
            <AnimatePresence mode="popLayout">
                {kitchen.toast ? <KitchenToast key={kitchen.toast.id} order={kitchen.toast} /> : null}
            </AnimatePresence>
        </div>
    );
};

/** Mientras se pregunta al API quién tiene la sesión abierta (al recargar la página). */
const GestionSessionCheck = ({ error, onRetry }: { error: string; onRetry: () => void }) => (
    <div className="ges ges-gate">
        <div className="ges-gate__panel">
            <span className="ges-gate__mark script">Gestión</span>
            <p className="ges-gate__error" role="alert">{error || "Entrando…"}</p>
            {error ? (
                <button type="button" className="ges-btn" onClick={onRetry}>Reintentar</button>
            ) : null}
        </div>
    </div>
);

interface IGestionMe extends IGestionSession {
    mustChangePin: boolean;
    isFaceIdAvailable: boolean;
}

export const GestionView = () => {
    const [searchParams] = useSearchParams();
    const [token, setToken] = useState<string | null>(() => getGestionToken());
    const [session, setSession] = useState<IGestionMe | null>(null);
    const [sessionError, setSessionError] = useState("");
    const [retryKey, setRetryKey] = useState(0);
    const [isOfferingFaceId, setIsOfferingFaceId] = useState(false);
    /** Entró con PIN en esta visita: al terminar se le ofrece Face ID una vez. */
    const offerAfterPinRef = useRef(false);
    useGestionHead();

    // Nombre, roles y si le falta elegir PIN se piden siempre al API (efecto de abajo)
    const login = useCallback((result: IStaffLogin, viaPin = false) => {
        setGestionToken(result.token);
        setToken(result.token);
        setSession(null);
        if (viaPin) offerAfterPinRef.current = true;
    }, []);

    // También al vencer la sesión: revocar una ya vencida no hace daño
    const logout = useCallback(() => {
        if (token) void logoutGestion(token);
        setGestionToken(null);
        setToken(null);
        setSession(null);
        setIsOfferingFaceId(false);
    }, [token]);

    // Con un token guardado, nombre y roles se piden al API: no se guardan en el navegador
    useEffect(() => {
        if (!token || session) return;

        const controller = new AbortController();
        fetchStaffMe("gestion", token, controller.signal)
            .then(({ collaborator, mustChangePin, isFaceIdAvailable }) => {
                if (!collaborator) return;
                setSession({
                    ...collaborator,
                    roles: getEffectiveRoles(collaborator.roles.filter((role) => COLLABORATOR_ROLES.includes(role))),
                    // Un API sin estos campos (antes de desplegarlo) no pide elegir PIN
                    mustChangePin: mustChangePin === true,
                    isFaceIdAvailable: isFaceIdAvailable === true,
                });
            })
            .catch((requestError) => {
                if (controller.signal.aborted) return;
                if (requestError instanceof HttpError && requestError.status === 401) {
                    setGestionToken(null);
                    setToken(null);
                    return;
                }
                setSessionError("No pudimos conectar. Revisa el Wi-Fi.");
            });
        return () => controller.abort();
    }, [token, session, retryKey]);

    // Ya con su PIN propio: si entró con PIN y el equipo tiene Face ID, se le ofrece una vez
    useEffect(() => {
        if (!session || session.mustChangePin || !offerAfterPinRef.current) return;
        offerAfterPinRef.current = false;
        void shouldOfferFaceId(session.isFaceIdAvailable).then(setIsOfferingFaceId);
    }, [session]);

    if (!token) return <GestionLogin onLogin={login} />;
    if (!session) {
        const retry = () => {
            setSessionError("");
            setRetryKey((key) => key + 1);
        };
        return <GestionSessionCheck error={sessionError} onRetry={retry} />;
    }
    if (session.mustChangePin) {
        return <GestionChoosePin token={token} name={session.name} onChanged={(result) => login(result, true)} />;
    }
    if (isOfferingFaceId) {
        return <FaceIdOffer kind="ges" scope="gestion" token={token} mark="Gestión" onDone={() => setIsOfferingFaceId(false)} />;
    }
    // Venía del tablero (por ejemplo, un aviso de insumos): vuelve allá si tiene el rol admin.
    // Solo rutas del tablero, para que el parámetro no lleve a otro sitio
    const backTo = searchParams.get("volver");
    if (backTo?.startsWith("/admin") && session.roles.includes("admin")) return <Navigate to={backTo} replace />;
    return (
        <GestionShell
            token={token}
            meId={session.id}
            name={session.name}
            roles={session.roles}
            onLogout={logout}
            onTokenChange={(result) => login(result)}
        />
    );
};
