import { describe, expect, it, vi } from "vitest";
import { createModalHistory, MODAL_HISTORY_KEY } from "./modal-history";

const createHarness = () => {
    const entries: Record<string, unknown>[] = [{ idx: 4 }];
    let position = 0;
    const pending: number[] = [];
    const manager = createModalHistory({
        getState: () => entries[position],
        push: (state) => { entries.splice(++position); entries.push(state); },
        back: (steps) => { pending.push(steps); },
    });
    const pop = (steps = 1) => { position -= steps; manager.onPop(); };
    const flush = async () => {
        await Promise.resolve();
        while (pending.length) { pop(pending.shift()); await Promise.resolve(); }
    };
    return { manager, entries, pop, flush, state: () => entries[position] };
};

describe("historial compartido de ventanas", () => {
    it("Atrás cierra solo la ventana superior", async () => {
        const h = createHarness();
        const parent = vi.fn(() => true), child = vi.fn(() => true);
        h.manager.register(parent); await h.flush();
        h.manager.register(child); await h.flush();
        h.pop(); await h.flush();
        expect(child).toHaveBeenCalledOnce(); expect(parent).not.toHaveBeenCalled();
        h.pop(); await h.flush(); expect(parent).toHaveBeenCalledOnce();
    });
    it("cerrar por botón consume la entrada sin cerrar el padre", async () => {
        const h = createHarness(); const parent = vi.fn(() => true);
        h.manager.register(parent); await h.flush();
        const remove = h.manager.register(() => true); await h.flush();
        remove(); await h.flush();
        expect((h.state()[MODAL_HISTORY_KEY] as string[]).length).toBe(1);
        expect(parent).not.toHaveBeenCalled();
    });
    it("cancelar la salida restaura la entrada", async () => {
        const h = createHarness(); const close = vi.fn(() => false);
        h.manager.register(close); await h.flush(); h.pop(); await h.flush();
        expect((h.state()[MODAL_HISTORY_KEY] as string[]).length).toBe(1);
        h.pop(); expect(close).toHaveBeenCalledTimes(2);
    });
    it("no duplica entradas en StrictMode ni al reemplazar una ventana", async () => {
        const h = createHarness();
        const dispose = h.manager.register(() => true); dispose();
        const remove = h.manager.register(() => true); await h.flush();
        expect(h.entries.length).toBe(2);
        remove(); h.manager.register(() => true); await h.flush();
        expect((h.state()[MODAL_HISTORY_KEY] as string[]).length).toBe(1);
        expect(h.entries.length).toBe(2);
    });
    it("consume las entradas antiguas al recargar", async () => {
        const h = createHarness(); h.manager.register(() => true); await h.flush();
        const replacement = createModalHistory({ getState: h.state, push: () => undefined, back: (steps) => h.pop(steps) });
        replacement.reconcile();
        expect(h.state()[MODAL_HISTORY_KEY]).toBeUndefined();
    });
    it("navega después de consumir la entrada, sin dejar una ventana sobrante", async () => {
        const h = createHarness(); const after = vi.fn();
        const remove = h.manager.register(() => true); await h.flush();
        h.manager.afterClose(after); remove();
        expect(after).not.toHaveBeenCalled();
        await h.flush();
        expect(after).toHaveBeenCalledOnce();
        expect(h.state()[MODAL_HISTORY_KEY]).toBeUndefined();
    });
    it("ejecuta after sin esperar a desmontar la hoja que se desvanece", async () => {
        const h = createHarness(); const owner = {}; const after = vi.fn();
        const dispose = h.manager.register(() => true, owner); await h.flush();
        h.manager.afterClose(after); h.manager.release(owner);
        await h.flush();
        expect(after).toHaveBeenCalledOnce();
        expect(h.state()[MODAL_HISTORY_KEY]).toBeUndefined();
        dispose(); await h.flush();
        expect(after).toHaveBeenCalledOnce();
    });
    it("after abre otra hoja y Atrás solo cierra la nueva", async () => {
        const h = createHarness(); const owner = {}; const nextClose = vi.fn(() => true);
        const dispose = h.manager.register(() => true, owner); await h.flush();
        h.manager.afterClose(() => { h.manager.register(nextClose, {}); });
        h.manager.release(owner); await h.flush();
        dispose(); await h.flush();
        expect((h.state()[MODAL_HISTORY_KEY] as string[]).length).toBe(1);
        h.pop(); await h.flush();
        expect(nextClose).toHaveBeenCalledOnce();
        expect(h.state()[MODAL_HISTORY_KEY]).toBeUndefined();
    });
});
