import {
  API_BASE_PATH,
  API_CSRF_HEADER,
  API_CSRF_HEADER_VALUE,
  API_LOCALE_HEADER,
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  type ApiErrorBody,
  type ApiErrorResponse,
  type AppLocale,
} from "@contracts/api";

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;
let currentRequestLocale: AppLocale = DEFAULT_LOCALE;
let authSessionGeneration = 0;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export function advanceAuthSessionGeneration(): number {
  authSessionGeneration += 1;
  return authSessionGeneration;
}

export function setRequestLocale(locale: AppLocale): void {
  currentRequestLocale = (SUPPORTED_LOCALES as readonly string[]).includes(locale)
    ? locale
    : DEFAULT_LOCALE;
}

export function getRequestLocale(): AppLocale {
  return currentRequestLocale;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  /** Skip triggering the global auth-expired callback on 401 (used for login/register/me). */
  skipAuthExpired?: boolean;
}

/**
 * Signed minutes EAST of UTC (e.g., +480 for UTC+8 = -new Date().getTimezoneOffset()),
 * clamped to [-840, 840] per spec C5.
 */
export function getTzOffsetMinutes(): number {
  const raw = -new Date().getTimezoneOffset();
  const clamped = Math.max(-840, Math.min(840, raw));
  return clamped === 0 ? 0 : clamped;
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>,
): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const base = `${API_BASE_PATH}${normalized}`;
  if (!query) return base;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" && typeof candidate.message === "string"
  );
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException || err instanceof Error) &&
    err.name === "AbortError"
  );
}

export function apiRequest(path: string, options: RequestOptions & { responseType: "blob" }): Promise<Blob>;
export function apiRequest<T>(path: string, options?: RequestOptions): Promise<T>;
export async function apiRequest<T>(
  path: string,
  options: RequestOptions & { responseType?: "blob" } = {},
): Promise<T | Blob> {
  const requestSessionGen = authSessionGeneration;
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: options.responseType === "blob" ? "application/octet-stream, application/json" : "application/json",
    [API_LOCALE_HEADER]: currentRequestLocale,
  };

  if (MUTATING_METHODS.has(method)) {
    headers[API_CSRF_HEADER] = API_CSRF_HEADER_VALUE;
  }

  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      headers,
      body,
      credentials: "include",
      signal: options.signal,
    });
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      currentRequestLocale === "zh-CN"
        ? "无法连接到服务器，请检查网络后重试。"
        : "Unable to reach the server. Check your connection and try again.",
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  if (response.ok && options.responseType === "blob") {
    return response.blob();
  }

  const contentType = response.headers.get("content-type") ?? "";
  let parsed: unknown = null;
  if (contentType.includes("application/json")) {
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
  } else {
    try {
      const text = await response.text();
      if (text) {
        parsed = JSON.parse(text);
      }
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (
      response.status === 401 &&
      !options.skipAuthExpired &&
      requestSessionGen === authSessionGeneration
    ) {
      unauthorizedHandler?.();
    }

    const errorPayload = parsed as Partial<ApiErrorResponse> | null;
    if (errorPayload && isApiErrorBody(errorPayload.error)) {
      throw new ApiError(
        response.status,
        errorPayload.error.code,
        errorPayload.error.message,
        errorPayload.error.details,
      );
    }

    const fallbackMessage =
      currentRequestLocale === "zh-CN"
        ? `请求失败（状态码 ${response.status}）`
        : response.statusText
          ? `${response.statusText} (${response.status})`
          : `Request failed (${response.status})`;

    throw new ApiError(
      response.status,
      `HTTP_${response.status}`,
      fallbackMessage,
    );
  }

  return parsed as T;
}

export function getErrorMessage(err: unknown, fallback?: string): string {
  const effectiveFallback =
    fallback ??
    (currentRequestLocale === "zh-CN"
      ? "操作失败，请稍后重试。"
      : "Something went wrong. Please try again.");

  if (err instanceof ApiError) {
    if (err.details) {
      const firstFieldErrors = Object.values(err.details).find(
        (list) => Array.isArray(list) && list.length > 0,
      );
      if (firstFieldErrors && firstFieldErrors[0]) {
        return firstFieldErrors[0];
      }
    }
    return err.message || effectiveFallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return effectiveFallback;
}
