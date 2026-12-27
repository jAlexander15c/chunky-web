import { DialogHead } from "@/components/dialog-head";
import { showSavedNotice } from "@/helpers/saved-notice";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useInventoryRevision } from "@/helpers/inventory-live";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";

import { HttpError, cleanMoneyInput, fetchGestionAvailability } from "@/helpers";
import type { ISaleAvailability } from "@/helpers";
import { receiveProductBatch } from "@/helpers/inventory";
import { useModalLock } from "@/hooks/useModalLock";

/** El producto que recibe el lote. Puede venir elegido desde su fila o buscarse en el menú. */
export interface ILotTarget {
    variantId: string;
    name: string;
    shelfLifeDays?: number | null;
    stock?: number | null;
    /** Lo que costó hacer cada unidad del último lote; prellena el costo. */
    unitCost?: number | null;
}

const MAX_SHELF_LIFE_DAYS = 3650;

/** Lo más común en galletas y postres; otro número se escribe a mano. */
const SHELF_LIFE_CHOICES = [2, 3, 5, 7];

/** En el teléfono se ve la lista sin tener que hacer scroll dentro del diálogo. */
const MAX_OPTIONS = 6;

const expirationFormatter = new Intl.DateTimeFormat("es-PA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "America/Panama",
});

const getMenuName = (product: ISaleAvailability) =>
    product.variantName ? `${product.name} (${product.variantName})` : product.name;

const toLotTarget = (product: ISaleAvailability): ILotTarget => ({
    variantId: product.variantId,
    name: getMenuName(product),
    shelfLifeDays: product.productionMode === "BATCH" ? product.shelfLifeDays ?? null : null,
    stock: product.productionMode === "BATCH" ? Number(product.usableStock ?? 0) : null,
});

/** Cualquier producto del menú que no se prepare al momento con receta puede llegar por lotes. */
const useLotCandidates = (token: string, isEnabled: boolean) => {
    const revision = useInventoryRevision(isEnabled);
    const [products, setProducts] = useState<ISaleAvailability[]>([]);
    const [isLoading, setIsLoading] = useState(isEnabled);

    useEffect(() => {
        if (!isEnabled) return;
        const controller = new AbortController();
        fetchGestionAvailability(token, controller.signal)
            .then((data) => setProducts(data.products.filter((product) => product.productionMode !== "MADE_TO_ORDER")))
            .catch(() => undefined)
            .finally(() => setIsLoading(false));
        return () => controller.abort();
    }, [token, isEnabled, revision]);

    return { products, isLoading };
};

