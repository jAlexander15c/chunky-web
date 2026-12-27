import type {ProductAvailability} from "./inventory";
import { COLLABORATOR_ROLES } from "./admin";
import type {
    CollaboratorRole,
    IFund,
    IFundMovementInput,
    IMovement,
    IProductStatus,
    ISupplyStatus,
} from "./admin";
import { httpGet, httpPost } from "./getHttp";
import type { IPublicCombo } from "./combos";
import type { IModifier } from "./modifiers";
import type { IStaffLogin } from "./staff-access";

/** Quién entró: su nombre para el saludo y qué secciones puede ver. */
export interface IGestionSession {
    id: number;
    name: string;
    roles: CollaboratorRole[];
}

/* ============ Caja ============ */

export type PaymentMethod = "efectivo" | "tarjeta" | "yappy";

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
    efectivo: "Efectivo",
    tarjeta: "Tarjeta",
    yappy: "Yappy",
};

export interface ITicketPayment {
    method: PaymentMethod;
    amount: number;
    /** Quién pagó esa parte, cuando la cuenta se paga por partes. Opcional. */
    payerName?: string | null;
    /** Cuándo se registró el pago por partes y quién lo cargó. */
    paidAt?: string;
    byName?: string;
}

export interface ITicketLine {
    id: number;
    variantId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    modifiers: { modifierOptionId: string; name: string; option: string; price: number }[];
    note: string | null;
    /** Null mientras no se haya mandado a cocina. Lo enviado ya no se edita. */
    sentAt: string | null;
    addedByName: string;
    discount: number;
    freeQuantity: number;
    promoName: string | null;
    promoLabel: string | null;
    /** Las líneas de un mismo combo comparten groupKey: se cambian, mueven y quitan juntas. */
    combo?: { comboId: number; comboName: string; groupKey: string; comboPrice: number } | null;
}

/** Algo que se quitó de la cuenta después de enviarlo a cocina. Un combo es una sola fila. */
export interface ITicketRemovedLine {
    name: string;
    quantity: number;
    unitPrice: number;
    reason: string;
    actorName: string;
    createdAt: string;
}

/** Lo mismo en el turno, con la cuenta de la que salió. */
export interface IShiftRemovedLine extends ITicketRemovedLine {
    ticketId: number;
    ticketLabel: string;
}

/** Precio original de la línea con sus modificadores. */
export const getTicketLineSubtotal = (line: Pick<ITicketLine, "unitPrice" | "modifiers" | "quantity">) =>
    (line.unitPrice + line.modifiers.reduce((sum, one) => sum + one.price, 0)) * line.quantity;

/** Total rebajado calculado por el API; los precios unitarios siguen siendo originales. */
export const getTicketLineTotal = (line: ITicketLine) =>
    Math.round((getTicketLineSubtotal(line) - line.discount) * 100) / 100;

/**
 * anulada: se cerró sin cobrar. reembolsada: se cobró y luego se devolvió completa.
 * credito: se la llevó alguien que paga después; no entra a caja hasta que se cobra.
 */
type TicketStatus = "abierta" | "cobrada" | "anulada" | "reembolsada" | "credito";

/** Una de las cuentas abiertas de la mesa, para cambiar entre ellas. */
export interface ITableAccount {
    id: number;
    label: string;
    customerName: string | null;
    total: number;
}

export interface ITicket {
    id: number;
    /** Null en una cuenta para llevar. */
    tableNumber: number | null;
    /** A nombre de quién va la cuenta: opcional en las de para llevar y en las de una mesa con varias. */
    customerName: string | null;
    status: TicketStatus;
    openedByName: string;
    openedAt: string;
    subtotal: number;
    discount: number;
    total: number;
    /** Mientras está abierta, los pagos por partes; al cobrarla, cómo se pagó. */
    payments: ITicketPayment[] | null;
    /** Lo ya pagado por partes. En una cobrada, todo. */
    paidAmount: number;
    receiptNumber: string | null;
    lines: ITicketLine[];
    /** Opcional mientras la API vieja siga en línea: sin él no se ofrece Quitar lo ya enviado. */
    removedLines?: ITicketRemovedLine[];
    /** Las cuentas abiertas de la misma mesa, esta incluida. Vacío en las de para llevar. */
    tableAccounts: ITableAccount[];
    /** Comandas de la mesa que la cocina aún no entrega. En 0 con platos enviados: pendiente de pago. */
    inKitchen: number;
    /** Cuándo se dejó a crédito y quién. Siguen puestos después de cobrarla. */
    creditAt: string | null;
    creditByName: string | null;
    /** El cliente registrado al que se le atribuye la venta. Opcional: lo asigna el cajero al cobrar. */
    customer?: ITicketCustomer | null;
}

