// src/lib/http.ts
export class HttpError extends Error {
    status: number;
    /** Código del API cuando lo manda (ej. PRICE_CHANGED). */
    code?: string;
    total?: number;

    constructor(status: number, message: string, code?: string, total?: number) {
        super(message);
        this.status = status;
        this.code = code;
        this.total = total;
    }
}

export const NETWORK_ERROR_MESSAGE = "Se cortó la conexión y no sabemos si se guardó. Revisa el Wi-Fi y la cuenta o los movimientos antes de repetir. Si no aparecen, vuelve a intentar.";
export const NETWORK_READ_ERROR_MESSAGE = "Sin conexión. Revisa el Wi-Fi e intenta de nuevo.";

/** Solo errores del transporte; las respuestas 4xx/5xx conservan el mensaje del servidor. */
export class NetworkError extends HttpError {
    constructor(method = "POST") {
        super(0, method === "GET" ? NETWORK_READ_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE);
    }
}

/** La web pública muestra su texto propio ante desconexiones y fallos del servidor. */
export const getPublicErrorMessage = (error: unknown, fallback: string) =>
    error instanceof HttpError && error.status >= 400 && error.status < 500 ? error.message : fallback;

const fetchWithNetworkError: typeof fetch = async (input, init) => {
    try {
        return await fetch(input, init);
    } catch (error) {
        if (init?.signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
        throw new NetworkError(init?.method ?? "GET");
    }
};

const readJson = async <T>(response: Response, method = "GET"): Promise<T> => {
    try {
        return await response.json() as T;
    } catch (error) {
        // El transporte también puede cortarse después de recibir los encabezados.
        if (error instanceof TypeError) throw new NetworkError(method);
        throw error;
    }
};

/**
 * Normaliza la URL del API: sin protocolo el navegador la toma como ruta del mismo sitio
 * (ischunkybites.com/chunky-api...), el servidor responde index.html con 200 y no hay datos.
 * localhost usa http, el resto https. Sin "/" final para no duplicarla al unir rutas.
 */
const getApiBaseUrl = (value?: string) => {
    const url = (value || "https://chunky-api-production.up.railway.app").trim().replace(/\/+$/, "");
    if (/^https?:\/\//i.test(url)) return url;
    return /^(localhost|127\.0\.0\.1)(:|$)/.test(url) ? `http://${url}` : `https://${url}`;
};

// chunky-api en Railway (produccion). Para apuntar a otra API usa VITE_API_BASE_URL (ej. http://localhost:3000 en .env.local)
const API_BASE = getApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
if (import.meta.env.DEV) console.info("[api] base:", API_BASE);
// Llave que pide chunky-api en el header x-api-key (VITE_API_KEY en .env.local)
const API_KEY = import.meta.env.VITE_API_KEY as string | undefined;

if (!API_BASE) {
    throw new Error("VITE_API_BASE_URL is not defined");
}

/** URL completa de una ruta del API, para lo que pide el navegador por su cuenta (ej. un <img>). */
export const getApiUrl = (path: string) => `${API_BASE}${path}`;

export const openInventoryStream = (signal: AbortSignal) =>
    fetch(getApiUrl("/inventory/changes"), {
        headers: { Accept: "text/event-stream", ...(API_KEY ? { "x-api-key": API_KEY } : {}) },
        cache: "no-store",
        signal,
    });

const sendJson = async <T>(
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body: unknown,
    options?: { headers?: Record<string, string>; signal?: AbortSignal }
): Promise<T> => {
    const res = await fetchWithNetworkError(`${API_BASE}${path}`, {
        method,
        signal: options?.signal,
        headers: {
            "Content-Type": "application/json",
            ...(API_KEY ? { "x-api-key": API_KEY } : {}),
            ...options?.headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new HttpError(res.status, data?.message || data?.error || res.statusText, data?.code, data?.total);
    }

    // 204 (ej. cerrar sesión) no trae cuerpo
    if (res.status === 204) return undefined as T;
    return readJson<T>(res, method);
};

/** POST JSON a chunky-api. Si falla, el HttpError trae el `message` del API cuando existe. */
export const httpPost = <T>(path: string, body: unknown, options?: { headers?: Record<string, string>; signal?: AbortSignal }) =>
    sendJson<T>("POST", path, body, options);

export const httpPut = <T>(path: string, body: unknown, options?: { headers?: Record<string, string> }) =>
    sendJson<T>("PUT", path, body, options);

export const httpPatch = <T>(path: string, body: unknown, options?: { headers?: Record<string, string> }) =>
    sendJson<T>("PATCH", path, body, options);

export const httpDelete = <T>(path: string, options?: { headers?: Record<string, string> }) =>
    sendJson<T>("DELETE", path, undefined, options);

/**
 * POST JSON que sobrevive al cierre de la pestaña (keepalive). No usa sendBeacon porque el API
 * pide el header x-api-key. No lee la respuesta: es para envios que no deben frenar nada.
 */
export const httpPostKeepalive = (path: string, body: unknown) =>
    fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(API_KEY ? { "x-api-key": API_KEY } : {}),
        },
        body: JSON.stringify(body),
        keepalive: true,
    });

/** POST de un archivo tal cual (ej. la foto de un producto), con su propio Content-Type. */
export const httpPostBinary = async <T>(path: string, file: Blob, options?: { headers?: Record<string, string> }): Promise<T> => {
    const res = await fetchWithNetworkError(`${API_BASE}${path}`, {
        method: "POST",
        headers: {
            "Content-Type": file.type,
            ...(API_KEY ? { "x-api-key": API_KEY } : {}),
            ...options?.headers,
        },
        body: file,
    });

    if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new HttpError(res.status, data?.message || data?.error || res.statusText, data?.code, data?.total);
    }

    return readJson<T>(res, "POST");
};

export async function httpGet<T>(
    path: string,
    options?: {
        signal?: AbortSignal;
        headers?: Record<string, string>;
    }
): Promise<T> {
    const url = `${API_BASE}${path}`;

    const res = await fetchWithNetworkError(url, {
        method: "GET",
        headers: {
            "Content-Type": "application/json",
            ...(API_KEY ? { "x-api-key": API_KEY } : {}),
            ...options?.headers,
        },
        signal: options?.signal,
    });

    // Como en los POST: solo el `message` del API, nunca el cuerpo completo del error
    if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new HttpError(res.status, data?.message || data?.error || res.statusText, data?.code, data?.total);
    }

    // Un 200 con HTML suele ser la URL del API mal configurada (responde la propia web)
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
        console.error(`[api] ${path} respondio ${res.status} sin JSON (${contentType})`);
        throw new HttpError(res.status, "La respuesta del API no es JSON");
    }

    return readJson<T>(res);
}
