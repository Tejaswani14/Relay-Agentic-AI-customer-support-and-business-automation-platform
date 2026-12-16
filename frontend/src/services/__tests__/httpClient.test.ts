import { afterEach, describe, expect, it, vi } from "vitest";
import { getAppDataMode, isMockDataMode } from "../appMode";
import { HttpApiError, RelayHttpClient } from "../httpClient";

function mockJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

describe("appMode configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to live mode and switches to mock only when VITE_DATA_MODE=mock in DEV", () => {
    expect(getAppDataMode()).toBe("live");
    expect(isMockDataMode()).toBe(false);

    vi.stubEnv("VITE_DATA_MODE", "mock");
    expect(getAppDataMode()).toBe("mock");
    expect(isMockDataMode()).toBe(true);
  });
});

describe("RelayHttpClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("includes credentials and attaches in-memory X-CSRF-Token on mutations without storing tokens in browser storage", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          actor_id: "C001",
          csrf_token: "csrf-mem-token-123",
        })
      )
      .mockResolvedValueOnce(mockJsonResponse(201, { conversation_id: "conv-1" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    vi.stubGlobal("fetch", fetchMock);

    const client = new RelayHttpClient();
    const login = await client.request<{ actor_id: string; csrf_token: string }>("/sessions", {
      method: "POST",
      body: { email: "shopper@example.com", password: "pw" },
      allow401: true,
    });
    client.setCsrfToken(login.csrf_token);

    expect(client.getCsrfToken()).toBe("csrf-mem-token-123");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    await client.request("/conversations", {
      method: "POST",
      body: {},
      headers: { "Idempotency-Key": "idem-1" },
    });

    const secondInit = fetchMock.mock.calls[1]?.[1] as RequestInit;
    const secondHeaders = secondInit.headers as Record<string, string>;
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/conversations");
    expect(secondInit.credentials).toBe("include");
    expect(secondHeaders["X-CSRF-Token"]).toBe("csrf-mem-token-123");
    expect(secondHeaders["Idempotency-Key"]).toBe("idem-1");

    const delResult = await client.request<void>("/sessions/current", { method: "DELETE" });
    expect(delResult).toBeUndefined();
    const thirdHeaders = (fetchMock.mock.calls[2]?.[1] as RequestInit).headers as Record<
      string,
      string
    >;
    expect(thirdHeaders["X-CSRF-Token"]).toBe("csrf-mem-token-123");
  });

  it("normalizes error payloads, preserves requestId, and fires onUnauthorized on 401", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      mockJsonResponse(
        401,
        {
          code: "UNAUTHENTICATED",
          message: "Your session has expired.",
          retryable: false,
          request_id: "req-expired-9",
        },
        { "X-Request-ID": "req-expired-9" }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new RelayHttpClient();
    client.setCsrfToken("stale-csrf");
    const unauthorizedSpy = vi.fn();
    client.onUnauthorized(unauthorizedSpy);

    await expect(client.request("/session")).rejects.toMatchObject({
      name: "HttpApiError",
      status: 401,
      code: "UNAUTHENTICATED",
      message: "Your session has expired.",
      requestId: "req-expired-9",
      retryable: false,
    });

    expect(unauthorizedSpy).toHaveBeenCalledTimes(1);
    expect(client.getCsrfToken()).toBeNull();
  });

  it("handles 409 conflicts, 429 rate limits, and 503 unavailability cleanly", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        mockJsonResponse(409, {
          code: "IDEMPOTENCY_CONFLICT",
          message: "Client message ID reused with modified text.",
          retryable: false,
          request_id: "req-409",
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(429, {
          code: "RATE_LIMITED",
          message: "Too many messages. Wait before retrying.",
          retryable: true,
          request_id: "req-429",
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(503, {
          code: "SERVICE_UNAVAILABLE",
          message: "Database unavailable.",
          retryable: true,
          request_id: "req-503",
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const client = new RelayHttpClient();

    await expect(
      client.request("/conversations/conv-1/messages", { method: "POST", body: {} })
    ).rejects.toBeInstanceOf(HttpApiError);
    await expect(
      client.request("/conversations/conv-1/messages", { method: "POST", body: {} })
    ).rejects.toMatchObject({
      status: 429,
      retryable: true,
    });
    await expect(client.request("/orders/ORD-1042")).rejects.toMatchObject({
      status: 503,
      retryable: true,
    });
  });

  it("aborts cleanly on timeout", async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new RelayHttpClient();
    await expect(client.request("/orders/ORD-1042", { timeoutMs: 25 })).rejects.toMatchObject({
      status: 503,
      code: "TIMEOUT",
      retryable: true,
    });
  });
});
