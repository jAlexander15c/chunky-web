import { describe, expect, test } from "vitest";

import { CENTERED_PHOTO_FRAME, getPhotoFrameSource } from "./admin";

describe("getPhotoFrameSource", () => {
    test("centrado toma el cuadrado más grande del medio", () => {
        const source = getPhotoFrameSource(4000, 3000, 1320, 1320, CENTERED_PHOTO_FRAME);
        expect(source.sourceX).toBeCloseTo(500);
        expect(source.sourceY).toBeCloseTo(0);
        expect(source.sourceWidth).toBeCloseTo(3000);
        expect(source.sourceHeight).toBeCloseTo(3000);
    });

    test("x en 0 y en 1 pegan el recorte a cada borde", () => {
        expect(getPhotoFrameSource(4000, 3000, 1, 1, { x: 0, y: 0.5, zoom: 1 }).sourceX).toBe(0);
        expect(getPhotoFrameSource(4000, 3000, 1, 1, { x: 1, y: 0.5, zoom: 1 }).sourceX).toBe(1000);
    });

    test("el zoom achica el recorte y deja espacio para moverlo en los dos ejes", () => {
        const source = getPhotoFrameSource(4000, 3000, 1, 1, { x: 0, y: 1, zoom: 2 });
        expect(source.sourceWidth).toBe(1500);
        expect(source.sourceHeight).toBe(1500);
        expect(source.sourceX).toBe(0);
        expect(source.sourceY).toBe(1500);
    });

    test("un zoom menor que 1 se trata como 1: el recorte nunca se sale de la foto", () => {
        expect(getPhotoFrameSource(1000, 1000, 1, 1, { x: 0.5, y: 0.5, zoom: 0.5 }).sourceWidth).toBe(1000);
    });
});
