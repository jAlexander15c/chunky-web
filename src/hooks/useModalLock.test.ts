import { describe, expect, it } from "vitest";
import { getOutsideNodes } from "./useModalLock";
import type { IModalNode } from "./useModalLock";

interface IFakeNode extends IModalNode {
    name: string;
    parentElement: IFakeNode | null;
    children: IFakeNode[];
}

const createNode = (name: string, children: IFakeNode[] = []): IFakeNode => {
    const node: IFakeNode = { name, parentElement: null, children };
    children.forEach((child) => (child.parentElement = node));
    return node;
};

const getNames = (nodes: IFakeNode[]) => nodes.map((node) => node.name).sort();

describe("getOutsideNodes", () => {
    it("marca los hermanos en cada nivel hasta body, sin tocar el camino del modal", () => {
        const modal = createNode("modal", [createNode("campo")]);
        const body = createNode("body", [
            createNode("root", [createNode("gestion", [createNode("tabla"), modal, createNode("barra")]), createNode("pie")]),
            createNode("toaster"),
        ]);

        expect(getNames(getOutsideNodes(modal, body))).toEqual(["barra", "pie", "tabla", "toaster"]);
    });

    it("un modal dentro de otro deja afuera el resto del modal de abajo", () => {
        const sheet = createNode("hoja");
        const panel = createNode("panel", [createNode("formulario"), sheet]);
        const lower = createNode("modal", [panel]);
        const body = createNode("body", [createNode("pagina"), lower]);

        expect(getNames(getOutsideNodes(sheet, body))).toEqual(["formulario", "pagina"]);
    });

    it("sin hermanos no hay nada que marcar", () => {
        const modal = createNode("modal");
        const body = createNode("body", [modal]);

        expect(getOutsideNodes(modal, body)).toEqual([]);
    });
});
