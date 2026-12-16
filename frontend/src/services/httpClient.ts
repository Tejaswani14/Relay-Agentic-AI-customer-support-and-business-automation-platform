import type { ApiErrorPayload } from "./apiContracts";

const DEFAULT_TIMEOUT_MS = 15000;

export class HttpApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    retryable = false,
    requestId?: string
  ) {
    super(message);
    this.name = "HttpApiError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.requestId = requestId;
  }
}

export interface HttpRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  allow401?: boolean;
}

/**
 * Centralized Relay HTTP API client over relative /api/v1 paths:
 * - Sends HttpOnly session cookies via credentials: "include"
 * - Retains CSRF token in memory only (never localStorage/sessionStorage)
 * - Attaches X-CSRF-Token automatically on state-changing requests
 * - Normalizes backend error envelopes and preserves request IDs
 */
export class RelayHttpClient {
  private csrfToken: string | null = null;
  private unauthorizedHandlers = new Set<() => void>();

  setCsrfToken(token: string | null): void {
    this.csrfToken = token;
  }

  getCsrfToken(): string | null {
    return this.csrfToken;
  }

  onUnauthorized(handler: () => void): () => void {
    this.unauthorizedHandlers.add(handler);
    return () => {
      this.unauthorizedHandlers.delete(handler);
    };
  }

  private notifyUnauthorized(): void {
    this.csrfToken = null;
    for (const handler of this.unauthorizedHandlers) {
      handler();
    }
  }

  async request<T>(path: string, options: HttpRequestOptions = {}): Promise<T> {
    const method = options.method ?? "GET";
    const isWrite = method !== "GET";
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        controller.abort();
      } else {
        options.signal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(options.headers ?? {}),
    };

    let serializedBody: BodyInit | undefined;
    if (options.body instanceof FormData) {
      serializedBody = options.body;
    } else if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(options.body);
    }

    if (isWrite && this.csrfToken) {
      headers["X-CSRF-Token"] = this.csrfToken;
    }

    try {
      const response = await fetch(`/api/v1${path}`, {
        method,
        credentials: "include",
        headers,
        body: serializedBody,
        signal: controller.signal,
      });

      const headerReqId = response.headers.get("X-Request-ID") ?? undefined;

      if (response.status === 204) {
        return undefined as T;
      }

      const rawText = await response.text();
      let parsed: unknown = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = null;
        }
      }

      if (!response.ok) {
        const errPayload = parsed as Partial<ApiErrorPayload> | null;
        const code = errPayload?.code ?? `HTTP_${response.status}`;
        const message =
          errPayload?.message ??
          (response.status === 503
            ? "Service temporarily unavailable. Please retry in a moment."
            : response.status === 401
              ? "Your session is inactive or expired. Please sign in again."
              : "Request failed. Please try again.");
        const retryable = Boolean(errPayload?.retryable ?? response.status >= 500);
        const requestId = errPayload?.request_id ?? headerReqId;

        if (response.status === 401 && !options.allow401) {
          this.notifyUnauthorized();
        }
        throw new HttpApiError(response.status, code, message, retryable, requestId);
      }

      return parsed as T;
    } catch (err) {
      if (err instanceof HttpApiError) {
        throw err;
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        if (timedOut) {
          throw new HttpApiError(503, "TIMEOUT", "The request timed out. Please try again.", true);
        }
        throw err;
      }
      throw new HttpApiError(
        503,
        "NETWORK_ERROR",
        "Could not reach the Relay backend server. Check that FastAPI is running on port 8000.",
        true
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (options.signal) {
        options.signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }
}

export const relayHttpClient = new RelayHttpClient();
