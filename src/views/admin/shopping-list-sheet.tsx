import { useEffect, useMemo, useRef, useState } from "react";

import { FullSheet } from "@/components";
import type { ISupplyStatus } from "@/helpers";
import { formatDays } from "./inventory-helpers";
import { formatShoppingListText, getShoppingList } from "./shopping-list";
import type { IShoppingItem } from "./shopping-list";

interface IShoppingListSheetProps {
    /** Todos los insumos: la hoja saca sola lo que hay que comprar y preparar. Sin fetch propio. */
    supplies: ISupplyStatus[];
    onClose: () => void;
    /** Abre el registro de compra de un insumo (la hoja se cierra antes). Sin esto no se muestra el botón. */
    onRegisterPurchase?: (supply: ISupplyStatus) => void;
}

const COPIED_MS = 2000;

/** "Alcanza 2 días"; sin consumo calculado pide contar, y en lo comprado avisa que falta para saber cuánto pedir. */
const getCoverageText = (item: IShoppingItem) => {
    if (item.supply.daysLeft !== null) return `Alcanza ${formatDays(item.supply.daysLeft).toLowerCase()}`;
    return item.quantity || item.supply.inventoryType === "INTERMEDIATE" ? "Sin conteo reciente" : "Cuéntalo para saber cuánto pedir";
};

/** Una línea de la lista: casilla para ir tachando (solo en pantalla), cantidad y, si se puede, "Registrar compra". */
const ShoppingLine = ({
    item,
    isChecked,
    onToggle,
    onRegister,
}: {
    item: IShoppingItem;
    isChecked: boolean;
    onToggle: () => void;
    onRegister?: () => void;
}) => (
    <li className={`adm-li${isChecked ? " is-done" : ""}`}>
        <label className="adm-li__check">
            <input type="checkbox" checked={isChecked} onChange={onToggle} />
            <span className="adm-li__name">
                {item.supply.name}
                {item.quantity ? <b className="adm-li__qty">{item.quantity}</b> : null}
                <small>{getCoverageText(item)}</small>
            </span>
        </label>
        {onRegister ? (
            <button type="button" className="adm-btn adm-btn--sm" onClick={onRegister} aria-label={`Registrar compra de ${item.supply.name}`}>
                Registrar compra
            </button>
        ) : null}
    </li>
);

/** "Lista de compras": lo que hay que comprar (por proveedor) y lo que hay que preparar en el local. */
export const ShoppingListSheet = ({ supplies, onClose, onRegisterPurchase }: IShoppingListSheetProps) => {
    const list = useMemo(() => getShoppingList(supplies), [supplies]);
    const [checked, setChecked] = useState<Set<number>>(() => new Set());
    const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
    const copyTimer = useRef<number | undefined>(undefined);

    useEffect(() => () => window.clearTimeout(copyTimer.current), []);

    const toggle = (id: number) =>
        setChecked((current) => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
        });

    const copyList = async () => {
        try {
            await navigator.clipboard.writeText(formatShoppingListText(list));
            setCopyState("copied");
        } catch {
            setCopyState("failed");
        }
        window.clearTimeout(copyTimer.current);
        copyTimer.current = window.setTimeout(() => setCopyState("idle"), COPIED_MS);
    };

    // Lo elaborado no se compra: "Registrar compra" va solo en el bloque Para comprar
    const renderLine = (item: IShoppingItem, close: (after?: () => void) => void, canRegister: boolean) => (
        <ShoppingLine
            key={item.supply.id}
            item={item}
            isChecked={checked.has(item.supply.id)}
            onToggle={() => toggle(item.supply.id)}
            onRegister={canRegister && onRegisterPurchase ? () => close(() => onRegisterPurchase(item.supply)) : undefined}
        />
    );

    const buyCount = list.toBuy.reduce((total, group) => total + group.items.length, 0);

    return (
        <FullSheet
            title="Lista de compras"
            onClose={onClose}
            footer={() => (
                <button type="button" className="adm-btn adm-btn--solid adm-shop__copy" disabled={list.count === 0} onClick={() => void copyList()}>
                    {copyState === "copied" ? "Copiada ✓" : copyState === "failed" ? "No se pudo copiar" : "Copiar lista"}
                </button>
            )}
        >
            {(close) =>
                list.count === 0 ? (
                    <p className="adm-empty">Todo en orden por ahora: no hay nada que comprar ni preparar.</p>
                ) : (
                    <div className="adm-shop">
                        {list.toBuy.length > 0 ? (
                            <section className="adm-grp">
                                <h4>
                                    Para comprar <span className="adm-grp__tag">{buyCount} {buyCount === 1 ? "insumo" : "insumos"}</span>
                                </h4>
                                {list.toBuy.map((group) => (
                                    <div key={group.label}>
                                        <p className="adm-grp__sup">{group.label}</p>
                                        <ul className="adm-li-list">{group.items.map((item) => renderLine(item, close, true))}</ul>
                                    </div>
                                ))}
                            </section>
                        ) : null}
                        {list.toPrepare.length > 0 ? (
                            <section className="adm-grp">
                                <h4>
                                    Para preparar <span className="adm-grp__tag is-make">{list.toPrepare.length} {list.toPrepare.length === 1 ? "elaborado" : "elaborados"}</span>
                                </h4>
                                <ul className="adm-li-list">{list.toPrepare.map((item) => renderLine(item, close, false))}</ul>
                            </section>
                        ) : null}
                    </div>
                )
            }
        </FullSheet>
    );
};