/** Lo que ve el cajero de un cliente: nombre y los últimos 4 dígitos, nunca lo que gasta. */
export interface ITicketCustomer {
    id: number;
    name: string;
    phoneLast4: string | null;
}

/** Un cliente registrado parecido al nombre de la cuenta. */
export interface ICustomerMatch extends ITicketCustomer {
    lastPurchaseAt: string | null;
}

/** Una cuenta a crédito por cobrar, a nombre de quien la debe. */
export interface ICreditTicket {
    id: number;
    label: string;
    tableNumber: number | null;
    customerName: string | null;
    total: number;
    openedAt: string;
    creditAt: string | null;
    creditByName: string | null;
}

interface ICreditTotals {
    count: number;
    total: number;
}

export interface ITableSummary {
    tableNumber: number | null;
    label: string;
    customerName: string | null;
    ticketId: number | null;
    total: number;
    /** Lo ya pagado por partes en las cuentas abiertas de la mesa. */
    paidAmount: number;
    items: number;
    pending: number;
    /** Comandas enviadas que la cocina aún no entrega. En 0 con platos: pendiente de pago. */
    inKitchen: number;
    /** Cuentas abiertas en la mesa. Total, platos y pendientes suman las de todas. */
    accounts: number;
    openedAt: string | null;
}

/** "Mesa 3", "Mesa 3 · Ana", "Para llevar · Ana" o "Para llevar · #18", igual que en cocina y en el recibo. */
export const getTicketLabel = (ticket: Pick<ITicket, "id" | "tableNumber" | "customerName">) =>
    ticket.tableNumber !== null
        ? `Mesa ${ticket.tableNumber}${ticket.customerName ? ` · ${ticket.customerName}` : ""}`
        : `Para llevar · ${ticket.customerName || `#${ticket.id}`}`;

interface ICashMovement {
    id: number;
    type: "entrada" | "salida";
    amount: number;
    reason: string;
    actorName: string;
    createdAt: string;
}

interface IShift {
    id: number;
    /** Solo quien abrió el turno lo cierra en caja; si no está, lo cierra el admin. */
    openedById: number | null;
    openedByName: string;
    openedAt: string;
    startingCash: number;
    closedByName: string | null;
    closedAt: string | null;
    expectedCash: number | null;
    countedCash: number | null;
    difference: number | null;
}

/** Una cuenta cobrada (o ya reembolsada) del turno, sin sus líneas. */
export interface IShiftTicket {
    id: number;
    label: string;
    status: TicketStatus;
    total: number;
    payments: ITicketPayment[] | null;
    closedAt: string | null;
    closedByName: string | null;
    refundedAt: string | null;
    refundedByName: string | null;
    refundReason: string | null;
}

/**
 * Un pedido web pagado mientras el turno estaba abierto. Lo de Yappy no toca el cajón; lo de
 * WhatsApp se cobró al entregar y, si fue en efectivo, sí (ver webCash).
 */
export interface IShiftWebOrder {
    id: string;
    customerName: string;
    total: number;
    paidAt: string;
    isDelivery: boolean;
    // Opcionales mientras la API vieja siga en línea
    paymentMethod?: "yappy" | "card" | "whatsapp";
    collectedMethod?: PaymentMethod | null;
    collectedByName?: string | null;
}

