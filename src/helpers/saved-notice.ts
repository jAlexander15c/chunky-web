export const SAVED_NOTICE_EVENT = "chunky:saved";

export const showSavedNotice = (message: string) => window.dispatchEvent(new CustomEvent(SAVED_NOTICE_EVENT, { detail: message }));

export interface ISavedNoticeAction {
    label: string;
    onClick: () => void;
}

// La sección abierta puede ofrecer un paso después de guardar (Inventario: "Ver o anular")
let action: ISavedNoticeAction | null = null;
const listeners = new Set<() => void>();

export const getSavedNoticeAction = () => action;

export const subscribeSavedNoticeAction = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

/** Devuelve cómo quitarla, para usarla como limpieza de un efecto. */
export const setSavedNoticeAction = (next: ISavedNoticeAction) => {
    action = next;
    listeners.forEach((listener) => listener());
    return () => {
        if (action !== next) return;
        action = null;
        listeners.forEach((listener) => listener());
    };
};
