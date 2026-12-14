import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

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
import { OpsEmpty } from "@/components";
import { useModalLock } from "@/hooks/useModalLock";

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
    onSave: (name: string, roles: CollaboratorRole[]) => Promise<void>;
    onClose: () => void;
}

const CollaboratorDialog = ({ editing, onSave, onClose }: ICollaboratorDialogProps) => {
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
                                onChange={() => toggleRole(role)}
                            />
                            <span>
                                <b>{ROLE_LABEL[role]}</b>
                                <em>{ROLE_HINT[role]}</em>
                            </span>
                        </label>
                    ))}
                </fieldset>

                {roles.length === 0 ? (
                    <p className="adm-note">Sin nada marcado podrá entrar, pero no verá ninguna sección.</p>
                ) : null}
                {error ? <p className="adm-gate__error">{error}</p> : null}

                <div className="adm-modal__actions">
                    <button type="button" className="adm-btn" onClick={onClose} disabled={isSending}>Cancelar</button>
                    <button type="submit" className="adm-btn adm-btn--solid" disabled={isSending}>
                        {isSending ? "Guardando…" : editing ? "Guardar" : "Crear y ver el PIN"}
                    </button>
                </div>
            </form>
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
    const [busyId, setBusyId] = useState<number | null>(null);

    const load = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const { collaborators: list } = await fetchCollaborators(token, signal);
                setCollaborators(list);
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

    const resetPin = async (collaborator: ICollaborator) => {
        setBusyId(collaborator.id);
        try {
            const { pin } = await resetCollaboratorPin(token, collaborator.id);
            setFreshPin({ name: collaborator.name, pin });
            await load();
        } catch (requestError) {
            setError(requestError instanceof HttpError ? requestError.message : "No pudimos regenerar el PIN.");
        } finally {
            setBusyId(null);
        }
    };

    const changeActive = async (collaborator: ICollaborator) => {
        setBusyId(collaborator.id);
        try {
            await setCollaboratorActive(token, collaborator.id, !collaborator.isActive);
            await load();
        } catch (requestError) {
            setError(requestError instanceof HttpError ? requestError.message : "No pudimos cambiar el estado.");
        } finally {
            setBusyId(null);
        }
    };

    return (
        <section className="adm-band">

            <div className="adm-card">
                <div className="adm-card-head">
                    <div className="grow">
                        <h3 className="script">Quién trabaja en el local</h3>
                        <p className="adm-note">Cada movimiento y cada cobro queda con el nombre de quien lo hizo.</p>
                    </div>
                    <button type="button" className="adm-btn adm-btn--solid" onClick={() => setIsCreating(true)}>
                        Nuevo colaborador
                    </button>
                </div>

                {freshPin ? (
                    <div className="adm-reveal" role="status">
                        <p>
                            <b>{freshPin.name}</b> ya puede entrar. Entrégale este PIN: no se vuelve a mostrar, y al entrar
                            elige el suyo. Si tenía Face ID, tiene que volver a activarlo.
                        </p>
                        <span className="adm-reveal__pin">{freshPin.pin}</span>
                        <button type="button" className="adm-btn adm-btn--sm" onClick={() => setFreshPin(null)}>
                            Ya lo anoté
                        </button>
                    </div>
                ) : null}

                {error ? <p className="adm-error">{error}</p> : null}

                {collaborators.length === 0 ? (
                    <OpsEmpty title="Nadie todavía. Al crear al primero, el sistema genera su PIN y con él entra a /gestion a cargar inventario, atender mesas o las dos cosas." />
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
                                {collaborators.map((collaborator) => (
                                    <tr key={collaborator.id} className={collaborator.isActive ? undefined : "is-off"}>
                                        <td className="adm-name" data-label="Nombre">{collaborator.name}</td>
                                        <td data-label="Puede">
                                            <span className="ops-stack__value">
                                                {collaborator.roles.length === 0 ? (
                                                    <span className="adm-pill is-crit">Sin permisos</span>
                                                ) : (
                                                    collaborator.roles.map((role) => (
                                                        <span className="adm-pill is-idle" key={role}>{ROLE_LABEL[role]}</span>
                                                    ))
                                                )}
                                            </span>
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
                                            <button
                                                type="button"
                                                className="adm-btn adm-btn--sm"
                                                onClick={() => void resetPin(collaborator)}
                                                disabled={busyId === collaborator.id}
                                            >
                                                Regenerar PIN
                                            </button>
                                            <button
                                                type="button"
                                                className="adm-btn adm-btn--sm"
                                                onClick={() => void changeActive(collaborator)}
                                                disabled={busyId === collaborator.id}
                                            >
                                                {collaborator.isActive ? "Desactivar" : "Reactivar"}
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {isCreating || editing ? (
                <CollaboratorDialog
                    editing={editing}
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
        </section>
    );
};
