import { FormError } from "./form-error";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import type { IMenuCategory, IMenuItem, IModifier, IPhotoFrame } from "@/helpers";
import { useModalLock } from "@/hooks/useModalLock";
import { useHasChanges, useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { getErrorMessage, getOptionsSummary, usePhotoDraft, parsePrice } from "./menu-helpers";
import { PhotoField, DeleteConfirm, DialogActions } from "./menu-shared";

/* ============ Producto ============ */

export interface IItemDraft {
    name: string;
    categoryId: string;
    /** Falta cuando el producto tiene varias variantes: no se cambia desde aquí. */
    price?: number;
    description: string;
    isAvailable: boolean;
    modifierIds: string[];
    photo: File | null;
    /** Cómo se recorta la foto nueva. */
    photoFrame: IPhotoFrame;
    /** "Ya no se prepara": solo al editar; el que guarda llama a discontinue/restore si cambió. */
    isDiscontinued: boolean;
}

interface IItemDialogProps {
    /** Null es un producto nuevo. */
    editing: IMenuItem | null;
    categories: IMenuCategory[];
    modifiers: IModifier[];
    initialCategoryId: string;
    onSave: (draft: IItemDraft) => Promise<void>;
    onDelete: () => Promise<void>;
    onClose: () => void;
}

export const ItemDialog = ({ editing, categories, modifiers, initialCategoryId, onSave, onDelete, onClose }: IItemDialogProps) => {
    const hasVariants = (editing?.variantCount ?? 1) > 1;

    const [name, setName] = useState(editing?.name ?? "");
    const [categoryId, setCategoryId] = useState(editing?.categoryId ?? initialCategoryId);
    const [price, setPrice] = useState(editing?.price != null ? editing.price.toFixed(2) : "");
    const [description, setDescription] = useState(editing?.description ?? "");
    const [isAvailable, setIsAvailable] = useState(editing?.isAvailable ?? true);
    const [isDiscontinued, setIsDiscontinued] = useState(Boolean(editing?.discontinuedAt));
    // En el orden en que se marcan: asi los ve el cliente
    const [modifierIds, setModifierIds] = useState<string[]>(editing?.modifierIds ?? []);
    const [invalidField, setInvalidField] = useState("");
    const rejectField = (field: string, message: string) => { setInvalidField(field); setError(message); document.getElementById(field)?.focus(); };
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);
    const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
    const { photo, previewUrl, newPhotoUrl, pickPhoto, frame, setFrame } = usePhotoDraft(editing?.imageUrl ?? "", setError);

    const toggleModifier = (modifierId: string) =>
        setModifierIds((current) =>
            current.includes(modifierId) ? current.filter((id) => id !== modifierId) : [...current, modifierId]
        );

    const submit = async (event: FormEvent) => {
        event.preventDefault();

        const amount = parsePrice(price);
        if (!name.trim()) return rejectField("menu-item-name", "Escribe el nombre del producto.");
        if (!categoryId) return rejectField("menu-item-category", "Elige la categoría.");
        if (!hasVariants && (!Number.isFinite(amount) || amount <= 0)) {
            return rejectField("menu-item-price", "Escribe un precio mayor que cero, por ejemplo 3,50.");
        }

        setIsSending(true);
        setInvalidField("");
        setError("");

        try {
            await onSave({
                name: name.trim(),
                categoryId,
                price: hasVariants ? undefined : amount,
                description: description.trim(),
                isAvailable,
                // Los que ya no existen en el menú no se reenvian
                modifierIds: modifierIds.filter((id) => modifiers.some((modifier) => modifier.id === id)),
                photo,
                photoFrame: frame,
                isDiscontinued,
            });
        } catch (requestError) {
            setError(getErrorMessage(requestError, "No se pudo guardar el producto."));
            setIsSending(false);
        }
    };

    const confirmDelete = async () => {
        setIsSending(true);
        setError("");

        try {
            await onDelete();
        } catch (requestError) {
            setError(getErrorMessage(requestError, "No se pudo eliminar el producto."));
            setIsConfirmingDelete(false);
            setIsSending(false);
        }
    };

    const savingLabel = photo ? "Guardando y subiendo foto…" : "Guardando…";

    const hasChanges = useHasChanges({ name, categoryId, price, description, isAvailable, isDiscontinued, modifierIds });
    const dialog = useRef<HTMLDivElement>(null);
    useUnsavedChanges(dialog, hasChanges, isSending);
    useModalLock(dialog, isSending ? undefined : onClose);

    return (
        <div className="adm-modal adm-menu-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={editing ? "Editar producto" : "Nuevo producto"}>
            <form className="adm-modal__panel adm-modal__panel--wide" onSubmit={submit}>
                <h3 className="script">{editing ? editing.name : "Nuevo producto"}</h3>
                <p className="adm-modal__hint">
                    {editing
                        ? "Cambia lo que necesites. Una foto nueva reemplaza a la anterior."
                        : "Se crea con este precio para la web y la Caja."}
                </p>

                <div className="adm-form">
                    <PhotoField
                        inputId="menu-item-photo"
                        previewUrl={previewUrl}
                        onPick={pickPhoto}
                        framing={newPhotoUrl ? { src: newPhotoUrl, frame, onChange: setFrame, showCardBand: true } : undefined}
                    />

                    <label className="adm-form__row adm-form__row--full">
                        <span>Nombre</span>
                        <input
                            id="menu-item-name"
                            className="adm-form__input adm-menu-input"
                            type="text"
                            autoFocus={!editing}
                            maxLength={64}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            placeholder="Galleta Nutella"
                        />
                    </label>

                    <label className={`adm-form__row${hasVariants ? " adm-form__row--full" : ""}`}>
                        <span>Categoría</span>
                        <select
                            id="menu-item-category"
                            className="adm-form__input adm-menu-input"
                            value={categoryId}
                            onChange={(event) => setCategoryId(event.target.value)}
                        >
                            <option value="" disabled>Elige una</option>
                            {categories.map((category) => (
                                <option key={category.id} value={category.id}>{category.name}</option>
                            ))}
                        </select>
                    </label>

                    {hasVariants ? (
                        <p className="adm-form__note adm-form__row--full">
                            Tiene {editing?.variantCount} variantes (tamaños o sabores), cada una con su precio. Los precios de las variantes no se cambian desde aquí.
                        </p>
                    ) : (
                        <label className="adm-form__row">
                            <span>Precio</span>
                            <span className="adm-money">
                                <b aria-hidden>$</b>
                                <input
                                    id="menu-item-price"
                                    className="adm-form__input adm-menu-input"
                                    type="text"
                                    inputMode="decimal"
                                    autoComplete="off"
                                    value={price}
                                    onChange={(event) => setPrice(event.target.value)}
                                    placeholder="3,50"
                                />
                            </span>
                        </label>
                    )}

                    <label className="adm-form__row adm-form__row--full">
                        <span>Descripción <em>(opcional)</em></span>
                        <textarea
                            id="menu-item-description"
                            className="adm-form__input adm-form__textarea"
                            maxLength={2000}
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            placeholder="Rellena de Nutella, crujiente por fuera."
                        />
                    </label>
                </div>

                {modifiers.length > 0 ? (
                    <fieldset className="adm-modpick">
                        <legend>Modificadores <em>(opcional)</em></legend>
                        {modifiers.map((modifier) => {
                            const isOn = modifierIds.includes(modifier.id);
                            return (
                                <label key={modifier.id} className={`adm-modpick__row${isOn ? " is-on" : ""}`}>
                                    <input
                                        id={`menu-item-modifier-${modifier.id}`}
                                        type="checkbox"
                                        checked={isOn}
                                        onChange={() => toggleModifier(modifier.id)}
                                    />
                                    <span>
                                        <b>{modifier.name}</b>
                                        <em>{getOptionsSummary(modifier)}</em>
                                    </span>
                                    {isOn && modifierIds.length > 1 ? (
                                        <span className="adm-modpick__order" aria-label="Orden">{modifierIds.indexOf(modifier.id) + 1}</span>
                                    ) : null}
                                </label>
                            );
                        })}
                        <p className="adm-note">El cliente los ve en el orden en que los marcas.</p>
                    </fieldset>
                ) : null}

                <label className="adm-switch adm-menu-switch">
                    <input
                        id="menu-item-available"
                        type="checkbox"
                        checked={isAvailable}
                        onChange={(event) => setIsAvailable(event.target.checked)}
                    />
                    <span className="adm-switch__track" aria-hidden />
                    <span>
                        <b>A la venta</b>
                        <em>
                            {isDiscontinued
                                ? isAvailable ? "Oculto porque ya no se prepara. Vuelve a la venta si lo preparas otra vez" : "Oculto en la web"
                                : isAvailable ? "Se ve en la web" : "Oculto en la web"}
                        </em>
                    </span>
                </label>

                {editing ? (
                    <label className="adm-disc-check">
                        <input
                            id="menu-item-discontinued"
                            type="checkbox"
                            checked={isDiscontinued}
                            disabled={isSending}
                            onChange={(event) => setIsDiscontinued(event.target.checked)}
                        />
                        <span>
                            <b>Ya no se prepara</b>
                            <small>Se oculta en la web, la Caja y Cocina. Se puede volver a preparar cuando quieras.</small>
                        </span>
                    </label>
                ) : null}


                {isConfirmingDelete && editing ? (
                    <DeleteConfirm
                        name={editing.name}
                        detail="Se borra del menú: deja de salir en la web y en la Caja. No se puede deshacer. Las ventas pasadas no se tocan."
                        isDeleting={isSending}
                        onConfirm={() => void confirmDelete()}
                        onCancel={() => setIsConfirmingDelete(false)}
                    />
                ) : (
                    <DialogActions
                        error={<FormError fieldId={invalidField}>{error}</FormError>}
                        isEditing={Boolean(editing)}
                        isSending={isSending}
                        saveLabel={editing ? "Guardar cambios" : "Crear producto"}
                        sendingLabel={editing ? savingLabel : photo ? "Creando y subiendo foto…" : "Creando…"}
                        onAskDelete={() => setIsConfirmingDelete(true)}
                        onClose={onClose}
                    />
                )}
            </form>
        </div>
    );
};
