import { HttpError, NetworkError } from "./getHttp";

/**
 * Identificadores de envío para un diálogo abierto: el mismo contenido conserva el suyo, así el API
 * reconoce un reintento y no lo guarda dos veces. Con otro contenido sale uno nuevo.
 */
export const createRequestIds = () => {
    const ids = new Map<string, string>();
    return (content: unknown) => {
        const key = JSON.stringify(content);
        const id = ids.get(key) ?? crypto.randomUUID();
        ids.set(key, id);
        return id;
    };
};

/** Sin respuesta del API pudo guardarse o no: reintentar lo mismo es seguro porque lleva el mismo identificador. */
export const getRetrySafeError = (error: unknown) =>
    error instanceof HttpError && !(error instanceof NetworkError)
        ? error.message
        : "Se cortó la conexión y no sabemos si se guardó. Toca guardar otra vez sin cambiar nada: si ya estaba, no se repite.";
