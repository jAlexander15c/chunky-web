import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createPortal } from "react-dom";

import { HttpError, NetworkError, editQuote, getPanamaTodayText } from "@/helpers";
import type { IQuoteDetail } from "@/helpers";
import { getQuoteChanges, getQuoteEditErrors } from "@/helpers/quote-edit";
import type { IQuoteEditDraft } from "@/helpers/quote-edit";
import { confirmUnsavedChanges, useUnsavedChanges } from "@/hooks/useUnsavedChanges";

const FORM_ID = "qp-edit-form";
const getFieldId = (field: keyof IQuoteEditDraft) => `qp-edit-${field}`;

interface IQuoteEditFormProps {
    token: string;
    quote: IQuoteDetail;
    /** Vive en el panel: girar la tableta cambia de hoja a columna y no debe borrar lo escrito. */
    draft: IQuoteEditDraft;
    onDraftChange: (draft: IQuoteEditDraft) => void;
    actionsTarget?: HTMLElement | null;
    onSaved: (quote: IQuoteDetail) => void;
    onCancel: () => void;
    onSessionExpired: () => void;
}

/** Corrige los datos del cliente, la entrega o la nota. Los productos y el precio no cambian. */
export const QuoteEditForm = ({ token, quote, draft, onDraftChange, actionsTarget, onSaved, onCancel, onSessionExpired }: IQuoteEditFormProps) => {
    const [errors, setErrors] = useState<Partial<Record<keyof IQuoteEditDraft, string>>>({});
    const [error, setError] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const isBusy = useRef(false);
    const title = useRef<HTMLHeadingElement>(null);
    const form = useRef<HTMLFormElement>(null);
    const changes = getQuoteChanges(quote, draft);
    const hasChanges = Object.keys(changes).length > 0;
    useUnsavedChanges(form, hasChanges, isSaving);
    useEffect(() => title.current?.focus(), []);

    const update = (field: keyof IQuoteEditDraft, value: string) => {
        onDraftChange({ ...draft, [field]: value });
        setErrors((current) => ({ ...current, [field]: undefined }));
    };

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (isBusy.current || !hasChanges) return;
        const found = getQuoteEditErrors(changes);
        setErrors(found);
        const first = (Object.keys(found) as (keyof IQuoteEditDraft)[])[0];
        if (first) {
            document.getElementById(getFieldId(first))?.focus();
            return;
        }
        isBusy.current = true;
        setIsSaving(true);
        setError("");
        try {
            onSaved((await editQuote(token, quote.id, changes)).quote);
        } catch (requestError) {
            if (requestError instanceof HttpError && requestError.status === 401) return onSessionExpired();
            setError(requestError instanceof HttpError && !(requestError instanceof NetworkError)
                ? requestError.message
                : "Se cortó la conexión y no sabemos si se guardó. Toca «Guardar cambios» otra vez: no se repite nada.");
        } finally {
            isBusy.current = false;
            setIsSaving(false);
        }
    };

    const getFieldProps = (field: keyof IQuoteEditDraft) => ({
        id: getFieldId(field),
        value: draft[field],
        disabled: isSaving,
        "aria-invalid": Boolean(errors[field]),
        "aria-describedby": errors[field] ? `${getFieldId(field)}-error` : undefined,
    });
    const renderError = (field: keyof IQuoteEditDraft) =>
        errors[field] ? <p className="qp-field-error" id={`${getFieldId(field)}-error`} role="alert">{errors[field]}</p> : null;

    // En el teléfono los botones van en el pie de la hoja, fuera del form: por eso `form` y la pregunta a mano
    const cancel = () => {
        if (form.current && confirmUnsavedChanges(form.current)) onCancel();
    };
    const actions = (
        <div className="qp-edit__actions">
            {error ? <p className="qp-error" role="alert">{error}</p> : null}
            <button type="button" className="qp-btn" disabled={isSaving} onClick={cancel}>Cancelar</button>
            <button type="submit" form={FORM_ID} className="qp-btn qp-btn--solid" disabled={isSaving || !hasChanges}>
                {isSaving ? "Guardando…" : "Guardar cambios"}
            </button>
        </div>
    );

    return (
        <div className="qp-detail">
            <form ref={form} id={FORM_ID} className="qp-edit" noValidate onSubmit={(event) => void save(event)}>
                <h3 className="qp-compose__title" ref={title} tabIndex={-1}>Editar {quote.code}</h3>
                <div className="mq-field">
                    <label htmlFor={getFieldId("customerName")}>Nombre</label>
                    <input {...getFieldProps("customerName")} autoComplete="off" maxLength={60} onChange={(event) => update("customerName", event.target.value)} />
                    {renderError("customerName")}
                </div>
                <div className="mq-field">
                    <label htmlFor={getFieldId("customerPhone")}>WhatsApp <small>opcional</small></label>
                    <input {...getFieldProps("customerPhone")} inputMode="tel" autoComplete="off" placeholder="6000-0000" onChange={(event) => update("customerPhone", event.target.value)} />
                    {renderError("customerPhone")}
                </div>
                <div className="mq-field">
                    <label htmlFor={getFieldId("customerEmail")}>Correo <small>opcional</small></label>
                    <input {...getFieldProps("customerEmail")} type="email" autoComplete="off" maxLength={254} onChange={(event) => update("customerEmail", event.target.value)} />
                    {renderError("customerEmail")}
                </div>
                <div className="mq-field">
                    <label htmlFor={getFieldId("desiredDate")}>Entrega</label>
                    <input {...getFieldProps("desiredDate")} type="date" min={getPanamaTodayText()} onChange={(event) => update("desiredDate", event.target.value)} />
                    {renderError("desiredDate")}
                </div>
                <div className="mq-field">
                    <label htmlFor={getFieldId("note")}>Nota <small>opcional</small></label>
                    <textarea {...getFieldProps("note")} rows={3} maxLength={500} onChange={(event) => update("note", event.target.value)} />
                </div>
                <p className="qp-note">
                    Los productos y el precio no cambian. Para eso, cancela esta y registra otra. Al guardar no se envía correo al cliente.
                </p>
            </form>
            {actionsTarget ? createPortal(actions, actionsTarget) : actions}
        </div>
    );
};
