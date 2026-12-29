import { FormError } from "./admin/form-error";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router";

import {
    COLLABORATOR_ROLES,
    HttpError,
    ROLE_LABEL,
    createCollaborator,
    fetchCollaborators,
    resetCollaboratorPin,
    setCollaboratorActive,
    updateCollaborator,
} from "@/helpers";
import type { CollaboratorRole, ICollaborator } from "@/helpers";
import { FullSheet, OpsEmpty, OpsFacts, OpsRow } from "@/components";
import { normalizeSearchText } from "@/helpers/search-picker";
import { FilterChips, SearchInput } from "./admin/inventory-filters";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useModalLock } from "@/hooks/useModalLock";
import { useHasChanges, useUnsavedChanges } from "@/hooks/useUnsavedChanges";

/** El PIN recién creado, que solo se ve una vez. */
interface IFreshPin {
    name: string;
    pin: string;
}

const formatLastLogin = (value: string | null) => {
    if (!value) return "nunca";

    const date = new Date(value);
    const days = Math.floor((Date.now() - date.getTime()) / (24 * 60 * 60 * 1000));
    const clock = date.toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", hour12: true });

    if (days <= 0) return `hoy ${clock}`;
    if (days === 1) return `ayer ${clock}`;
    return `hace ${days} d`;
};

type AccessFilter = "activos" | "desactivados";

const ROLE_HINT: Record<CollaboratorRole, string> = {
    inventario: "Compras, conteos y mermas",
    caja: "Mesas, cobrar y cerrar la caja",
    pastelera: "Repostería: cotizaciones con sus fotos, registro a mano, ingresos, ingredientes y recetas",
    repartidor: "Delivery: toma los pedidos listos, comparte su ubicación y cobra al entregar",
    admin: "Tablero completo (ventas, menú, colaboradores) y avisos de insumos en su teléfono",
};

interface ICollaboratorDialogProps {
    /** Null es un colaborador nuevo; con uno cargado se edita. */
    editing: ICollaborator | null;
    /** Nadie se quita el rol admin a sí mismo: se quedaría sin el tablero. */
    isSelf: boolean;
    onSave: (name: string, roles: CollaboratorRole[]) => Promise<void>;
    onClose: () => void;
}

const CollaboratorDialog = ({ editing, isSelf, onSave, onClose }: ICollaboratorDialogProps) => {
    const [name, setName] = useState(editing?.name ?? "");
    const [roles, setRoles] = useState<CollaboratorRole[]>(editing?.roles ?? ["inventario"]);
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);

    const toggleRole = (role: CollaboratorRole) =>
        setRoles((current) =>
            current.includes(role) ? current.filter((one) => one !== role) : [...current, role]
        );

    const submit = async (event: FormEvent) => {
        event.preventDefault();

        if (name.trim().length < 2) {
            setError("El nombre necesita al menos dos letras.");
            return;
        }

        setIsSending(true);
        setError("");

        try {
            await onSave(name.trim(), roles);
            onClose();
        } catch (requestError) {
            setError(requestError instanceof HttpError ? requestError.message : "No se pudo guardar.");
            setIsSending(false);
        }
    };

    const dialog = useRef<HTMLDivElement>(null);
    useUnsavedChanges(dialog, useHasChanges({ name, roles }), isSending);
    useModalLock(dialog, isSending ? undefined : onClose);

    return (
        <div className="adm-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={editing ? "Editar colaborador" : "Nuevo colaborador"}>
            <form className="adm-modal__panel" onSubmit={submit}>
                <h3 className="script">{editing ? editing.name : "Nuevo colaborador"}</h3>
                <p className="adm-modal__hint">
                    {editing
                        ? "Cambia su nombre o lo que puede hacer. El PIN no se toca aquí."
                        : "El sistema genera un PIN que se muestra una sola vez. Entrégaselo: al entrar, la persona elige el suyo."}
                </p>

                <div className="adm-form">
                    <label className="adm-form__row adm-form__row--full">
                        <span>Nombre</span>
                        <input
                            id="collaborator-name"
                            className="adm-form__input"
                            type="text"
                            autoFocus
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            placeholder="Marta R."
                        />
                    </label>
                </div>

                <fieldset className="adm-roles">
                    <legend>Qué puede hacer</legend>
                    {COLLABORATOR_ROLES.map((role) => (
                        <label key={role} className="adm-roles__row">
                            <input
                                id={`collaborator-role-${role}`}
                                type="checkbox"
                                checked={roles.includes(role)}
                                disabled={isSelf && role === "admin" && roles.includes("admin")}
                                onChange={() => toggleRole(role)}
                            />
                            <span>
                                <b>{ROLE_LABEL[role]}</b>
                                <em>{isSelf && role === "admin" ? "Es tu propio rol: solo otro admin te lo puede quitar." : ROLE_HINT[role]}</em>
                            </span>
                        </label>
                    ))}
                </fieldset>

                {roles.length === 0 ? (
                    <p className="adm-note">Sin nada marcado podrá entrar, pero no verá ninguna sección.</p>
                ) : null}
                {error ? <FormError fieldId={name.trim().length < 2 ? "collaborator-name" : undefined} className="adm-gate__error">{error}</FormError> : null}

                <div className="adm-modal__actions">
                    <button type="button" className="adm-btn" data-discard-close="true" onClick={onClose} disabled={isSending}>Cancelar</button>
                    <button type="submit" className="adm-btn adm-btn--solid" disabled={isSending}>
                        {isSending ? "Guardando…" : editing ? "Guardar" : "Crear y ver el PIN"}
                    </button>
                </div>
            </form>
        </div>
    );
};

