import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import "./saved-notice.css";

import { SAVED_NOTICE_EVENT } from "@/helpers/saved-notice";

export const SavedNotice = () => {
    const [message, setMessage] = useState("");
    const [host, setHost] = useState<HTMLElement | null>(null);
    useEffect(() => {
        const onSaved = (event: Event) => setMessage((event as CustomEvent<string>).detail);
        window.addEventListener(SAVED_NOTICE_EVENT, onSaved);
        return () => window.removeEventListener(SAVED_NOTICE_EVENT, onSaved);
    }, []);
    useEffect(() => {
        if (!message) return;
        let container: HTMLElement | null = null;
        const update = () => {
            const dialogs = [...document.querySelectorAll<HTMLElement>('.ges-shell [role="dialog"]')];
            const dialog = dialogs.filter((element) => !element.inert && element.getClientRects().length).at(-1);
            const panel = dialog?.classList.contains("fsheet") ? dialog : dialog?.querySelector<HTMLElement>(".adm-modal__panel, .ges-modal__panel, .dlg__panel");
            if (container?.parentElement === panel) return;
            container?.remove();
            container = null;
            if (panel) {
                container = document.createElement("div");
                container.style.flexShrink = "0";
                panel.prepend(container);
            }
            setHost(container);
        };
        const observer = new MutationObserver(update);
        observer.observe(document.body, { childList: true, subtree: true });
        queueMicrotask(update);
        return () => { observer.disconnect(); container?.remove(); };
    }, [message]);
    const notice = message ? (
        <div className={`saved-notice${host ? " saved-notice--embedded" : ""}`} role="status">
            <button type="button" onClick={() => setMessage("")} aria-label={`${message}. Cerrar aviso`}>
                <span>{message}</span><span aria-hidden="true">×</span>
            </button>
        </div>
    ) : null;
    return host && message ? createPortal(notice, host) : notice;
};