/** "Yappy", "Tarjeta" o "WhatsApp · efectivo (Carlos)": cómo se pagó un pedido web del turno. */
export const getWebOrderPaymentLabel = (order: IShiftWebOrder) => {
    if (order.paymentMethod === "card") return "Tarjeta";
    if (order.paymentMethod !== "whatsapp") return "Yappy";
    const method = !order.collectedMethod
        ? "sin cobrar"
        : order.collectedMethod === "yappy" ? "Yappy" : PAYMENT_LABEL[order.collectedMethod].toLowerCase();
    return `WhatsApp · ${method}${order.collectedByName ? ` (${order.collectedByName})` : ""}`;
};

/** El turno en curso con todo lo que hace falta para cuadrarlo. */
export interface IShiftDetail extends IShift {
    movements: ICashMovement[];
    salesTotal: number;
    salesCount: number;
    /** Solo la parte en efectivo: es la única que toca el cajón. */
    salesCash: number;
    /** Tarjeta y Yappy no pasan por el cajón: solo se muestran. */
    salesCard: number;
    salesYappy: number;
    /** Cuentas reembolsadas: ya no cuentan en las ventas de arriba. */
    refundsTotal: number;
    refundsCount: number;
    /** Las cuentas cobradas y reembolsadas del turno, la más reciente primero. */
    tickets: IShiftTicket[];
    /** Lo quitado de cocina en el turno, también de cuentas anuladas. Opcional mientras la API vieja siga en línea. */
    removedLines?: IShiftRemovedLine[];
    /** Pedidos web del turno: solo se listan. Opcional mientras la API vieja siga en línea. */
    webOrders?: IShiftWebOrder[];
    webTotal?: number;
    /** Efectivo de pedidos de WhatsApp cobrados al entregar: suma al esperado. */
    webCash?: number;
    cashIn: number;
    cashOut: number;
    expected: number;
    /** Cuentas dejadas a crédito en el turno: no entró dinero, solo se muestran. */
    creditsGiven: ICreditTotals;
    /** Créditos cobrados en el turno: ya están en las ventas por método. */
    creditsCollected: ICreditTotals;
}

const GESTION_TOKEN_STORAGE_KEY = "chunky-gestion-token";
/** Nombre y roles ya no se guardan: se piden al API al entrar. Se borran de navegadores viejos. */
const LEGACY_GESTION_STORAGE_KEYS = ["chunky-gestion-nombre", "chunky-gestion-roles"];

const getGestionHeaders = (token: string) => ({ "x-gestion-token": token });

export const getGestionToken = () => {
    try {
        LEGACY_GESTION_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
        return window.localStorage.getItem(GESTION_TOKEN_STORAGE_KEY);
    } catch {
        return null;
    }
};

/** Solo se guarda el token; el servidor lo revoca al cerrar sesión y lo cierra tras 2 horas sin uso. */
export const setGestionToken = (token: string | null) => {
    try {
        if (token) window.localStorage.setItem(GESTION_TOKEN_STORAGE_KEY, token);
        else window.localStorage.removeItem(GESTION_TOKEN_STORAGE_KEY);
    } catch {
        return;
    }
};

export const loginGestion = (pin: string) => httpPost<IStaffLogin>("/gestion/login", { pin });

/**
 * Quién tiene la sesión abierta. Los roles solo deciden qué secciones se ofrecen:
 * quien manda es el API, que responde 403 a lo que no le toca.
 */
export const fetchGestionMe = async (token: string, signal?: AbortSignal): Promise<IGestionSession> => {
    const { collaborator } = await httpGet<{ collaborator: IGestionSession }>("/gestion/me", {
        signal,
        headers: getGestionHeaders(token),
    });
    return { ...collaborator, roles: collaborator.roles.filter((role) => COLLABORATOR_ROLES.includes(role)) };
};

/** Revoca el token en el servidor. No falla: si no hay red, igual se borra del navegador. */
export const logoutGestion = (token: string) =>
    httpPost<void>("/gestion/logout", {}, { headers: getGestionHeaders(token) }).catch(() => undefined);

export const fetchGestionSupplies = (token: string, signal?: AbortSignal) =>
    httpGet<{ supplies: ISupplyStatus[] }>("/gestion/supplies", { signal, headers: getGestionHeaders(token) });

export const fetchGestionProducts = (token: string, signal?: AbortSignal) =>
    httpGet<{ products: IProductStatus[] }>("/gestion/products", { signal, headers: getGestionHeaders(token) });

