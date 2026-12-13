import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  API_CSRF_HEADER,
  API_CSRF_HEADER_VALUE,
  API_LOCALE_HEADER,
  DEFAULT_LOCALE,
  type AuthResponse,
} from "@contracts/api";
import { I18nProvider } from "@/lib/i18n";
import { THEME_PALETTE_STORAGE_KEY, ThemeProvider } from "@/lib/theme";
import { AuthView } from "@/components/auth/AuthView";

const MOCK_AUTH_RESPONSE: AuthResponse = {
  user: {
    id: "u-alex",
    email: "alex@nexttodo.dev",
    displayName: "Alex Rivera",
    avatarColor: "#4F46E5",
    locale: "zh-CN",
    themeMode: "system",
    themePalette: "indigo",
    liquidGlassEnabled: false,
    taskDetailsPlacement: "center",
    taskDetailsWidth: "wide",
    listDensity: "comfortable",
    defaultView: "today",
    createdAt: "2026-01-01T00:00:00Z",
  },
  workspaces: [
    {
      id: "w-1",
      name: "NextTodo Team",
      inviteCode: "NEXTTODO99",
      role: "admin",
      memberCount: 2,
      createdAt: "2026-01-01T00:00:00Z",
    },
  ],
};

describe("AuthView", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("supports T1 demo quick-fill and submits login with CSRF header", async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(MOCK_AUTH_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={onAuthenticated} />
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(screen.getByRole("button", { name: /^陈宇（管理员）/ }));

    expect(screen.getByLabelText(/^邮箱$/i)).toHaveValue("alex@nexttodo.dev");
    expect(screen.getByLabelText(/^密码$/i)).toHaveValue("Password123!");

    await user.click(screen.getByRole("button", { name: /^登录$/i }));

    await waitFor(() => {
      expect(onAuthenticated).toHaveBeenCalledWith(MOCK_AUTH_RESPONSE);
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/auth/login");
    expect(init?.credentials).toBe("include");
    expect((init?.headers as Record<string, string>)[API_CSRF_HEADER]).toBe(
      API_CSRF_HEADER_VALUE,
    );
    expect((init?.headers as Record<string, string>)[API_LOCALE_HEADER]).toBe(
      DEFAULT_LOCALE,
    );
  });

  it("shows validation error when password is shorter than 8 characters", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.type(screen.getByLabelText(/^邮箱$/i), "maya@nexttodo.dev");
    await user.type(screen.getByLabelText(/^密码$/i), "short");
    await user.click(screen.getByRole("button", { name: /^登录$/i }));

    expect(
      screen.getByText(/密码长度至少需要 8 位字符/i),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reveals passwords on demand and masks them again when switching forms", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected request"));
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );

    const password = screen.getByLabelText("密码");
    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveAttribute("autocomplete", "current-password");
    await user.type(screen.getByLabelText("邮箱"), "user@example.com");
    await user.type(password, "test-only");
    await user.click(screen.getByRole("button", { name: "显示密码" }));
    expect(password).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "隐藏密码" }));
    expect(password).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "显示密码" }));
    await user.click(screen.getByRole("button", { name: "注册账号" }));
    const newPassword = screen.getByLabelText("密码");
    expect(newPassword).toHaveAttribute("type", "password");
    expect(newPassword).toHaveAttribute("autocomplete", "new-password");
    expect(newPassword).toHaveValue("test-only");
    expect(screen.getByLabelText("邮箱")).toHaveValue("user@example.com");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the stored color theme and persists a different selection before login", async () => {
    window.localStorage.setItem(THEME_PALETTE_STORAGE_KEY, "amber");
    const user = userEvent.setup();
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );

    const palette = screen.getByRole("combobox", { name: "主题配色" });
    expect(palette).toHaveTextContent("琥珀");
    await user.click(palette);
    await user.click(screen.getByRole("option", { name: "松石" }));
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "teal");
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe("teal");
  });

  it("hides T1 local demo quick-fill UI when import.meta.env.DEV is false", () => {
    vi.stubEnv("DEV", false);

    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(screen.queryByText(/本地演示快捷填入/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^陈宇（管理员）/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^林雅（成员）/ }),
    ).not.toBeInTheDocument();
  });
});