/** Lo que se confirma antes de hacer: las dos cosas le cortan el acceso a alguien. */
interface IAccessChange {
    kind: "pin" | "off";
    collaborator: ICollaborator;
}

interface IAccessConfirmDialogProps extends IAccessChange {
    onConfirm: () => Promise<void>;
    onClose: () => void;
}

const AccessConfirmDialog = ({ kind, collaborator, onConfirm, onClose }: IAccessConfirmDialogProps) => {
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);
    const isPin = kind === "pin";
    const title = isPin ? `¿Regenerar el PIN de ${collaborator.name}?` : `¿Desactivar a ${collaborator.name}?`;

    const confirm = async () => {
        setIsSending(true);
        setError("");
        try {
            await onConfirm();
        } catch (requestError) {
            setError(
                requestError instanceof HttpError
                    ? requestError.message
                    : isPin
                      ? "Se cortó la conexión. Si su PIN ya no le sirve, regenéralo otra vez."
                      : "No pudimos desactivarlo. Revisa la conexión."
            );
            setIsSending(false);
        }
    };

    const dialog = useRef<HTMLDivElement>(null);
    useModalLock(dialog, isSending ? undefined : onClose);

    return (
        <div className="adm-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={title}>
            <div className="adm-modal__panel">
                <h3 className="script">{title}</h3>
                <p className="adm-modal__hint">
                    {isPin
                        ? "Su PIN de ahora deja de servir, se le cierra la sesión en todos sus equipos y tiene que volver a activar Face ID."
                        : "Se le cierra la sesión y no puede entrar hasta que lo reactives. Lo que ya registró se queda con su nombre."}
                </p>
                {error ? <FormError className="adm-gate__error">{error}</FormError> : null}
                <div className="adm-modal__actions">
                    <button type="button" className="adm-btn" onClick={onClose} disabled={isSending}>Cancelar</button>
                    <button type="button" className="adm-btn adm-btn--solid" onClick={() => void confirm()} disabled={isSending}>
                        {isSending ? "Guardando…" : isPin ? "Regenerar PIN" : "Desactivar"}
                    </button>
                </div>
            </div>
        </div>
    );
};

/** El PIN se ve una sola vez: la ventana solo se cierra con su botón, ni con Escape ni tocando afuera. */
const FreshPinDialog = ({ name, pin, onClose }: IFreshPin & { onClose: () => void }) => {
    const dialog = useRef<HTMLDivElement>(null);
    useModalLock(dialog);

    return (
        <div className="adm-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={`PIN de ${name}`}>
            <div className="adm-modal__panel">
                <h3 className="script">PIN de {name}</h3>
                <p className="adm-modal__hint">
                    Entrégaselo ahora: no se vuelve a mostrar. Al entrar elige el suyo. Si tenía Face ID, tiene que
                    volver a activarlo.
                </p>
                <p className="adm-pin"><span className="adm-reveal__pin">{pin}</span></p>
                <div className="adm-modal__actions">
                    <button type="button" className="adm-btn adm-btn--solid" onClick={onClose}>Ya lo anoté</button>
                </div>
            </div>
        </div>
    );
};

/**
 * Quién puede entrar a /gestion. Cada persona tiene su PIN, y por eso cada compra,
 * conteo o merma queda con su nombre en el libro de movimientos.
 */