/** Solo lo que esta persona cargó hoy: el colaborador no ve el libro completo. */
export const fetchGestionMovements = (token: string, signal?: AbortSignal) =>
    httpGet<{ collaborator: IGestionSession; movements: IMovement[] }>("/gestion/movements", {
        signal,
        headers: getGestionHeaders(token),
    });

/** Deshace completo un registro propio de hoy. Repetirlo no lo anula dos veces. */
export const voidGestionMovement = (token: string, movementId: number) =>
    httpPost<{ ok: boolean; alreadyVoided: boolean }>(`/gestion/movements/${movementId}/void`, {}, { headers: getGestionHeaders(token) });

export const registerGestionPurchase = (token: string, supplyId: number, quantity: number) =>
    httpPost<{ supply: ISupplyStatus }>(
        `/gestion/supplies/${supplyId}/purchase`,
        { quantity },
        { headers: getGestionHeaders(token) }
    );

export const registerGestionCounts = (token: string, counts: { supplyId: number; counted: number }[], requestId: string) =>
    httpPost<{ saved: number }>("/gestion/supplies/counts", { requestId, counts }, { headers: getGestionHeaders(token) });

export const registerGestionCount = (token: string, supplyId: number, counted: number) =>
    httpPost<{ supply: ISupplyStatus }>(
        `/gestion/supplies/${supplyId}/count`,
        { counted },
        { headers: getGestionHeaders(token) }
    );

export const registerGestionWaste = (token: string, supplyId: number, quantity: number, requestId: string) =>
    httpPost<{ supply: ISupplyStatus }>(
        `/gestion/supplies/${supplyId}/waste`,
        { quantity, requestId },
        { headers: getGestionHeaders(token) }
    );

export const registerGestionProduction = (token: string, variantId: string, quantity: number) =>
    httpPost<{ product: IProductStatus }>(
        `/gestion/products/${encodeURIComponent(variantId)}/production`,
        { quantity },
        { headers: getGestionHeaders(token) }
    );

/** Una variante del menú con su estado de venta. */
export interface ISaleAvailability extends Partial<ProductAvailability> {
    itemId: string;
    variantId: string;
    name: string;
    /** Vacío si el producto tiene una sola variante sin opciones. */
    variantName: string;
    categoryId: string | null;
    categoryName: string;
    price: number | null;
    isAvailable: boolean;
}

export const fetchGestionAvailability = (token: string, signal?: AbortSignal) =>
    httpGet<{ products: ISaleAvailability[] }>("/gestion/availability", { signal, headers: getGestionHeaders(token) });

export const changeGestionAvailability = (token: string, itemId: string, variantId: string, isAvailable: boolean) =>
    httpPost<{ product: Pick<ISaleAvailability, "variantId" | "isAvailable" | "availabilityMode"> }>(
        `/gestion/availability/${encodeURIComponent(variantId)}`,
        { itemId, isAvailable },
        { headers: getGestionHeaders(token) }
    );

/** Modificadores con cada opcion marcada disponible o agotada (se guarda en nuestra base). */
export const fetchGestionModifierAvailability = (token: string, signal?: AbortSignal) =>
    httpGet<{ modifiers: IModifier[] }>("/gestion/modifier-availability", { signal, headers: getGestionHeaders(token) });

export const changeGestionModifierAvailability = (token: string, optionId: string, isAvailable: boolean) =>
    httpPost<{ optionId: string; isAvailable: boolean }>(
        `/gestion/modifier-options/${encodeURIComponent(optionId)}/availability`,
        { isAvailable },
        { headers: getGestionHeaders(token) }
    );

/* ============ Caja: mesas y cuentas ============ */

/** El mapa de mesas y, de paso, el turno en curso: la caja necesita los dos a la vez. */
export const fetchTables = (token: string, signal?: AbortSignal) =>
    httpGet<{ tables: ITableSummary[]; shift: IShiftDetail | null }>("/gestion/caja/mesas", {
        signal,
        headers: getGestionHeaders(token),
    });

