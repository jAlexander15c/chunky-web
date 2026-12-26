/** La coma es lo que sale del teclado numérico en español. Un campo vacío no es cero: devuelve NaN. */
export const parseTypedAmount = (value: string) => (value.trim() ? Number(value.replace(",", ".")) : NaN);

/** Deja solo lo que puede ser un monto: números y el punto o la coma de los decimales. */
export const cleanMoneyInput = (value: string) => value.replace(/[^\d.,]/g, "");
