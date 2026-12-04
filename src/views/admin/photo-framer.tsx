import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { CENTERED_PHOTO_FRAME, MAX_PHOTO_ZOOM, getPhotoFrameSource } from "@/helpers";
import type { IPhotoFrame } from "@/helpers";

/** Ancho entre alto de la foto en la tarjeta del menú en el teléfono (~318×220). */
const MENU_CARD_PHOTO_RATIO = 1.45;

/** Cuánto mueve cada flecha del teclado (de 0 a 1). */
const KEY_STEP = 0.05;

interface IPhotoFramerProps {
    src: string;
    frame: IPhotoFrame;
    onChange: (frame: IPhotoFrame) => void;
    /** Marca la franja que se ve en la tarjeta del menú (solo productos). */
    showCardBand?: boolean;
}

interface IDragStart {
    pointerId: number;
    clientX: number;
    clientY: number;
    frame: IPhotoFrame;
}

const clampUnit = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Cuadro para encuadrar una foto recién elegida antes de subirla: se arrastra para moverla y la barra la acerca.
 * Lo que se ve dentro del cuadro es exactamente lo que se recorta (usa la misma cuenta que cropMenuImage).
 */
export const PhotoFramer = ({ src, frame, onChange, showCardBand = false }: IPhotoFramerProps) => {
    const [size, setSize] = useState<{ width: number; height: number } | null>(null);
    const boxRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<IDragStart | null>(null);

    const source = size ? getPhotoFrameSource(size.width, size.height, 1, 1, frame) : null;

    /** Mueve el recorte a partir del encuadre de inicio, en píxeles de la pantalla. */
    const moveFrom = (start: IPhotoFrame, deltaX: number, deltaY: number) => {
        const box = boxRef.current;
        if (!size || !box || box.clientWidth === 0) return;

        const from = getPhotoFrameSource(size.width, size.height, 1, 1, start);
        // Pixeles de la foto que ocupa cada pixel del cuadro; arrastrar a la derecha muestra lo que está a la izquierda
        const photoPerScreen = from.sourceWidth / box.clientWidth;
        const roomX = size.width - from.sourceWidth;
        const roomY = size.height - from.sourceHeight;

        onChange({
            ...start,
            x: roomX > 0 ? clampUnit((from.sourceX - deltaX * photoPerScreen) / roomX) : start.x,
            y: roomY > 0 ? clampUnit((from.sourceY - deltaY * photoPerScreen) / roomY) : start.y,
        });
    };

    const startDrag = (event: PointerEvent<HTMLDivElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, frame };
    };

    const drag = (event: PointerEvent<HTMLDivElement>) => {
        const start = dragRef.current;
        if (!start || start.pointerId !== event.pointerId) return;
        moveFrom(start.frame, event.clientX - start.clientX, event.clientY - start.clientY);
    };

    const endDrag = () => {
        dragRef.current = null;
    };

    // Las flechas mueven la foto en el mismo sentido que arrastrarla
    const moveWithKeys = (event: KeyboardEvent<HTMLDivElement>) => {
        const steps: Record<string, [number, number]> = {
            ArrowLeft: [KEY_STEP, 0],
            ArrowRight: [-KEY_STEP, 0],
            ArrowUp: [0, KEY_STEP],
            ArrowDown: [0, -KEY_STEP],
        };
        const step = steps[event.key];
        if (!step) return;
        event.preventDefault();
        onChange({ ...frame, x: clampUnit(frame.x + step[0]), y: clampUnit(frame.y + step[1]) });
    };

    const isCentered = frame.x === 0.5 && frame.y === 0.5 && frame.zoom === 1;

    return (
        <div className="adm-framer">
            <div
                ref={boxRef}
                className="adm-framer__box"
                role="application"
                tabIndex={0}
                aria-label="Encuadre de la foto. Arrástrala o usa las flechas para moverla."
                onPointerDown={startDrag}
                onPointerMove={drag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={moveWithKeys}
            >
                <img
                    className="adm-framer__img"
                    src={src}
                    alt=""
                    draggable={false}
                    onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
                    style={
                        size && source
                            ? {
                                  width: `${(size.width / source.sourceWidth) * 100}%`,
                                  height: `${(size.height / source.sourceHeight) * 100}%`,
                                  left: `${(-source.sourceX / source.sourceWidth) * 100}%`,
                                  top: `${(-source.sourceY / source.sourceHeight) * 100}%`,
                              }
                            : { visibility: "hidden" }
                    }
                />
                {showCardBand ? (
                    <span className="adm-framer__band" style={{ height: `${100 / MENU_CARD_PHOTO_RATIO}%` }} aria-hidden />
                ) : null}
            </div>

            <div className="adm-framer__tools">
                <label className="adm-framer__zoom">
                    <span>Zoom</span>
                    <input
                        id="photo-framer-zoom"
                        type="range"
                        min={1}
                        max={MAX_PHOTO_ZOOM}
                        step={0.05}
                        value={frame.zoom}
                        onChange={(event) => onChange({ ...frame, zoom: Number(event.target.value) })}
                    />
                </label>
                <button type="button" className="adm-framer__reset" disabled={isCentered} onClick={() => onChange(CENTERED_PHOTO_FRAME)}>
                    Centrar
                </button>
            </div>

            <p className="adm-note">
                {showCardBand
                    ? "Arrastra la foto para encuadrarla. La franja clara es lo que se ve en la tarjeta del menú desde el teléfono."
                    : "Arrastra la foto para encuadrarla: se sube tal como queda en el cuadro."}
            </p>
        </div>
    );
};
