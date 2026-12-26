export const SAVED_NOTICE_EVENT = "chunky:saved";

export const showSavedNotice = (message: string) => window.dispatchEvent(new CustomEvent(SAVED_NOTICE_EVENT, { detail: message }));