/** Trae la cuenta abierta de la mesa, o la abre. El cero abre una cuenta para llevar nueva. */
export const openTable = (token: string, tableNumber: number, customerName?: string) =>
    httpPost<{ ticket: ITicket }>("/gestion/caja/mesas", { tableNumber, customerName }, { headers: getGestionHeaders(token) });

/** Otra cuenta en una mesa que ya tiene alguna, para un grupo que paga por separado. */
export const openTableAccount = (token: string, tableNumber: number, customerName: string) =>
    httpPost<{ ticket: ITicket }>(
        `/gestion/caja/mesas/${tableNumber}/cuentas`,
        { customerName: customerName || null },
        { headers: getGestionHeaders(token) }
    );

export const renameTicket = (token: string, ticketId: number, customerName: string) =>
    httpPost<{ ticket: ITicket }>(
        `/gestion/caja/cuentas/${ticketId}/nombre`,
        { customerName: customerName || null },
        { headers: getGestionHeaders(token) }
    );

/** Clientes registrados parecidos al nombre de la cuenta (hasta 4, los más recientes primero). */
export const fetchCustomerMatches = (token: string, name: string, signal?: AbortSignal) =>
    httpGet<{ matches: ICustomerMatch[] }>(`/gestion/caja/clientes?nombre=${encodeURIComponent(name)}`, {
        signal,
        headers: getGestionHeaders(token),
    });

/** Pega la cuenta abierta a un cliente ya registrado, o la suelta con null. */
export const assignTicketCustomer = (token: string, ticketId: number, customerId: number | null) =>
    httpPost<{ customer: ITicketCustomer | null }>(
        `/gestion/caja/cuentas/${ticketId}/cliente`,
        { customerId },
        { headers: getGestionHeaders(token) }
    );

/** Pasa unidades de un plato a otra cuenta de la misma mesa. Devuelve la cuenta de origen. */
export const moveTicketLine = (token: string, ticketId: number, lineId: number, toTicketId: number, quantity: number) =>
    httpPost<{ ticket: ITicket }>(
        `/gestion/caja/cuentas/${ticketId}/lineas/${lineId}/mover`,
        { toTicketId, quantity },
        { headers: getGestionHeaders(token) }
    );

export const fetchTicket = (token: string, ticketId: number, signal?: AbortSignal) =>
    httpGet<{ ticket: ITicket }>(`/gestion/caja/cuentas/${ticketId}`, {
        signal,
        headers: getGestionHeaders(token),
    });

export const addTicketLine = (
    token: string,
    ticketId: number,
    line: { variantId: string; quantity: number; modifierOptionIds?: string[]; note?: string | null }
) => httpPost<{ ticket: ITicket }>(`/gestion/caja/cuentas/${ticketId}/lineas`, line, { headers: getGestionHeaders(token) });

/** Los productos que más se venden en caja y en la web, del primero al último (últimos 30 días). */
export const fetchTopProducts = async (token: string, signal?: AbortSignal) =>
    (await httpGet<{ variantIds: string[] }>("/gestion/caja/mas-vendidos", { signal, headers: getGestionHeaders(token) })).variantIds;

/** Combos a la venta en caja ahora mismo (el API ya filtra horario, canal y modo del menú). */
export const fetchCajaCombos = async (token: string, signal?: AbortSignal) => {
    const data = await httpGet<IPublicCombo[] | { combos: IPublicCombo[] }>("/gestion/caja/combos", {
        signal,
        headers: getGestionHeaders(token),
    });
    return Array.isArray(data) ? data : data.combos;
};

/** Una elección por hueco, en el orden de los huecos. El precio lo fija el API al agregarlo. */
export const addTicketCombo = (
    token: string,
    ticketId: number,
    combo: { comboId: number; quantity: number; choices: { variantId: string; modifierOptionIds?: string[] }[]; note?: string | null }
) => httpPost<{ ticket: ITicket }>(`/gestion/caja/cuentas/${ticketId}/combos`, combo, { headers: getGestionHeaders(token) });

