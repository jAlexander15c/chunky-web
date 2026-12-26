import { useCallback, useEffect, useRef, useState } from "react";

import { HttpError, fetchKitchenOrders, isChangeForTeam, isChimeSoundOn, playChime, resumeChimeSound, setKitchenStep, undoKitchenStep, unlockChimeSound } from "@/helpers";
import type { IKitchenOrder, KitchenStep } from "@/helpers";

import { useWakeLock } from "./useWakeLock";

const POLL_MS = 5000;
// Sin respuesta del API por este tiempo se muestra la alerta de conexion
const OFFLINE_AFTER_MS = 15000;
// La campana se repite mientras haya pedidos sin aceptar
const CHIME_REPEAT_MS = 6000;
const TOAST_MS = 8000;

export interface IKitchenFeed {
    orders: IKitchenOrder[];
    newCount: number;
    // Hora de la ultima respuesta del API cuando se perdio la conexion; null si hay conexion
    offlineSince: number | null;
    isSoundOn: boolean;
    toast: IKitchenOrder | null;
    turnSoundOn: () => Promise<void>;
    updateOrder: (order: IKitchenOrder, step: KitchenStep) => Promise<void>;
    /** "Deshacer": el pedido vuelve al paso anterior. */
    undoStep: (order: IKitchenOrder, step: KitchenStep) => Promise<void>;
    /** Deja el pedido que devolvió una acción sin esperar la próxima consulta. */
    replaceOrder: (order: IKitchenOrder) => void;
    refresh: () => Promise<void>;
    /** Envuelve un envío a cocina hecho en este equipo: ese pedido suena, pero no saca el aviso en pantalla. */
    runOwnSend: <T>(send: () => Promise<T>) => Promise<T>;
}

/**
 * Pedidos de la web para la cocina de /gestion. Consulta cada 5 s mientras la persona tenga caja,
 * este en la seccion que este: asi la campana y el aviso llegan aunque este cobrando una mesa.
 */
