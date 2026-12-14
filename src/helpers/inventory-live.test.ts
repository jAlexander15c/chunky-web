import { expect, test } from "vitest";
import { readInventoryStream } from "./inventory-live";
import { hasSoldOutSelection, type ICartModifier, type IModifier } from "./modifiers";

test("recibe versiones partidas y juntas, sin confundir los latidos con cambios", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
        start: (controller) => {
            for (const part of ["data: abc-", "123\n", "\n: keepalive\n\ndata: def\r\n\r\n", "data: incompleto"])
                controller.enqueue(encoder.encode(part));
            controller.close();
        },
    });
    const ids: string[] = [];
    let pulses = 0;
    await readInventoryStream(stream, (id) => ids.push(id), () => { pulses++; });
    expect(pulses).toBe(4);
    expect(ids).toEqual(["abc-123", "def"]);
});

test("una opción que se agota bloquea la selección hasta quitarla o reponerla", () => {
    const chosen = [{ modifierId: "extras", modifierOptionId: "foam" }] as ICartModifier[];
    const modifiers: IModifier[] = [{ id: "extras", name: "Extras", options: [
        { id: "foam", name: "Cold foam", price: 1, isAvailable: false },
    ] }];
    expect(hasSoldOutSelection(chosen, modifiers)).toBe(true);
    expect(hasSoldOutSelection([], modifiers)).toBe(false);
    modifiers[0].options[0].isAvailable = true;
    expect(hasSoldOutSelection(chosen, modifiers)).toBe(false);
});