export const ProductLotDialog = ({
    token,
    product,
    scope = "admin",
    onSaved,
    onClose,
}: {
    token: string;
    /** Sin producto, el diálogo deja buscarlo en el menú (solo en Gestión). */
    product?: ILotTarget;
    scope?: "admin" | "gestion";
    onSaved: () => Promise<void>;
    onClose: () => void;
}) => {
    const [target, setTarget] = useState<ILotTarget | null>(product ?? null);
    const [search, setSearch] = useState("");
    // La vista previa del vencimiento se calcula desde que se abrió el diálogo
    const [openedAt] = useState(() => Date.now());
    const [quantity, setQuantity] = useState("");
    const [days, setDays] = useState(product?.shelfLifeDays ? String(product.shelfLifeDays) : "");
    const [cost, setCost] = useState(product?.unitCost != null ? String(product.unitCost) : "");
    const [error, setError] = useState("");
    const [isSending, setIsSending] = useState(false);
    // Estable mientras el producto no cambie: un reintento tras perder la respuesta no duplica el lote
    const [requestId, setRequestId] = useState(() => crypto.randomUUID());
    const { products, isLoading } = useLotCandidates(token, !product && scope === "gestion");
    const buttonClass = scope === "gestion" ? "ges-btn" : "adm-btn";

    const matches = useMemo(() => {
        const query = search.trim().toLocaleLowerCase("es");
        return products
            .filter((candidate) =>
                `${getMenuName(candidate)} ${candidate.categoryName}`.toLocaleLowerCase("es").includes(query)
            )
            .slice(0, MAX_OPTIONS);
    }, [products, search]);

    const choose = (candidate: ISaleAvailability) => {
        const next = toLotTarget(candidate);
        setTarget(next);
        setDays(next.shelfLifeDays ? String(next.shelfLifeDays) : "");
        setCost(next.unitCost != null ? String(next.unitCost) : "");
        setRequestId(crypto.randomUUID());
        setError("");
    };

    const amount = Number(quantity);
    const shelfLife = days.trim() === "" ? null : Number(days);
    const isAmountValid = Number.isInteger(amount) && amount > 0;
    const isShelfLifeValid = shelfLife === null || (Number.isInteger(shelfLife) && shelfLife >= 1 && shelfLife <= MAX_SHELF_LIFE_DAYS);
    // Vacío = sin costo; si se escribe, dólares con hasta dos decimales
    const costValue = cost.trim() === "" ? undefined : Number(cost.replace(",", "."));
    const isCostValid = costValue === undefined || (Number.isFinite(costValue) && costValue >= 0 && Math.round(costValue * 100) === Number((costValue * 100).toFixed(6)));
    const expiration = shelfLife && isShelfLifeValid ? expirationFormatter.format(openedAt + shelfLife * 86400000) : null;

    const stepQuantity = (delta: number) => setQuantity(String(Math.max(0, (isAmountValid ? amount : 0) + delta) || ""));

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!target) return setError("Elige el producto que llegó.");
        if (!isAmountValid) return setError("Escribe cuántas unidades llegaron, en números enteros.");
        if (!isShelfLifeValid) return setError(`Los días van de 1 a ${MAX_SHELF_LIFE_DAYS}, o déjalo vacío si no vence.`);

        if (!isCostValid) return setError("El costo va en dólares, con hasta dos decimales. Por ejemplo 0.85, o déjalo vacío.");

        setIsSending(true);
        setError("");
        try {
            await receiveProductBatch(token, target.variantId, String(amount), scope, requestId, shelfLife, costValue);
            if (scope === "gestion") showSavedNotice(`Guardado: ${target.name} +${amount} u · lote`);
            await onSaved();
            onClose();
        } catch (requestError) {
            setError(requestError instanceof HttpError ? requestError.message : "No se pudo registrar el lote.");
            setIsSending(false);
        }
    };

    const dialog = useRef<HTMLDivElement>(null);
    useUnsavedChanges(dialog, Boolean(quantity) || days !== (product?.shelfLifeDays ? String(product.shelfLifeDays) : "") || cost !== (product?.unitCost != null ? String(product.unitCost) : ""), isSending);
    useModalLock(dialog, isSending ? undefined : onClose);

    return (
        <div className="dlg" ref={dialog} role="dialog" aria-modal="true" aria-label="Llegó un lote">
            <form className="dlg__panel lot" onSubmit={submit}>
                <DialogHead onClose={onClose} disabled={isSending}>Llegó un lote</DialogHead>

                {target ? (
                    <div className="lot__chosen">
                        <span>
                            <b>{target.name}</b>
                            {target.stock != null ? <small>Hay {target.stock} u</small> : <small>Primer lote</small>}
                        </span>
                        {!product ? (
                            <button type="button" className="lot__change" onClick={() => setTarget(null)}>
                                Cambiar
                            </button>
                        ) : null}
                    </div>
                ) : (
                    <div className="lot__pick">
                        <label className="lot__label" htmlFor="lot-search">Producto</label>
                        <input
                            id="lot-search"
                            className="lot__input"
                            type="search"
                            placeholder="Busca la galleta o el postre"
                            autoFocus
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                        <ul className="lot__options" aria-label="Productos del menú">
                            {isLoading ? (
                                <li className="lot__empty">Cargando el menú…</li>
                            ) : matches.length === 0 ? (
                                <li className="lot__empty">Ningún producto coincide.</li>
                            ) : (
                                matches.map((candidate) => (
                                    <li key={candidate.variantId}>
                                        <button type="button" className="lot__option" onClick={() => choose(candidate)}>
                                            <span>
                                                {getMenuName(candidate)}
                                                <small>{candidate.categoryName}</small>
                                            </span>
                                            <small>
                                                {candidate.productionMode === "BATCH" ? `${Number(candidate.usableStock ?? 0)} u` : "nuevo"}
                                            </small>
                                        </button>
                                    </li>
                                ))
                            )}
                        </ul>
                    </div>
                )}

                <div className="lot__fields lot__fields--stack">
                    <div>
                        <label className="lot__label" htmlFor="lot-quantity">¿Cuántas unidades?</label>
                        <div className="lot__stepper">
                            <button type="button" className="lot__step" aria-label="Una menos" disabled={!isAmountValid} onClick={() => stepQuantity(-1)}>
                                −
                            </button>
                            <input
                                id="lot-quantity"
                                className="dlg__input"
                                type="text"
                                inputMode="numeric"
                                autoFocus={Boolean(product)}
                                value={quantity}
                                onChange={(event) => setQuantity(event.target.value.replace(/\D/g, ""))}
                            />
                            <button type="button" className="lot__step" aria-label="Una más" onClick={() => stepQuantity(1)}>
                                +
                            </button>
                        </div>
                    </div>
                    <div>
                        <span className="lot__label" id="lot-days-label">
                            ¿Cuántos días dura? <small>(opcional)</small>
                        </span>
                        <div className="lot__days" role="group" aria-labelledby="lot-days-label">
                            {SHELF_LIFE_CHOICES.map((choice) => (
                                <button key={choice} type="button" className="lot__day" aria-pressed={shelfLife === choice} onClick={() => setDays(String(choice))}>
                                    {choice}
                                </button>
                            ))}
                            <button type="button" className="lot__day" aria-pressed={shelfLife === null} onClick={() => setDays("")}>
                                No vence
                            </button>
                        </div>
                        <div className="dlg__field lot__other">
                            <label className="lot__label" htmlFor="lot-days">Otro</label>
                            <input
                                id="lot-days"
                                className="dlg__input"
                                type="text"
                                inputMode="numeric"
                                placeholder="—"
                                value={days}
                                onChange={(event) => setDays(event.target.value.replace(/\D/g, ""))}
                            />
                            <span className="dlg__unit">días</span>
                        </div>
                    </div>
                    <div>
                        <label className="lot__label" htmlFor="lot-cost">
                            Costo por unidad <small>(opcional)</small>
                        </label>
                        <div className="dlg__field lot__other">
                            <span className="dlg__unit">$</span>
                            <input
                                id="lot-cost"
                                className="dlg__input"
                                type="text"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={cost}
                                onChange={(event) => setCost(cleanMoneyInput(event.target.value))}
                            />
                        </div>
                    </div>
                </div>

                {target && isAmountValid ? (
                    <p className="lot__summary">
                        {target.stock != null ? `Quedarán ${target.stock + amount} de ${target.name}` : `Empiezan ${amount} de ${target.name}`}
                        {expiration ? ` · este lote vence el ${expiration}` : " · no vence"}
                    </p>
                ) : null}

                <p className="dlg__hint">
                    {expiration ? `Vence el ${expiration}. ` : "Sin días, el lote no vence. "}
                    La llegada se registra con la hora del guardado y se suma a lo que ya hay.
                </p>
                <p className="dlg__hint">Costo: lo que cuesta hacer una unidad. Se recuerda para el próximo lote. Sirve para saber cuánto dinero se va en lo que se daña.</p>

                {error ? <p className="dlg__error" role="alert">{error}</p> : null}

                <div className="dlg__actions">
                    <button type="button" className={buttonClass} data-discard-close="true" onClick={onClose} disabled={isSending}>
                        Cancelar
                    </button>
                    <button type="submit" className={`${buttonClass} ${buttonClass}--solid`} disabled={isSending || !target}>
                        {isSending
                            ? "Guardando…"
                            : target && isAmountValid
                              ? `Guardar lote · ${amount}`
                              : "Guardar lote"}
                    </button>
                </div>
            </form>
        </div>
    );
};