/** Lo que la cocina debe saber de un plato ("sin cebolla"). Vacía la quita. Solo antes de enviarlo. */
export const setTicketLineNote = (token: string, ticketId: number, lineId: number, note: string | null) =>
    httpPost<{ ticket: ITicket }>(
        `/gestion/caja/cuentas/${ticketId}/lineas/${lineId}/nota`,
        { note },
        { headers: getGestionHeaders(token) }
    );

/** Cantidad cero borra la línea. Solo sirve con lo que no se haya mandado a cocina. */
export const changeTicketLine = (token: string, ticketId: number, lineId: number, quantity: number) =>
    httpPost<{ ticket: ITicket }>(
        `/gestion/caja/cuentas/${ticketId}/lineas/${lineId}`,
        { quantity },
        { headers: getGestionHeaders(token) }
    );

/** Quita algo que ya está en cocina. Sin `quantity` va la línea entera; repetir el requestId no quita otra vez. */
export const removeSentTicketLine = (
    token: string,
    ticketId: number,
    lineId: number,
    removal: { requestId: string; reason: string; quantity?: number }
) => httpPost<{ ticket: ITicket }>(`/gestion/caja/cuentas/${ticketId}/lineas/${lineId}/quitar`, removal, { headers: getGestionHeaders(token) });

export const sendTicketToKitchen = (token: string, ticketId: number) =>
    httpPost<{ ticket: ITicket }>(`/gestion/caja/cuentas/${ticketId}/cocina`, {}, { headers: getGestionHeaders(token) });

/**
 * Cobra la cuenta completa: con un solo medio, o con las partes de un Mixto ya armadas
 * (tienen que sumar el total). Sale un recibo por parte.
 */
export const payTicket = (token: string, ticketId: number, payments: ITicketPayment[]) =>
    httpPost<{ ticket: ITicket }>(
        `/gestion/caja/cuentas/${ticketId}/cobrar`,
        { payments },
        { headers: getGestionHeaders(token) }
    );

/**
 * Quita un pago por partes que quedó registrado con el cobro anterior (uno por uno), para
 * poder armar el Mixto de nuevo. Solo mientras la cuenta sigue abierta.
 */
export const removeTicketPayment = (token: string, ticketId: number, index: number) =>
    httpPost<{ ticket: ITicket }>(`/gestion/caja/cuentas/${ticketId}/pagos/${index}/quitar`, {}, {
        headers: getGestionHeaders(token),
    });

/**
 * Cierra una mesa abierta por error. El API la rechaza si ya mandó algo a cocina.
 * Con `onlyIfEmpty` no toca una cuenta a la que otro equipo ya le cargó productos.
 */
export const releaseTicket = (token: string, ticketId: number, onlyIfEmpty = false) =>
    httpPost<{ released: boolean }>(
        `/gestion/caja/cuentas/${ticketId}/liberar`,
        { onlyIfEmpty },
        { headers: getGestionHeaders(token) }
    );

export const voidTicket = (token: string, ticketId: number, reason: string) =>
    httpPost<{ ticket: ITicket }>(
        `/gestion/caja/cuentas/${ticketId}/anular`,
        { reason },
        { headers: getGestionHeaders(token) }
    );

/** Devuelve completa una cuenta cobrada del turno abierto. Trae el turno con las ventas ya ajustadas. */
export const refundTicket = (token: string, ticketId: number, reason: string) =>
    httpPost<{ ticket: ITicket; shift: IShiftDetail | null }>(
        `/gestion/caja/cuentas/${ticketId}/reembolsar`,
        { reason },
        { headers: getGestionHeaders(token) }
    );

/* ============ Caja: créditos ============ */

/** Deja la cuenta a crédito a nombre de quien la debe: libera la mesa y no entra a caja. */
export const giveTicketCredit = (token: string, ticketId: number, customerName: string) =>
    httpPost<{ ticket: ITicket }>(
        `/gestion/caja/cuentas/${ticketId}/credito`,
        { customerName },
        { headers: getGestionHeaders(token) }
    );

export const fetchCredits = (token: string, signal?: AbortSignal) =>
    httpGet<{ credits: ICreditTicket[] }>("/gestion/caja/creditos", { signal, headers: getGestionHeaders(token) });

