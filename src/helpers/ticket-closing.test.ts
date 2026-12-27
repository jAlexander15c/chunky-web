import { expect, test, vi } from "vitest";
import type { ITicket } from "./gestion";
import { applyTicketReply, continueIfOpen, getPayAction, getSettledNotice } from "./ticket-closing";

const getTicket = (values: Partial<ITicket>) => ({ id: 1, status: "abierta", total: 10, paidAmount: 0, payments: null, ...values }) as ITicket;
const format = (value: number) => `$${value.toFixed(2)}`;
const partial = [{ method: "efectivo" as const, amount: 6 }];

test("una respuesta abierta se muestra y una cobrada se cierra, nunca las dos", async () => {
    const onOpen = vi.fn();
    const onPaid = vi.fn(async () => undefined);
    expect(await applyTicketReply(getTicket({}), onOpen, onPaid)).toBe(true);
    expect(onPaid).not.toHaveBeenCalled();
    expect(await applyTicketReply(getTicket({ status: "cobrada" }), onOpen, onPaid)).toBe(false);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onPaid).toHaveBeenCalledTimes(1);
});

test("si el envío a cocina cierra la cuenta no se cobra otra vez", async () => {
    const pay = vi.fn(async () => "cobrada");
    expect(await continueIfOpen(async () => false, pay)).toBeNull();
    expect(pay).not.toHaveBeenCalled();
    expect(await continueIfOpen(async () => true, pay)).toBe("cobrada");
    expect(await continueIfOpen(null, pay)).toBe("cobrada");
    expect(pay).toHaveBeenCalledTimes(2);
    await expect(continueIfOpen(async () => { throw new Error("sin red"); }, pay)).rejects.toThrow("sin red");
    expect(pay).toHaveBeenCalledTimes(2);
});

test("el botón nunca ofrece cobrar cero", () => {
    expect(getPayAction(getTicket({}), 0, format).label).toBe("Cobrar $10.00");
    expect(getPayAction(getTicket({ payments: partial, paidAmount: 6 }), 1, format)).toMatchObject({ label: "Cobrar lo que falta ($4.00)", onlySends: false });
    const paid = getTicket({ payments: partial, paidAmount: 6, total: 6 });
    expect(getPayAction(paid, 1, format)).toMatchObject({ label: "Enviar a cocina y cerrar", onlySends: true });
    expect(getPayAction(paid, 0, format)).toMatchObject({ label: "Cerrar la cuenta", onlySends: false });
});

test("el aviso dice por qué se cerró y el recibo si ya salió", () => {
    expect(getSettledNotice("Mesa 4", "W-12")).toBe("Mesa 4 cobrada: lo que quedaba ya estaba pagado. Recibo W-12.");
    expect(getSettledNotice("Mesa 4", null)).toBe("Mesa 4 cobrada: lo que quedaba ya estaba pagado.");
});
