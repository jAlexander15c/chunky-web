import { useSyncExternalStore } from "react";
import { openInventoryStream } from "./getHttp";

const subscribers = new Set<() => void>();
let revision = 0;
let lastId = "";
let active: AbortController | undefined;
let retry: number | undefined;
let fallback: number | undefined;
let delay = 1000;

export const getInventoryRevision = () => revision;

const refresh = () => {
    revision++;
    subscribers.forEach((notify) => notify());
};

// El API solo emite identificadores opacos. Un evento puede llegar en varios fragmentos.
export const readInventoryStream = async (stream: ReadableStream<Uint8Array>, onVersion: (id: string) => void, onPulse: () => void) => {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            onPulse();
            const frames = (pending + decoder.decode(value, { stream: true })).split(/\r?\n\r?\n/);
            pending = frames.pop() ?? "";
            for (const frame of frames) {
                const id = /^data: ([\w-]+)$/.exec(frame)?.[1];
                if (id) onVersion(id);
            }
        }
    } finally {
        reader.releaseLock();
    }
};

const disconnect = () => {
    window.clearTimeout(retry);
    window.clearInterval(fallback);
    fallback = undefined;
    active?.abort();
    active = undefined;
};

const connect = async () => {
    if (active || !subscribers.size || !navigator.onLine || document.visibilityState === "hidden") return;
    const controller = new AbortController();
    active = controller;
    let timeout: number | undefined;
    const resetTimeout = () => {
        window.clearTimeout(timeout);
        timeout = window.setTimeout(() => controller.abort(), 45000);
    };
    resetTimeout();
    try {
        const response = await openInventoryStream(controller.signal);
        if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) return;
        await readInventoryStream(response.body, (id) => {
            if (active !== controller) return;
            delay = 1000;
            window.clearInterval(fallback);
            fallback = undefined;
            if (lastId !== id) {
                lastId = id;
                refresh();
            }
        }, resetTimeout);
    } catch {
        // Sin conexión o al ocultar la pestaña. Se conserva la última vista válida.
    } finally {
        window.clearTimeout(timeout);
        if (active === controller) {
            active = undefined;
            lastId = "";
            fallback ??= window.setInterval(refresh, 30000);
            retry = window.setTimeout(connect, delay);
            delay = Math.min(delay * 2, 30000);
        }
    }
};

const resume = () => {
    disconnect();
    lastId = "";
    void connect();
};

const subscribe = (notify: () => void) => {
    subscribers.add(notify);
    if (subscribers.size === 1) {
        document.addEventListener("visibilitychange", resume);
        window.addEventListener("online", resume);
        window.addEventListener("offline", resume);
        queueMicrotask(() => void connect());
    }
    return () => {
        subscribers.delete(notify);
        if (!subscribers.size) {
            document.removeEventListener("visibilitychange", resume);
            window.removeEventListener("online", resume);
            window.removeEventListener("offline", resume);
            disconnect();
        }
    };
};

const skip = () => () => undefined;
export const useInventoryRevision = (enabled = true) =>
    useSyncExternalStore(enabled ? subscribe : skip, enabled ? getInventoryRevision : () => 0, getInventoryRevision);