/** Cobra el crédito completo con un solo método, en el turno abierto. Trae los que quedan. */
export const payCreditTicket = (token: string, ticketId: number, method: PaymentMethod) =>
    httpPost<{ ticket: ITicket; credits: ICreditTicket[] }>(
        `/gestion/caja/creditos/${ticketId}/cobrar`,
        { method },
        { headers: getGestionHeaders(token) }
    );

/* ============ Caja: turno ============ */

/** canClose: solo quien abrió el turno lo cierra en caja. */
export const fetchShift = (token: string, signal?: AbortSignal) =>
    httpGet<{ shift: IShiftDetail | null; canClose: boolean }>("/gestion/caja/turno", {
        signal,
        headers: getGestionHeaders(token),
    });

export const openShift = (token: string, startingCash: number) =>
    httpPost<{ shift: IShiftDetail }>("/gestion/caja/turno", { startingCash }, { headers: getGestionHeaders(token) });

export const registerCashMovement = (
    token: string,
    movement: { type: "entrada" | "salida"; amount: number; reason: string; requestId: string }
) => httpPost<{ shift: IShiftDetail }>("/gestion/caja/turno/movimiento", movement, { headers: getGestionHeaders(token) });

export const closeShift = (token: string, countedCash: number, note?: string) =>
    httpPost<{ shift: IShiftDetail }>(
        "/gestion/caja/turno/cierre",
        { countedCash, note: note || null },
        { headers: getGestionHeaders(token) }
    );

/* ============ Caja: fondo aparte ============ */

export const fetchFund = (token: string, signal?: AbortSignal) =>
    httpGet<{ fund: IFund }>("/gestion/caja/fondo", { signal, headers: getGestionHeaders(token) });

export const registerFundMovement = (token: string, movement: IFundMovementInput & { requestId: string }) =>
    httpPost<{ fund: IFund }>("/gestion/caja/fondo/movimiento", movement, { headers: getGestionHeaders(token) });

/** Dinero con dos decimales y signo de dólar, como lo lee el cajero. */
export const formatCash = (value: number) =>
    `$${value.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "23/09": el día en que se dio un crédito. */
export const formatCreditDay = (value: string) => {
    const date = new Date(value);
    return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`;
};

/** Pasada una semana, un crédito se marca para ir a cobrarlo. */
const CREDIT_OLD_DAYS = 7;

/** "hoy", "ayer" o "hace 9 días", contando días de calendario. */
export const getCreditAge = (value: string) => {
    const given = new Date(value);
    const today = new Date();
    const days = Math.round(
        (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() -
            new Date(given.getFullYear(), given.getMonth(), given.getDate()).getTime()) /
            86_400_000
    );
    const label = days <= 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`;
    return { label, isOld: days >= CREDIT_OLD_DAYS };
};

/** "Tarjeta" o "Efectivo 6.00 + Yappy 8.00": cómo se pagó, dicho corto. */
export const getPaymentsSummary = (payments: ITicketPayment[] | null) => {
    if (!payments?.length) return "Sin pago registrado";
    if (payments.length === 1) return PAYMENT_LABEL[payments[0].method];
    return payments
        .map((one) => `${PAYMENT_LABEL[one.method]} ${one.amount.toFixed(2)}${one.payerName ? ` (${one.payerName})` : ""}`)
        .join(" + ");
};

/** Una fila de "Cuentas cobradas": una cuenta del local o un pedido web. */
export type ShiftEntry = { kind: "local"; ticket: IShiftTicket; at: string } | { kind: "web"; order: IShiftWebOrder; at: string };

/** Las cuentas del local y los pedidos web del turno en una sola lista, la más reciente arriba. */
export const getShiftEntries = (shift: Pick<IShiftDetail, "tickets" | "webOrders">): ShiftEntry[] =>
    [
        ...shift.tickets.map((ticket): ShiftEntry => ({ kind: "local", ticket, at: ticket.closedAt ?? ticket.refundedAt ?? "" })),
        ...(shift.webOrders ?? []).map((order): ShiftEntry => ({ kind: "web", order, at: order.paidAt })),
    ].sort((a, b) => Date.parse(b.at || "0") - Date.parse(a.at || "0"));
