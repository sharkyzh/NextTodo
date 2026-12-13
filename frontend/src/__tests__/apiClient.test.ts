import { afterEach, describe, expect, it, vi } from "vitest";
import {
  API_CSRF_HEADER,
  API_CSRF_HEADER_VALUE,
} from "@contracts/api";
import {
  ApiError,
  apiRequest,
  isAbortError,
  setUnauthorizedHandler,
} from "@/api/client";
import { api } from "@/api/endpoints";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("apiRequest and API endpoints", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setUnauthorizedHandler(null);
  });

  it("sends credentials: include and attaches X-Requested-With: NextTodo on mutations only", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ items: [] }))
      .mockResolvedValueOnce(jsonResponse({ id: "t1" }, 201))
      .mockResolvedValueOnce(jsonResponse({ task: { id: "t1" }, spawnedRecurringTask: null }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await apiRequest("/workspaces");
    await apiRequest("/workspaces/w1/tasks", {
      method: "POST",
      body: { title: "Ship v1" },
    });
    await apiRequest("/workspaces/w1/tasks/t1", {
      method: "PATCH",
      body: { dueAt: null },
    });
    await apiRequest("/workspaces/w1/tasks/t1", { method: "DELETE" });

    // GET: credentials include, NO CSRF header
    const [, getInit] = fetchMock.mock.calls[0];
    expect(getInit?.credentials).toBe("include");
    expect((getInit?.headers as Record<string, string>)[API_CSRF_HEADER]).toBeUndefined();

    // POST / PATCH / DELETE: credentials include + CSRF header
    for (const idx of [1, 2, 3]) {
      const [, init] = fetchMock.mock.calls[idx];
      expect(init?.credentials).toBe("include");
      expect((init?.headers as Record<string, string>)[API_CSRF_HEADER]).toBe(
        API_CSRF_HEADER_VALUE,
      );
    }

    // PATCH body preserves explicit null and omits untouched keys
    const [, patchInit] = fetchMock.mock.calls[2];
    expect(patchInit?.body).toBe(JSON.stringify({ dueAt: null }));
  });

  it("parses standard ApiError payload with code, message, and details", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "LAST_ADMIN_CONFLICT",
            message: "Cannot demote the last admin of this workspace.",
            details: { role: ["At least one admin is required."] },
          },
        },
        409,
      ),
    );

    try {
      await api.members.updateRole("w1", "u1", { role: "member" });
      expect.unreachable("Should have thrown ApiError");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.status).toBe(409);
      expect(apiErr.code).toBe("LAST_ADMIN_CONFLICT");
      expect(apiErr.message).toBe(
        "Cannot demote the last admin of this workspace.",
      );
      expect(apiErr.details).toEqual({
        role: ["At least one admin is required."],
      });
    }
  });

  it("triggers unauthorized handler on 401 for authenticated requests but skips when skipAuthExpired is set", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "INVALID_CREDENTIALS", message: "Wrong password" } },
          401,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "UNAUTHORIZED", message: "Token expired" } },
          401,
        ),
      );

    await expect(
      api.auth.login({ email: "a@b.com", password: "Password123!" }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).not.toHaveBeenCalled();

    await expect(api.workspaces.list()).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("passes timezone, completion filters and the requested result limit on task queries", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ items: [] }));

    await api.tasks.list("w-123", {
      view: "today",
      includeCompleted: true,
      limit: 8,
      priority: "high",
    });

    const [url] = fetchMock.mock.calls[0];
    const parsed = new URL(String(url), "http://localhost:15173");
    expect(parsed.pathname).toBe("/api/workspaces/w-123/tasks");
    expect(parsed.searchParams.get("view")).toBe("today");
    expect(parsed.searchParams.get("includeCompleted")).toBe("true");
    expect(parsed.searchParams.get("limit")).toBe("8");
    expect(parsed.searchParams.get("priority")).toBe("high");
    expect(parsed.searchParams.get("tzOffsetMinutes")).toMatch(/^-?\d+$/);
  });

  it("rethrows both DOMException and Error AbortErrors without wrapping as NETWORK_ERROR", async () => {
    const domAbort = new DOMException("The operation was aborted.", "AbortError");
    const errAbort = Object.assign(new Error("Aborted across realm"), {
      name: "AbortError",
    });

    expect(isAbortError(domAbort)).toBe(true);
    expect(isAbortError(errAbort)).toBe(true);
    expect(isAbortError(new Error("Other"))).toBe(false);

    vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(domAbort)
      .mockRejectedValueOnce(errAbort);

    await expect(apiRequest("/workspaces")).rejects.toBe(domAbort);
    await expect(apiRequest("/workspaces")).rejects.toBe(errAbort);
  });
});
