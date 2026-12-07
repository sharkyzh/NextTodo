import { useState, type FormEvent } from "react";
import type { AuthResponse, WorkspaceRole } from "@contracts/api";
import {
  AlertCircle,
  Check,
  Languages,
  Loader2,
  Monitor,
  Moon,
  Shield,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { useTheme } from "@/lib/theme";

// T1: Local dev demo quick-fill accounts matching backend auto-seeded demo workspace.
// Gated strictly behind import.meta.env.DEV so production bundles tree-shake demo credentials.
interface DemoAccount {
  readonly name: string;
  readonly role: WorkspaceRole;
  readonly email: string;
  readonly password: string;
}

function getDemoAccounts(): readonly DemoAccount[] {
  if (!import.meta.env.DEV) {
    return [];
  }
  return [
    {
      name: "陈宇",
      role: "admin",
      email: "alex@nexttodo.dev",
      password: "Password123!",
    },
    {
      name: "林雅",
      role: "member",
      email: "maya@nexttodo.dev",
      password: "Password123!",
    },
  ];
}

type AuthErrorState =
  | { kind: "key"; key: TranslationKey }
  | { kind: "message"; message: string }
  | null;

interface AuthViewProps {
  onAuthenticated: (auth: AuthResponse) => void;
  sessionNotice?: string | null;
}

export function AuthView({ onAuthenticated, sessionNotice }: AuthViewProps) {
  const { locale, toggleLocale, t } = useI18n();
  const { theme, cycleTheme } = useTheme();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<AuthErrorState>(null);

  const ThemeIcon =
    theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  const themeLabel = t(`theme.${theme}`);
  const switchLocaleLabel =
    locale === "zh-CN" ? t("language.switchToEn") : t("language.switchToZh");

  const errorText = errorState
    ? errorState.kind === "key"
      ? t(errorState.key)
      : errorState.message
    : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorState(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorState({ kind: "key", key: "auth.errorInvalidEmail" });
      return;
    }
    if (password.length < 8) {
      setErrorState({ kind: "key", key: "auth.errorShortPassword" });
      return;
    }
    const trimmedDisplayName = displayName.trim();
    if (
      mode === "register" &&
      (trimmedDisplayName.length === 0 || trimmedDisplayName.length > 100)
    ) {
      setErrorState({ kind: "key", key: "auth.errorShortDisplayName" });
      return;
    }

    setSubmitting(true);
    try {
      const response =
        mode === "login"
          ? await api.auth.login({ email: trimmedEmail, password })
          : await api.auth.register({
              email: trimmedEmail,
              password,
              displayName: trimmedDisplayName,
              locale,
            });
      onAuthenticated(response);
    } catch (err) {
      setErrorState({
        kind: "message",
        message: getErrorMessage(err, t("auth.errorFailed")),
      });
    } finally {
      setSubmitting(false);
    }
  };

  // T1: Quick-fill demo credentials in local development
  const demoAccounts = import.meta.env.DEV ? getDemoAccounts() : [];
  const applyDemoAccount = (demoEmail: string, demoPassword: string) => {
    setMode("login");
    setEmail(demoEmail);
    setPassword(demoPassword);
    setErrorState(null);
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-12">
      <div className="absolute right-5 top-5 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleLocale}
          disabled={submitting}
          title={switchLocaleLabel}
          aria-label={switchLocaleLabel}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Languages className="h-3.5 w-3.5" />
          <span>
            {locale === "zh-CN" ? t("language.shortZh") : t("language.shortEn")}
          </span>
        </button>

        <button
          type="button"
          onClick={cycleTheme}
          title={t("theme.title", { theme: themeLabel })}
          aria-label={t("theme.switchAria", { theme: themeLabel })}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <ThemeIcon className="h-3.5 w-3.5" />
          <span>{themeLabel}</span>
        </button>
      </div>

      <div className="w-full max-w-[390px] animate-scale-in">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--on-accent)] shadow-[var(--shadow-sm)]">
            <Check className="h-5 w-5 stroke-[2.75]" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            NextTodo
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("auth.tagline")}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-md)]">
          <div
            role="tablist"
            aria-label={t("auth.modeAria")}
            className="mb-5 grid grid-cols-2 rounded-lg bg-[var(--bg-sidebar)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => {
                setMode("login");
                setErrorState(null);
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-all ${
                mode === "login"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t("auth.signIn")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              onClick={() => {
                setMode("register");
                setErrorState(null);
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-all ${
                mode === "register"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t("auth.createAccount")}
            </button>
          </div>

          {sessionNotice && !errorText && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 py-2 text-xs text-[var(--text-secondary)]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span>{sessionNotice}</span>
            </div>
          )}

          {errorText && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-red-500/25 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{errorText}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {mode === "register" && (
              <div>
                <label
                  htmlFor="auth-display-name"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  {t("auth.displayName")}
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t("auth.displayNamePlaceholder")}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
              >
                {t("auth.email")}
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("auth.emailPlaceholder")}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
              >
                {t("auth.password")}
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("auth.passwordPlaceholder")}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "login" ? t("auth.signIn") : t("auth.submitRegister")}
            </button>
          </form>

          {/* T1: Subtle local demo quick-fill shortcuts (dev builds only) */}
          {import.meta.env.DEV && demoAccounts.length > 0 && (
            <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {t("auth.demoSection")}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {demoAccounts.map((demo) => {
                  const Icon = demo.role === "admin" ? Shield : UserIcon;
                  const roleLabel = getWorkspaceRoleLabel(demo.role, locale);
                  const accountLabel = t("auth.demoAccountLabel", {
                    name: demo.name,
                    role: roleLabel,
                  });
                  return (
                    <button
                      key={demo.email}
                      type="button"
                      onClick={() => applyDemoAccount(demo.email, demo.password)}
                      className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {accountLabel}
                        </div>
                        <div className="truncate text-[10px] text-[var(--text-muted)]">
                          {demo.email}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
