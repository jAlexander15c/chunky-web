export const MODAL_HISTORY_KEY = "chunkyModal";

interface IHistoryPort {
    getState: () => Record<string, unknown>;
    push: (state: Record<string, unknown>) => void;
    back: (steps: number) => void;
}

/** Una entrada por ventana, compartida por FullSheet y los diálogos. */
export const createModalHistory = (port: IHistoryPort) => {
    const stack: { id: string; close: () => boolean; owner?: unknown }[] = [];
    let sequence = 0;
    let isReturning = false;
    const afterClose: (() => void)[] = [];
    const getIds = () => (port.getState()[MODAL_HISTORY_KEY] as string[] | undefined) ?? [];
    const reconcile = () => {
        if (isReturning) return;
        const current = getIds();
        const desired = stack.map((entry) => entry.id);
        const shared = current.findIndex((id, index) => id !== desired[index]);
        const keep = shared < 0 ? Math.min(current.length, desired.length) : shared;
        if (current.length > keep) {
            isReturning = true;
            port.back(current.length - keep);
            return;
        }
        for (let index = keep; index < desired.length; index++)
            port.push({ ...port.getState(), [MODAL_HISTORY_KEY]: desired.slice(0, index + 1) });
        afterClose.splice(0).forEach((after) => after());
    };
    const onPop = () => {
        if (isReturning) {
            isReturning = false;
            reconcile();
            return;
        }
        const ids = getIds();
        const top = stack.at(-1);
        if (!top || ids.includes(top.id)) return;
        if (!top.close()) {
            port.push({ ...port.getState(), [MODAL_HISTORY_KEY]: stack.map((entry) => entry.id) });
            return;
        }
        const index = stack.indexOf(top);
        if (index >= 0) stack.splice(index, 1);
        queueMicrotask(reconcile);
    };
    const register = (close: () => boolean, owner?: unknown) => {
        const entry = { id: `modal-${++sequence}`, close, owner };
        stack.push(entry);
        // React StrictMode desmonta y monta los efectos: se concilia una sola vez al terminar.
        queueMicrotask(reconcile);
        return () => {
            const index = stack.indexOf(entry);
            if (index >= 0) stack.splice(index, 1);
            queueMicrotask(reconcile);
        };
    };
    const release = (owner: unknown) => {
        const index = stack.findIndex((entry) => entry.owner === owner);
        if (index >= 0) stack.splice(index, 1);
        queueMicrotask(reconcile);
    };
    return { register, release, onPop, reconcile, afterClose: (after: () => void) => { afterClose.push(after); } };
};

let browserHistory: ReturnType<typeof createModalHistory> | undefined;

export const getModalHistory = () => {
    if (!browserHistory) {
        browserHistory = createModalHistory({
            getState: () => window.history.state ?? {},
            push: (state) => window.history.pushState(state, ""),
            back: (steps) => window.history.go(-steps),
        });
        window.addEventListener("popstate", browserHistory.onPop);
        // Una recarga no restaura ventanas ni borradores. Consume sus entradas antes de abrir otra.
        browserHistory.reconcile();
    }
    return browserHistory;
};

// También al recargar sin ninguna ventana montada: no queda una entrada invisible por cerrar.
if (typeof window !== "undefined") getModalHistory();
