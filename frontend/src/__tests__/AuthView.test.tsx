import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  API_CSRF_HEADER,
  API_CSRF_HEADER_VALUE,
  API_LOCALE_HEADER,
  DEFAULT_LOCALE,
  type AuthResponse,
  type McpOAuthPreview,
} from "@contracts/api";
import { I18nProvider } from "@/lib/i18n";
import { THEME_PALETTE_STORAGE_KEY, ThemeProvider } from "@/lib/theme";
import { AuthView } from "@/components/auth/AuthView";
import { api } from "@/api/endpoints";
import { ApiError } from "@/api/client";
import App from "@/App";

vi.mock("@/components/workspace/WorkspaceShell", () => ({
  WorkspaceShell: ({ activeWorkspace }: { activeWorkspace: { name: string } }) => <h1>{activeWorkspace.name}</h1>,
}));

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

describe("Team invitation links", () => {
  const preview = { name: "Design", canRegister: true, reviewRequired: false, memberWorkspaceId: null };
  const team = { ...MOCK_AUTH_RESPONSE.workspaces[0], id: "w-design", name: preview.name, inviteCode: null, role: "member" as const };

  beforeEach(() => {
    window.history.replaceState(null, "", "/#/invite/NEXTTEAM01");
    vi.spyOn(api.auth, "me").mockRejectedValue(new Error("Signed out"));
    vi.spyOn(api.auth, "config").mockResolvedValue({ registrationMode: "open" });
    vi.spyOn(api.workspaces, "previewInvite").mockResolvedValue(preview);
    vi.spyOn(api.workspaces, "join").mockResolvedValue(team);
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  });

  it.each([false, true])("registers using the invitation without a second join, review=%s", async (reviewRequired) => {
    const user = userEvent.setup();
    vi.mocked(api.workspaces.previewInvite).mockResolvedValue({ ...preview, reviewRequired });
    vi.mocked(api.auth.config).mockResolvedValue({ registrationMode: "open", reviewRequired: true });
    const register = vi.spyOn(api.auth, "register").mockResolvedValue(
      reviewRequired ? { pending: true } : { ...MOCK_AUTH_RESPONSE, workspaces: [team] },
    );
    render(<App />);
    expect(await screen.findByText("邀请你加入「Design」")).toBeVisible();
    expect(window.location.hash).toBe("");
    expect(screen.queryByLabelText("团队邀请码")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("显示名称"), "New");
    await user.type(screen.getByLabelText("用户名"), "new-user");
    await user.type(screen.getByLabelText("邮箱"), "new@example.test");
    await user.type(screen.getByLabelText("密码"), "fixture-only");
    await user.click(screen.getByRole("button", { name: reviewRequired ? "提交注册申请" : "注册并加入团队" }));
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ inviteCode: "NEXTTEAM01" }));
    if (reviewRequired) {
      expect(await screen.findByText(/注册申请已提交/)).toBeVisible();
      expect(screen.queryByText("邀请你加入「Design」")).not.toBeInTheDocument();
    } else {
      expect(await screen.findByRole("heading", { name: "Design" })).toBeVisible();
    }
    expect(api.workspaces.join).not.toHaveBeenCalled();
  });

  it("keeps the invitation through login and waits for confirmation before switching teams", async () => {
    const user = userEvent.setup();
    vi.spyOn(api.auth, "login").mockResolvedValue(MOCK_AUTH_RESPONSE);
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "返回登录" }));
    await user.type(screen.getByLabelText("邮箱或用户名"), "alex");
    await user.type(screen.getByLabelText("密码"), "fixture-only");
    await user.click(screen.getByRole("button", { name: "登录" }));
    const join = await screen.findByRole("button", { name: "加入团队" });
    expect(api.workspaces.join).not.toHaveBeenCalled();
    await user.click(join);
    expect(api.workspaces.join).toHaveBeenCalledWith({ inviteCode: "NEXTTEAM01" });
    expect(await screen.findByRole("heading", { name: "Design" })).toBeVisible();
  });

  it("keeps login available when invited registration is disabled and allows declining the invite", async () => {
    const user = userEvent.setup();
    vi.mocked(api.workspaces.previewInvite).mockResolvedValue({ ...preview, canRegister: false });
    vi.spyOn(api.auth, "login").mockResolvedValue(MOCK_AUTH_RESPONSE);
    render(<App />);
    expect(await screen.findByText(/此邀请暂不支持注册/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "注册账号" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("邮箱或用户名"), "alex");
    await user.type(screen.getByLabelText("密码"), "test-only");
    await user.click(screen.getByRole("button", { name: "登录" }));
    await user.click(await screen.findByRole("button", { name: "取消" }));
    expect(await screen.findByRole("heading", { name: "NextTodo Team" })).toBeVisible();
    expect(api.workspaces.join).not.toHaveBeenCalled();
  });

  it("selects an existing membership without joining again", async () => {
    vi.mocked(api.auth.me).mockResolvedValue({ ...MOCK_AUTH_RESPONSE, workspaces: [...MOCK_AUTH_RESPONSE.workspaces, team] });
    vi.mocked(api.workspaces.previewInvite).mockResolvedValue({ ...preview, memberWorkspaceId: team.id });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Design" })).toBeVisible();
    expect(api.workspaces.join).not.toHaveBeenCalled();
  });

  it("discards a late preview when another link replaces it and prevents invalid registration", async () => {
    let resolveFirst!: (value: typeof preview) => void;
    const first = new Promise<typeof preview>((resolve) => { resolveFirst = resolve; });
    vi.mocked(api.workspaces.previewInvite).mockReturnValueOnce(first)
      .mockRejectedValueOnce(new ApiError(404, "INVALID_INVITE_CODE", "Expired"));
    render(<App />);
    await waitFor(() => expect(api.workspaces.previewInvite).toHaveBeenCalledOnce());
    act(() => {
      window.history.pushState(null, "", "/#/invite/NEXTTEAM02");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("邀请链接无效");
    await act(async () => resolveFirst(preview));
    expect(screen.queryByText("邀请你加入「Design」")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("邮箱")).not.toBeInTheDocument();
  });
});

describe("MCP OAuth authorization", () => {
  const preview: McpOAuthPreview = {
    userId: MOCK_AUTH_RESPONSE.user.id, ticket: "ticket", clientName: "Test client",
    redirectUri: "http://127.0.0.1:6789/callback", refreshEnabled: true, scopes: ["tasks:read", "tasks:create"],
  };

  beforeEach(() => {
    window.history.replaceState(null, "", "/mcp/authorize#request=first");
    vi.spyOn(api.auth, "me").mockResolvedValue(MOCK_AUTH_RESPONSE);
    vi.spyOn(api.mcpOAuth, "preview").mockResolvedValue(preview);
    vi.spyOn(api.mcpOAuth, "decide").mockRejectedValue(new Error("Expired"));
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  });

  it("keeps the request through login and sends only explicitly approved permissions", async () => {
    const user = userEvent.setup();
    vi.mocked(api.auth.me).mockRejectedValue(new Error("Signed out"));
    vi.spyOn(api.auth, "config").mockResolvedValue({ registrationMode: "open" });
    vi.spyOn(api.auth, "login").mockResolvedValue(MOCK_AUTH_RESPONSE);
    render(<App />);
    await user.type(await screen.findByLabelText("邮箱或用户名"), "alex");
    await user.type(screen.getByLabelText("密码"), "fixture-only");
    expect(api.mcpOAuth.preview).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "登录" }));
    expect(await screen.findByText(preview.redirectUri)).toBeVisible();
    expect(api.mcpOAuth.preview).toHaveBeenCalledWith("first", expect.any(AbortSignal));
    expect(screen.getByText(MOCK_AUTH_RESPONSE.user.email)).toBeVisible();
    expect(screen.getByText(preview.clientName)).toBeVisible();
    expect(screen.getByText(/30 天内自动续期/)).toBeVisible();
    expect(screen.queryByLabelText("修改任务")).toBeNull();
    expect(screen.getByLabelText("读取任务、项目和标签")).toBeDisabled();
    const write = screen.getByLabelText("创建任务");
    const allow = screen.getByRole("button", { name: "允许访问" });
    expect(write).not.toBeChecked();
    expect(allow).toBeDisabled();
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "NextTodo Team" }));
    await user.click(screen.getByLabelText(/我同意/));
    expect(allow).toBeEnabled();
    await user.click(write);
    expect(allow).toBeDisabled();
    await user.click(screen.getByLabelText(/我同意/));
    await user.click(allow);
    expect(api.mcpOAuth.decide).toHaveBeenCalledWith({
      ticket: "ticket", approve: true, workspaceId: "w-1", scopes: ["tasks:read", "tasks:create"], consent: true,
    }, expect.any(AbortSignal));
    expect(await screen.findByRole("alert")).toHaveTextContent("Expired");
  });

  it("can deny without a workspace and rejects a redirect to a different client", async () => {
    const user = userEvent.setup();
    vi.mocked(api.auth.me).mockResolvedValue({ ...MOCK_AUTH_RESPONSE, workspaces: [] });
    vi.mocked(api.mcpOAuth.preview).mockResolvedValue({ ...preview, refreshEnabled: false });
    vi.mocked(api.mcpOAuth.decide).mockResolvedValue({ redirectUri: "https://unexpected.example/callback" });
    render(<App />);
    expect(await screen.findByText(/授权有效期为 1 小时/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "拒绝" }));
    expect(api.mcpOAuth.decide).toHaveBeenCalledWith({ ticket: "ticket", approve: false }, expect.any(AbortSignal));
    expect(await screen.findByText(/无法确认此授权请求/)).toBeVisible();
  });

  it("discards superseded requests and refuses a ticket for a different account", async () => {
    let resolveFirst!: (value: McpOAuthPreview) => void;
    vi.mocked(api.mcpOAuth.preview).mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ ...preview, userId: "other-user" });
    render(<App />);
    await waitFor(() => expect(api.mcpOAuth.preview).toHaveBeenCalledOnce());
    act(() => {
      window.history.pushState(null, "", "/mcp/authorize#request=second");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/无法确认此授权请求/);
    await act(async () => resolveFirst(preview));
    expect(screen.queryByText(preview.clientName)).toBeNull();
    expect(screen.queryByRole("button", { name: "允许访问" })).toBeNull();
  });
});

