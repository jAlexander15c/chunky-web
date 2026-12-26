import type { IShiftRow } from "./admin";
import type { IShiftDetail } from "./gestion";
import type { IAnalyticsMargin } from "@/interfaces";

export const getMoneyCents = (amount: number) => Math.round(amount * 100);

/** Las ventas del API ya excluyen las cuentas reembolsadas. */
export const getShiftReconciliation = (shift: Pick<IShiftDetail, "startingCash" | "salesCash" | "webCash" | "movements" | "expectedCash" | "expected">) => {
    const cashIn = shift.movements.filter((one) => one.type === "entrada").reduce((sum, one) => sum + getMoneyCents(one.amount), 0);
    const cashOut = shift.movements.filter((one) => one.type === "salida").reduce((sum, one) => sum + getMoneyCents(one.amount), 0);
    const cash = getMoneyCents(shift.salesCash) + getMoneyCents(shift.webCash ?? 0);
    const calculated = getMoneyCents(shift.startingCash) + cash + cashIn - cashOut;
    const saved = getMoneyCents(shift.expectedCash ?? shift.expected);
    return { cashIn, cashOut, cash, calculated, saved, isMatching: calculated === saved };
};

const normalizeSearch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").trim();

export const getMarginRows = (margins: IAnalyticsMargin[], search: string) => {
    const query = normalizeSearch(search);
    const matches = margins.filter((row) => normalizeSearch(row.name).includes(query));
    return {
        costed: matches.filter((row) => row.unitCost !== null).sort((a, b) => (a.margin ?? Infinity) - (b.margin ?? Infinity) || a.name.localeCompare(b.name, "es")),
        uncosted: matches.filter((row) => row.unitCost === null),
    };
};

/** Fecha civil del cierre en Panamá; los turnos abiertos se buscan por apertura. */
export const getFilteredShifts = (shifts: IShiftRow[], onlyDifference: boolean, date: string) => shifts.filter((shift) => {
    const day = new Date(Date.parse(shift.closedAt ?? shift.openedAt) - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return (!onlyDifference || (shift.difference !== null && getMoneyCents(shift.difference) !== 0)) && (!date || day === date);
});