export const AdminCollaborators = ({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) => {
    const [collaborators, setCollaborators] = useState<ICollaborator[]>([]);
    const [freshPin, setFreshPin] = useState<IFreshPin | null>(null);
    const [error, setError] = useState("");
    const [isCreating, setIsCreating] = useState(false);
    const [editing, setEditing] = useState<ICollaborator | null>(null);
    // Quien está en el tablero; null con la llave de recuperación
    const [selfId, setSelfId] = useState<number | null>(null);
    const [confirming, setConfirming] = useState<IAccessChange | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);
    // En el teléfono y el iPad vertical la lista es corta y las acciones van dentro de cada persona
    const isCompact = useMediaQuery("(max-width: 1000px)");
    const [openId, setOpenId] = useState<number | null>(null);
    const [search, setSearch] = useState("");
    const [accessFilter, setAccessFilter] = useState<AccessFilter>("activos");
    const query = normalizeSearchText(search);
    const named = collaborators.filter((collaborator) => normalizeSearchText(collaborator.name).includes(query));
    const listed = named.filter((collaborator) => collaborator.isActive === (accessFilter === "activos"));
    // Lo buscado puede estar del otro lado del filtro: se ofrece en vez de decir que no existe
    const otherFilter: AccessFilter = accessFilter === "activos" ? "desactivados" : "activos";
    const otherCount = named.length - listed.length;
    const activeCount = collaborators.filter((collaborator) => collaborator.isActive).length;
    const opened = isCompact ? collaborators.find((collaborator) => collaborator.id === openId) : undefined;

    const load = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const { collaborators: list, selfId: self } = await fetchCollaborators(token, signal);
                setCollaborators(list);
                setSelfId(self ?? null);
                setError("");
            } catch (requestError) {
                if (signal?.aborted) return;
                if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
                setError(
                    requestError instanceof HttpError ? requestError.message : "No pudimos cargar los colaboradores."
                );
            }
        },
        [token, onSessionExpired]
    );

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [load]);

    /** Lo que falle aquí se muestra en la ventana de confirmar. */
    const applyChange = async ({ kind, collaborator }: IAccessChange) => {
        if (kind === "pin") {
            const { pin } = await resetCollaboratorPin(token, collaborator.id);
            setFreshPin({ name: collaborator.name, pin });
        } else {
            await setCollaboratorActive(token, collaborator.id, false);
        }
        setConfirming(null);
        await load();
    };

    const reactivate = async (collaborator: ICollaborator) => {
        setBusyId(collaborator.id);
        try {
            await setCollaboratorActive(token, collaborator.id, true);
            await load();
        } catch (requestError) {
            setError(requestError instanceof HttpError ? requestError.message : "No pudimos cambiar el estado.");
        } finally {
            setBusyId(null);
        }
    };

    const getName = (collaborator: ICollaborator) => `${collaborator.name}${collaborator.id === selfId ? " (tú)" : ""}`;

    const renderRoles = (collaborator: ICollaborator) =>
        collaborator.roles.length === 0 ? (
            <span className="adm-pill is-crit">Sin permisos</span>
        ) : (
            collaborator.roles.map((role) => <span className="adm-pill is-idle" key={role}>{ROLE_LABEL[role]}</span>)
        );

    return (
        <section className="adm-band">

            <div className="adm-card">
                <div className="adm-card-head">
                    <div className="grow">
                        <h3 className="script">Quién trabaja en el local</h3>
                        <p className="adm-note">Cada movimiento y cada cobro queda con el nombre de quien lo hizo.</p>
                    </div>
                    <button type="button" className="adm-btn adm-btn--solid" onClick={() => setIsCreating(true)}>
                        + Nuevo colaborador
                    </button>
                </div>

                {error ? <FormError className="adm-error">{error}</FormError> : null}

                {collaborators.length > 0 ? (
                    <div className="adm-toolbar">
                        <SearchInput id="adm-team-search" label="Buscar por nombre" value={search} onChange={setSearch} placeholder="Buscar por nombre…" />
                        <FilterChips<AccessFilter>
                            label="Ver"
                            value={accessFilter}
                            onChange={setAccessFilter}
                            options={[
                                { id: "activos", label: "Activos", count: activeCount },
                                { id: "desactivados", label: "Desactivados", count: collaborators.length - activeCount },
                            ]}
                        />
                    </div>
                ) : null}

                {collaborators.length === 0 ? (
                    <OpsEmpty title="Nadie todavía. Al crear al primero, el sistema genera su PIN y con él entra a /gestion a cargar inventario, atender mesas o las dos cosas." />
                ) : listed.length === 0 ? (
                    <p className="adm-empty">
                        {query ? "Nadie con ese nombre aquí. " : accessFilter === "activos" ? "Nadie activo. " : "Nadie desactivado. "}
                        {query && otherCount > 0 ? (
                            <button type="button" className="adm-link" onClick={() => setAccessFilter(otherFilter)}>
                                Hay {otherCount} en {otherFilter === "activos" ? "Activos" : "Desactivados"}
                            </button>
                        ) : null}
                    </p>
                ) : isCompact ? (
                    <ul className="ops-rows">
                        {listed.map((collaborator) => (
                            <li key={collaborator.id}>
                                <OpsRow
                                    title={getName(collaborator)}
                                    detail={!collaborator.isActive ? "Desactivado" : collaborator.lastLoginAt ? `Entró ${formatLastLogin(collaborator.lastLoginAt)}` : "Nunca ha entrado"}
                                    aside={renderRoles(collaborator)}
                                    onClick={() => setOpenId(collaborator.id)}
                                />
                            </li>
                        ))}
                    </ul>
                ) : (
                    <div className="adm-scroll">
                        <table className="adm-table ops-stack">
                            <thead>
                                <tr>
                                    <th>Nombre</th>
                                    <th>Puede</th>
                                    <th>Estado</th>
                                    <th>Último acceso</th>
                                    <th className="num">Registros hoy</th>
                                    <th aria-label="Acciones" />
                                </tr>
                            </thead>
                            <tbody>
                                {listed.map((collaborator) => (
                                    <tr key={collaborator.id} className={collaborator.isActive ? undefined : "is-off"}>
                                        <td className="adm-name" data-label="Nombre">{getName(collaborator)}</td>
                                        <td data-label="Puede">
                                            <span className="ops-stack__value">{renderRoles(collaborator)}</span>
                                        </td>
                                        <td data-label="Estado">
                                            <span className={`adm-pill is-${collaborator.isActive ? "ok" : "idle"}`}>
                                                {collaborator.isActive ? "Activo" : "Desactivado"}
                                            </span>
                                        </td>
                                        <td data-label="Último acceso">{formatLastLogin(collaborator.lastLoginAt)}</td>
                                        <td className="num" data-label="Registros hoy">{collaborator.movementsToday}</td>
                                        <td className="adm-actions ops-stack__actions">
                                            <button
                                                type="button"
                                                className="adm-btn adm-btn--sm"
                                                onClick={() => setEditing(collaborator)}
                                                disabled={busyId === collaborator.id}
                                            >
                                                Editar
                                            </button>
                                            {collaborator.id === selfId ? (
                                                <Link className="adm-btn adm-btn--sm" to="/gestion?s=acceso">Cambiar mi PIN</Link>
                                            ) : (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="adm-btn adm-btn--sm"
                                                        onClick={() => setConfirming({ kind: "pin", collaborator })}
                                                        disabled={busyId === collaborator.id}
                                                    >
                                                        Regenerar PIN
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="adm-btn adm-btn--sm"
                                                        onClick={() => collaborator.isActive
                                                            ? setConfirming({ kind: "off", collaborator })
                                                            : void reactivate(collaborator)}
                                                        disabled={busyId === collaborator.id}
                                                    >
                                                        {collaborator.isActive ? "Desactivar" : "Reactivar"}
                                                    </button>
                                                </>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {opened ? (
                <FullSheet
                    title={getName(opened)}
                    onClose={() => setOpenId(null)}
                    footer={(close) => (
                        <div className="adm-row-actions">
                            <button type="button" className="adm-btn adm-btn--solid" onClick={() => close(() => setEditing(opened))}>Editar</button>
                            {opened.id === selfId ? (
                                <Link className="adm-btn" to="/gestion?s=acceso">Cambiar mi PIN</Link>
                            ) : (
                                <>
                                    <button type="button" className="adm-btn" onClick={() => close(() => setConfirming({ kind: "pin", collaborator: opened }))}>
                                        Regenerar PIN
                                    </button>
                                    <button
                                        type="button"
                                        className="adm-btn"
                                        onClick={() => close(() => {
                                            if (opened.isActive) setConfirming({ kind: "off", collaborator: opened });
                                            else void reactivate(opened);
                                        })}
                                    >
                                        {opened.isActive ? "Desactivar" : "Reactivar"}
                                    </button>
                                </>
                            )}
                        </div>
                    )}
                >
                    {() => (
                        <OpsFacts
                            items={[
                                { label: "Puede", value: renderRoles(opened) },
                                { label: "Estado", value: opened.isActive ? "Activo" : "Desactivado" },
                                { label: "Último acceso", value: formatLastLogin(opened.lastLoginAt) },
                                { label: "Registros hoy", value: opened.movementsToday },
                            ]}
                        />
                    )}
                </FullSheet>
            ) : null}

            {isCreating || editing ? (
                <CollaboratorDialog
                    editing={editing}
                    isSelf={editing !== null && editing.id === selfId}
                    onClose={() => { setIsCreating(false); setEditing(null); }}
                    onSave={async (name, roles) => {
                        if (editing) {
                            await updateCollaborator(token, editing.id, name, roles);
                        } else {
                            const { pin } = await createCollaborator(token, name, roles);
                            setFreshPin({ name, pin });
                        }
                        await load();
                    }}
                />
            ) : null}

            {confirming ? (
                <AccessConfirmDialog
                    {...confirming}
                    onConfirm={() => applyChange(confirming)}
                    onClose={() => setConfirming(null)}
                />
            ) : null}

            {freshPin && !isCreating ? <FreshPinDialog {...freshPin} onClose={() => setFreshPin(null)} /> : null}
        </section>
    );
};