describe("AuthView", () => {
  beforeEach(() => {
    vi.spyOn(api.auth, "config").mockResolvedValue({ registrationMode: "open" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(["disabled", "unavailable"])("hides registration but allows login when registration is %s", async (mode) => {
    if (mode === "disabled") {
      vi.mocked(api.auth.config).mockResolvedValue({ registrationMode: "disabled" });
    } else {
      vi.mocked(api.auth.config).mockRejectedValue(new Error("Offline"));
    }
    const user = userEvent.setup();
    const login = vi.spyOn(api.auth, "login").mockResolvedValue(MOCK_AUTH_RESPONSE);
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    await user.click(screen.getByRole("button", { name: /^陈宇（管理员）/ }));
    expect(screen.queryByRole("button", { name: "注册账号" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "登录" }));
    expect(login).toHaveBeenCalledOnce();
  });

  it("accepts ordinary usernames and admin for login but still requires email for registration", async () => {
    const user = userEvent.setup();
    const login = vi.spyOn(api.auth, "login").mockResolvedValue(MOCK_AUTH_RESPONSE);
    const register = vi.spyOn(api.auth, "register").mockResolvedValue(MOCK_AUTH_RESPONSE);
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    const identifier = screen.getByLabelText("邮箱或用户名");
    const password = "fixture-" + "only";
    await user.type(identifier, "   ");
    await user.type(screen.getByLabelText("密码"), password);
    await user.click(screen.getByRole("button", { name: "登录" }));
    expect(login).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("请输入邮箱或用户名。");
    await user.clear(identifier);
    await user.type(identifier, "  林_Alice-1  ");
    await user.click(screen.getByRole("button", { name: "登录" }));
    expect(login).toHaveBeenCalledWith({ email: "林_Alice-1", password });
    await user.clear(identifier);
    await user.type(identifier, "admin");
    await user.click(screen.getByRole("button", { name: "登录" }));
    expect(login).toHaveBeenCalledWith({ email: "admin", password });
    await user.click(screen.getByRole("button", { name: "注册账号" }));
    await user.type(screen.getByLabelText("显示名称"), "New");
    expect(screen.getByLabelText("邮箱")).toHaveValue("");
    await user.type(screen.getByLabelText("用户名"), "new-user");
    await user.type(screen.getByLabelText("邮箱"), "other");
    await user.click(screen.getByRole("button", { name: "创建工作区并继续" }));
    expect(screen.getByRole("alert")).toHaveTextContent("请输入有效的邮箱地址。");
    expect(register).not.toHaveBeenCalled();
  });

  it("requires an email address for password reset even after entering a username", async () => {
    const user = userEvent.setup();
    const reset = vi.spyOn(api.auth, "reset").mockResolvedValue(undefined);
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    await user.type(screen.getByLabelText("邮箱或用户名"), "lin_wan");
    await user.click(screen.getByRole("button", { name: "重置密码" }));
    expect(screen.getByLabelText("邮箱")).toHaveValue("");
    await user.type(screen.getByLabelText("邮箱"), "lin_wan");
    await user.type(screen.getByLabelText("重置码"), "123456");
    await user.type(screen.getByLabelText("新密码"), "test-only");
    await user.click(screen.getByRole("button", { name: "重置密码" }));
    expect(screen.getByRole("alert")).toHaveTextContent("请输入有效的邮箱地址。");
    expect(reset).not.toHaveBeenCalled();
  });

  it("sets the built-in admin password with the setup code and returns to a clean sign-in form", async () => {
    const user = userEvent.setup();
    const reset = vi.spyOn(api.auth, "reset").mockResolvedValue(undefined);
    const onAuthenticated = vi.fn();
    vi.mocked(api.auth.config).mockResolvedValue({ registrationMode: "disabled" });
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={onAuthenticated} />
        </ThemeProvider>
      </I18nProvider>,
    );
    const openSetup = async () => {
      await user.click(screen.getByRole("button", { name: "重置密码" }));
      await user.click(screen.getByRole("button", { name: "首次设置管理员密码" }));
    };
    await user.type(screen.getByLabelText("邮箱或用户名"), "other@example.test");
    await openSetup();
    const setupCode = screen.getByLabelText("管理员初始化码");
    expect(setupCode).toHaveFocus();
    expect(setupCode).toHaveAttribute("type", "password");
    expect(screen.queryByLabelText("邮箱")).not.toBeInTheDocument();
    const code = "ab12".repeat(8);
    const password = "fixture-" + "only";
    await user.paste(" " + code + " ");
    await user.tab();
    expect(screen.getByLabelText("新密码")).toHaveFocus();
    await user.keyboard(password + "{Enter}");
    expect(reset).toHaveBeenCalledWith({ email: "admin", code, password });
    expect(onAuthenticated).not.toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent("管理员密码已设置");
    expect(screen.getByLabelText("邮箱或用户名")).toHaveValue("admin");
    expect(screen.getByLabelText("密码")).toHaveValue("");
    await openSetup();
    expect(screen.getByLabelText("管理员初始化码")).toHaveValue("");
    expect(screen.getByLabelText("新密码")).toHaveValue("");
  });

  it("validates setup credentials, displays server errors and keeps email reset separate", async () => {
    const user = userEvent.setup();
    const reset = vi.spyOn(api.auth, "reset").mockRejectedValueOnce(new Error("Code already used"))
      .mockResolvedValue(undefined);
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    await user.click(screen.getByRole("button", { name: "重置密码" }));
    await user.type(screen.getByLabelText("重置码"), "123456");
    await user.type(screen.getByLabelText("新密码"), "test-only");
    await user.click(screen.getByRole("button", { name: "首次设置管理员密码" }));
    const code = screen.getByLabelText("管理员初始化码");
    const password = screen.getByLabelText("新密码");
    const submit = screen.getByRole("button", { name: "首次设置管理员密码" });
    expect(code).toHaveValue("");
    expect(password).toHaveValue("");
    expect(submit).toBeDisabled();
    await user.type(code, "z".repeat(32));
    await user.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent("32 位十六进制");
    await user.clear(code);
    await user.paste("a".repeat(32));
    for (const invalid of ["short", "A".repeat(32), "x".repeat(129)]) {
      await user.clear(password);
      await user.paste(invalid);
      await user.click(submit);
      expect(screen.getByRole("alert")).toHaveTextContent("8 至 128");
    }
    expect(reset).not.toHaveBeenCalled();
    await user.clear(password);
    await user.paste("test-only");
    await user.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("Code already used");
    await user.click(screen.getByRole("button", { name: "返回登录" }));
    await user.click(screen.getByRole("button", { name: "重置密码" }));
    expect(screen.getByLabelText("重置码")).toHaveValue("");
    expect(screen.getByLabelText("新密码")).toHaveValue("");
    await user.type(screen.getByLabelText("邮箱"), "other@example.test");
    await user.type(screen.getByLabelText("重置码"), "123456");
    await user.type(screen.getByLabelText("新密码"), "test-only");
    await user.click(screen.getByRole("button", { name: "重置密码" }));
    expect(reset).toHaveBeenLastCalledWith({ email: "other@example.test", code: "123456", password: "test-only" });
    expect(await screen.findByRole("status")).toHaveTextContent("密码已重置");
  });

  it("offers localized help in a separate tab before sign-in", async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    const help = screen.getByRole("link", { name: "文档中心" });
    expect(help).toHaveAttribute("href", "/help/");
    expect(help).toHaveAttribute("target", "_blank");
    expect(help).toHaveAttribute("rel", expect.stringContaining("noopener"));
    await user.click(screen.getByRole("button", { name: "切换语言为 English" }));
    expect(screen.getByRole("link", { name: "Help center" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    await user.click(screen.getByRole("button", { name: "Set up the admin password" }));
    expect(screen.getByLabelText("Admin setup code")).toHaveFocus();
  });

  it("requires a team invite code and sends it only when registering by invitation", async () => {
    vi.mocked(api.auth.config).mockResolvedValue({ registrationMode: "invite_only" });
    const register = vi.spyOn(api.auth, "register").mockResolvedValue(MOCK_AUTH_RESPONSE);
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={onAuthenticated} />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(screen.queryByLabelText("团队邀请码")).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "注册账号" }));
    await user.type(screen.getByLabelText("显示名称"), "新成员");
    const username = screen.getByLabelText("用户名");
    await user.type(username, "invalid@name");
    await user.type(screen.getByLabelText("邮箱"), "new@example.com");
    await user.type(screen.getByLabelText("密码"), "test-only");
    const submit = screen.getByRole("button", { name: "注册并加入团队" });
    await user.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent("用户名需为");
    expect(register).not.toHaveBeenCalled();
    await user.clear(username);
    await user.type(username, "  林_Alice-1  ");
    await user.click(submit);
    expect(screen.getByText("请输入有效的邀请码。")).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("团队邀请码"), " NEXTTEAM01 ");
    await user.click(submit);
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ username: "林_Alice-1", inviteCode: "NEXTTEAM01" }));
    expect(onAuthenticated).toHaveBeenCalledWith(MOCK_AUTH_RESPONSE);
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

    expect(screen.getByLabelText("邮箱或用户名")).toHaveValue("alex@nexttodo.dev");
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

    await user.type(screen.getByLabelText("邮箱或用户名"), "maya@nexttodo.dev");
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
    await user.type(screen.getByLabelText("邮箱或用户名"), "user@example.com");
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
    vi.mocked(api.auth.config).mockResolvedValue({ registrationMode: "disabled" });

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