export const useKitchenFeed = (token: string, isEnabled: boolean, onSessionExpired: () => void): IKitchenFeed => {
    const [orders, setOrders] = useState<IKitchenOrder[]>([]);
    const [offlineSince, setOfflineSince] = useState<number | null>(null);
    const [isSoundOn, setIsSoundOn] = useState(isChimeSoundOn);
    const [toast, setToast] = useState<IKitchenOrder | null>(null);
    const lastSyncRef = useRef<number | null>(null);
    const seenIdsRef = useRef<Set<string> | null>(null);
    const ownSendsRef = useRef(0);
    const ownIdsRef = useRef(new Set<string>());
    // Cambios de producto que le tocan al equipo y ya sonaron
    const teamChangeIdsRef = useRef(new Set<string>());
    const onSessionExpiredRef = useRef(onSessionExpired);
    useEffect(() => {
        onSessionExpiredRef.current = onSessionExpired;
    }, [onSessionExpired]);

    // En pausa no se puede aceptar: la campana no insiste mientras el cliente elige
    const newCount = orders.filter((order) => !order.acceptedAt && !order.isPaused).length;
    // Con la pantalla apagada el iPad congela la pagina y no suena nada: en cualquier seccion, no solo en Cocina
    useWakeLock(isEnabled);

    const load = useCallback(async (signal?: AbortSignal) => {
        try {
            const { orders: nextOrders } = await fetchKitchenOrders(token, signal);
            lastSyncRef.current = Date.now();
            setOfflineSince(null);
            // Sin cambios no se vuelve a pintar gestion entera cada 5 s
            setOrders((current) => (JSON.stringify(current) === JSON.stringify(nextOrders) ? current : nextOrders));

            // Los que ya estaban al entrar no cuentan como "recien llegados"
            const seenIds = seenIdsRef.current;
            if (seenIds) {
                const arrived = nextOrders.filter((order) => !seenIds.has(order.id));
                // Lo que llega de Caja mientras este equipo está enviando es lo suyo: quien lo mandó ya lo sabe
                if (ownSendsRef.current > 0) {
                    arrived.filter((order) => order.channel === "mesa").forEach((order) => ownIdsRef.current.add(order.id));
                }
                const announced = arrived.filter((order) => !ownIdsRef.current.has(order.id));
                if (announced.length > 0) setToast(announced[announced.length - 1]);
                if (arrived.length > 0) playChime();
            }
            const teamChangeIds = new Set(nextOrders.filter((order) => isChangeForTeam(order.change)).map((order) => order.id));
            // El cliente no respondió o prefiere WhatsApp: suena una vez
            if (seenIds && [...teamChangeIds].some((id) => !teamChangeIdsRef.current.has(id))) playChime();
            teamChangeIdsRef.current = teamChangeIds;
            seenIdsRef.current = new Set(nextOrders.map((order) => order.id));
        } catch (error) {
            if (signal?.aborted) return;
            if (error instanceof HttpError && error.status === 401) onSessionExpiredRef.current();
        }
    }, [token]);

    useEffect(() => {
        if (!isEnabled) return;
        const controller = new AbortController();
        const firstLoad = window.setTimeout(() => load(controller.signal), 0);
        const timer = window.setInterval(() => load(controller.signal), POLL_MS);
        return () => {
            controller.abort();
            window.clearTimeout(firstLoad);
            window.clearInterval(timer);
        };
    }, [isEnabled, load]);

    // Conexion y sonido (iOS lo suspende al bloquearse). Solo pinta cuando algo cambia.
    useEffect(() => {
        if (!isEnabled) return;
        const timer = window.setInterval(() => {
            const lastSyncAt = lastSyncRef.current;
            if (lastSyncAt !== null && Date.now() - lastSyncAt > OFFLINE_AFTER_MS) setOfflineSince(lastSyncAt);
            setIsSoundOn(isChimeSoundOn());
        }, 1000);
        return () => window.clearInterval(timer);
    }, [isEnabled]);

    // El navegador solo deja activar el audio dentro de un toque: cualquiera en gestion sirve.
    // pointerdown no cuenta como toque en pantallas tactiles; touchend y click si.
    // Al volver a la pagina (tras bloquear la tablet) se intenta reanudar; si iOS no deja, queda el aviso.
    useEffect(() => {
        if (!isEnabled) return;
        const unlock = () => {
            unlockChimeSound().then(setIsSoundOn);
        };
        const resumeOnReturn = () => {
            if (document.visibilityState === "visible") resumeChimeSound().then(setIsSoundOn);
        };
        const gestures = ["touchend", "click", "keydown"] as const;
        gestures.forEach((gesture) => document.addEventListener(gesture, unlock, true));
        document.addEventListener("visibilitychange", resumeOnReturn);
        return () => {
            gestures.forEach((gesture) => document.removeEventListener(gesture, unlock, true));
            document.removeEventListener("visibilitychange", resumeOnReturn);
        };
    }, [isEnabled]);

    // La campana sigue sonando mientras haya pedidos sin aceptar
    useEffect(() => {
        if (!isEnabled || newCount === 0) return;
        const timer = window.setInterval(playChime, CHIME_REPEAT_MS);
        return () => window.clearInterval(timer);
    }, [isEnabled, newCount]);

    useEffect(() => {
        if (!toast) return;
        const timer = window.setTimeout(() => setToast(null), TOAST_MS);
        return () => window.clearTimeout(timer);
    }, [toast]);

    const turnSoundOn = useCallback(async () => {
        const isOn = await unlockChimeSound();
        setIsSoundOn(isOn);
        if (isOn) playChime();
    }, []);

    const updateOrder = useCallback(async (order: IKitchenOrder, step: KitchenStep) => {
        const { order: updated } = await setKitchenStep(token, order.id, step);
        setOrders((current) => step === "deliver"
            ? current.filter((entry) => entry.id !== order.id)
            : current.map((entry) => (entry.id === order.id ? updated : entry)));
    }, [token]);

    const refresh = useCallback(() => load(), [load]);

    const undoStep = useCallback(async (order: IKitchenOrder, step: KitchenStep) => {
        await undoKitchenStep(token, order.id, step);
        // Vuelve a la lista, pero no es un pedido nuevo: que no suene ni salga el aviso
        seenIdsRef.current?.add(order.id);
        await load();
    }, [token, load]);

    const replaceOrder = useCallback((order: IKitchenOrder) => {
        setOrders((current) => current.map((entry) => (entry.id === order.id ? order : entry)));
    }, []);

    const runOwnSend = useCallback(async <T,>(send: () => Promise<T>) => {
        ownSendsRef.current += 1;
        try {
            return await send();
        } finally {
            // Se relee enseguida para reconocer el pedido propio; quien cobra no espera por esto
            void load().finally(() => {
                ownSendsRef.current -= 1;
            });
        }
    }, [load]);

    return { orders, newCount, offlineSince, isSoundOn, toast, turnSoundOn, updateOrder, undoStep, replaceOrder, refresh, runOwnSend };
};
