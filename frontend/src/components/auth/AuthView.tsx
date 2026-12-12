import { useEffect, useRef, useState, type FormEvent } from "react";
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
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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
  beforeAuthenticate?: () => Promise<void>;
  sessionNotice?: string | null;
}

export function AuthView({
  onAuthenticated,
  beforeAuthenticate,
  sessionNotice,
}: AuthViewProps) {
  const { locale, toggleLocale, t } = useI18n();
  const { theme, cycleTheme } = useTheme();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<AuthErrorState>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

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
    if (submitting) return;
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
      await beforeAuthenticate?.();
      if (!isMountedRef.current) return;
      const response =
        mode === "login"
          ? await api.auth.login({ email: trimmedEmail, password })
          : await api.auth.register({
              email: trimmedEmail,
              password,
              displayName: trimmedDisplayName,
              locale,
            });
      if (!isMountedRef.current) return;
      onAuthenticated(response);
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorState({
        kind: "message",
        message: getErrorMessage(err, t("auth.errorFailed")),
      });
    } finally {
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  // T1: Quick-fill demo credentials in local development
  const demoAccounts = import.meta.env.DEV ? getDemoAccounts() : [];
  const applyDemoAccount = (demoEmail: string, demoPassword: string) => {
    if (submitting) return;
    setMode("login");
    setEmail(demoEmail);
    setPassword(demoPassword);
    setErrorState(null);
  };

  const renderAuthForm = (activeMode: "login" | "register") => (
    <form onSubmit={handleSubmit} className="space-y-4 [&_input]:h-11" noValidate>
      {activeMode === "register" && (
        <div className="space-y-1.5">
          <Label htmlFor="auth-display-name">{t("auth.displayName")}</Label>
          <Input
            id="auth-display-name"
            type="text"
            autoComplete="name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={t("auth.displayNamePlaceholder")}
          />
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="auth-email">{t("auth.email")}</Label>
        <Input
          id="auth-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("auth.emailPlaceholder")}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="auth-password">{t("auth.password")}</Label>
        <Input
          id="auth-password"
          type="password"
          autoComplete={
            activeMode === "login" ? "current-password" : "new-password"
          }
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("auth.passwordPlaceholder")}
        />
      </div>

      <Button
        type="submit"
        size="md"
        disabled={submitting}
        className="mt-1 h-11 w-full"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
        {activeMode === "login" ? t("auth.signIn") : t("auth.submitRegister")}
      </Button>
    </form>
  );

  return (
    <div
      data-glass-canvas="root"
      className="relative flex min-h-dvh flex-col items-center justify-center bg-background bg-[radial-gradient(ellipse_at_top,var(--brand-soft),transparent_58%)] px-4 pt-16 pb-10 glass:bg-none"
    >
      <div className="absolute right-5 top-5 flex items-center gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              onClick={toggleLocale}
              disabled={submitting}
              aria-label={switchLocaleLabel}
              className="text-text-secondary hover:text-foreground"
            >
              <Languages className="h-3.5 w-3.5" />
              <span>
                {locale === "zh-CN"
                  ? t("language.shortZh")
                  : t("language.shortEn")}
              </span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{switchLocaleLabel}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              onClick={cycleTheme}
              aria-label={t("theme.switchAria", { theme: themeLabel })}
              className="text-text-secondary hover:text-foreground"
            >
              <ThemeIcon className="h-3.5 w-3.5" />
              <span>{themeLabel}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {t("theme.title", { theme: themeLabel })}
          </TooltipContent>
        </Tooltip>
      </div>

      <div className="w-full max-w-[390px] animate-scale-in">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="mb-3.5 flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-[var(--shadow-sm)]">
            <Check className="size-6 stroke-[2.75]" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            NextTodo
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {t("auth.tagline")}
          </p>
        </div>

        <Card data-glass-surface="auth-card" className="rounded-2xl p-5 sm:p-6">
          <Tabs
            value={mode}
            onValueChange={(next) => {
              if (submitting) return;
              setMode(next as "login" | "register");
              setErrorState(null);
            }}
          >
            <TabsList
              aria-label={t("auth.modeAria")}
              className="mb-5 grid w-full grid-cols-2"
            >
              <TabsTrigger value="login" disabled={submitting}>
                {t("auth.signIn")}
              </TabsTrigger>
              <TabsTrigger value="register" disabled={submitting}>
                {t("auth.createAccount")}
              </TabsTrigger>
            </TabsList>

            {sessionNotice && !errorText && (
              <div
                role="status"
                className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs text-text-secondary"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{sessionNotice}</span>
              </div>
            )}

            {errorText && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-xs text-destructive"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorText}</span>
              </div>
            )}

            <TabsContent
              value="login"
              forceMount
              className="data-[state=inactive]:hidden"
            >
              {mode === "login" ? renderAuthForm("login") : null}
            </TabsContent>
            <TabsContent
              value="register"
              forceMount
              className="data-[state=inactive]:hidden"
            >
              {mode === "register" ? renderAuthForm("register") : null}
            </TabsContent>
          </Tabs>

          {/* T1: Subtle local demo quick-fill shortcuts (dev builds only) */}
          {import.meta.env.DEV && demoAccounts.length > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                {t("auth.demoSection")}
              </p>
              <div className="grid gap-2 min-[380px]:grid-cols-2">
                {demoAccounts.map((demo) => {
                  const Icon = demo.role === "admin" ? Shield : UserIcon;
                  const roleLabel = getWorkspaceRoleLabel(demo.role, locale);
                  const accountLabel = t("auth.demoAccountLabel", {
                    name: demo.name,
                    role: roleLabel,
                  });
                  return (
                    <Button
                      key={demo.email}
                      type="button"
                      variant="outline"
                      onClick={() => applyDemoAccount(demo.email, demo.password)}
                      className="h-auto justify-start gap-2 bg-background px-2.5 py-2 text-left font-normal shadow-none"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-foreground">
                          {accountLabel}
                        </div>
                        <div className="truncate text-[10px] text-muted-foreground">
                          {demo.email}
                        </div>
                      </div>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
