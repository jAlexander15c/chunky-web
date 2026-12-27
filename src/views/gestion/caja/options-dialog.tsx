import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useRef, useState } from "react";

import { ModifierPicker } from "@/components";
import { hasItemAvailableForSale, hasSoldOutSelection, getItemModifiers, useModifiers } from "@/helpers";
import type { ICartModifier } from "@/helpers";
import type { IItem } from "@/interfaces";
import { useModalLock } from "@/hooks/useModalLock";
import { LINE_NOTE_MAX } from "./helpers";
import { DialogHead } from "@/components/dialog-head";

interface IOptionsDialogProps {
    item: IItem;
    /** La pasta exige una opcion de cada grupo (pasta, salsa y proteina); lo demas es opcional. */
    isEveryGroupRequired?: boolean;
    onAdd: (chosen: ICartModifier[], note: string | null) => void;
    onClose: () => void;
}

export const OptionsDialog = ({ item, isEveryGroupRequired = false, onAdd, onClose }: IOptionsDialogProps) => {
    const [chosen, setChosen] = useState<ICartModifier[]>([]);
    const modifiers = useModifiers({
        live: true,
        variantId: item.variants?.[0]?.variant_id,
        optionIds: chosen.map((entry) => entry.modifierOptionId),
    });
    const [note, setNote] = useState("");

    const unavailable = !hasItemAvailableForSale(item) || hasSoldOutSelection(chosen, modifiers);
    const itemModifiers = getItemModifiers(item, modifiers, chosen.map((entry) => entry.modifierOptionId));
    const missingGroups = isEveryGroupRequired
        ? itemModifiers.filter((modifier) => !chosen.some((entry) => entry.modifierId === modifier.id))
        : [];

    const dialog = useRef<HTMLDivElement>(null);
    useUnsavedChanges(dialog, chosen.length > 0 || Boolean(note), false);
    useModalLock(dialog, onClose);

    return (
        <div className="ges-modal" ref={dialog} role="dialog" aria-modal="true" aria-label={`Opciones de ${item.item_name}`}>
            <div className="ges-modal__panel">
                <DialogHead onClose={onClose}>{item.item_name}</DialogHead>
                <ModifierPicker modifiers={itemModifiers} chosen={chosen} onChange={setChosen} showSoldOutReason isEveryGroupRequired={isEveryGroupRequired} />
                <label className="ges-field">
                    <span>Nota para cocina</span>
                    <input
                        id="caja-opciones-nota"
                        type="text"
                        maxLength={LINE_NOTE_MAX}
                        autoComplete="off"
                        value={note}
                        placeholder="Opcional. Ej. sin azúcar glass"
                        onChange={(event) => setNote(event.target.value)}
                    />
                </label>
                {unavailable ? <p className="ges-note">Se agotó el producto o una opción elegida.</p> : null}
                {missingGroups.length > 0 ? (
                    <p className="ges-note">Falta elegir: {missingGroups.map((modifier) => modifier.name).join(", ")}</p>
                ) : null}
                <div className="ges-modal__acts">
                    <button type="button" className="ges-btn" data-discard-close="true" onClick={onClose}>Cancelar</button>
                    <button
                        type="button"
                        className="ges-btn ges-btn--solid"
                        disabled={unavailable || missingGroups.length > 0}
                        onClick={() => onAdd(chosen, note.trim() || null)}
                    >
                        Agregar
                    </button>
                </div>
            </div>
        </div>
    );
};
