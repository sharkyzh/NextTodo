import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  API_CSRF_HEADER,
  API_CSRF_HEADER_VALUE,
  type AuthResponse,
} from "@contracts/api";
import { ThemeProvider } from "@/lib/theme";
import { AuthView } from "@/components/auth/AuthView";

const MOCK_AUTH_RESPONSE: AuthResponse = {
  user: {
    id: "u-alex",
    email: "alex@nexttodo.dev",
    displayName: "Alex Rivera",
    avatarColor: "#4F46E5",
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
      <ThemeProvider>
        <AuthView onAuthenticated={onAuthenticated} />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole("button", { name: /Alex \(Admin\)/i }));

    expect(screen.getByLabelText(/^Email$/i)).toHaveValue("alex@nexttodo.dev");
    expect(screen.getByLabelText(/^Password$/i)).toHaveValue("Password123!");

    await user.click(screen.getByRole("button", { name: /^Sign in$/i }));

    await waitFor(() => {
      expect(onAuthenticated).toHaveBeenCalledWith(MOCK_AUTH_RESPONSE);
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/auth/login");
    expect(init?.credentials).toBe("include");
    expect((init?.headers as Record<string, string>)[API_CSRF_HEADER]).toBe(
      API_CSRF_HEADER_VALUE,
    );
  });

  it("shows validation error when password is shorter than 8 characters", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    render(
      <ThemeProvider>
        <AuthView onAuthenticated={vi.fn()} />
      </ThemeProvider>,
    );

    await user.type(screen.getByLabelText(/^Email$/i), "maya@nexttodo.dev");
    await user.type(screen.getByLabelText(/^Password$/i), "short");
    await user.click(screen.getByRole("button", { name: /^Sign in$/i }));

    expect(
      screen.getByText(/Password must be at least 8 characters/i),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("hides T1 local demo quick-fill UI when import.meta.env.DEV is false", () => {
    vi.stubEnv("DEV", false);

    render(
      <ThemeProvider>
        <AuthView onAuthenticated={vi.fn()} />
      </ThemeProvider>,
    );

    expect(screen.queryByText(/Local Demo Quick-Fill/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Alex \(Admin\)/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Maya \(Member\)/i }),
    ).not.toBeInTheDocument();
  });
});
