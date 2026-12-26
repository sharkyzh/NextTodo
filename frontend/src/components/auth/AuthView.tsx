import { useEffect, useRef, useState, type FormEvent } from "react";
import { USERNAME_PATTERN, type AuthConfigResponse, type AuthResponse, type InvitePreviewResponse, type WorkspaceRole } from "@contracts/api";
import {
  AlertCircle,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Languages,
  Loader2,
  Monitor,
  Moon,
  Shield,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { api } from "@/api/endpoints";
import { ApiError, getErrorMessage } from "@/api/client";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { isThemePalette, THEME_PALETTES, useTheme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import "./AuthView.css";

// [left %, top %, diameter in px]. The first ten also fit around the mobile form.
const PARTICLES = [
  [2.5, 15, 4], [13, 5, 3], [56, 6, 5], [88, 7, 4], [98, 29, 3],
  [22, 94, 4], [2.5, 72, 4], [60, 96, 3], [98, 65, 4], [90, 90, 5],
  [16, 20, 3], [38, 12, 5], [48, 23, 3], [2, 44, 3], [46, 57, 4],
  [48, 73, 3], [35, 83, 4], [14, 77, 3], [49, 90, 5], [71, 4, 3],
] as const;

const COMPLETED_PATH = "M20 20H81Q93 20 93 32V48Q93 60 105 60H166";
const PENDING_PATH = "H227Q239 60 239 48V32Q239 20 251 20H312";
const FLOW_PATH = { d: COMPLETED_PATH + PENDING_PATH, pathLength: 100 };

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
  invitation?: InvitePreviewResponse & { code: string; dismiss: () => void };
}

export function AuthView({
  onAuthenticated,
  beforeAuthenticate,
  sessionNotice,
  invitation,
}: AuthViewProps) {
  const { locale, toggleLocale, t } = useI18n();
  const { theme, cycleTheme, palette, setPalette } = useTheme();
  const invitedRegistration = invitation?.canRegister === true;
  const [mode, setMode] = useState<"login" | "register" | "reset" | "adminSetup">(invitedRegistration ? "register" : "login");
  const [config, setConfig] = useState<AuthConfigResponse>({ registrationMode: "disabled" });
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const [inviteCode, setInviteCode] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<AuthErrorState>(null);
  const isMountedRef = useRef(true);
  const emailInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    isMountedRef.current = true;
    let active = true;
    api.auth
      .config()
      .then((result) => {
        if (!active) return;
        setConfig(result);
        if (invitedRegistration && (result.registrationMode === "disabled" || result.maintenance)) setMode("login");
      })
      .catch(() => {
        if (active && invitedRegistration) setMode("login");
      });
    return () => {
      active = false;
      isMountedRef.current = false;
    };
  }, [invitedRegistration]);

  const registering = mode === "register";
  const settingAdmin = mode === "adminSetup";
  const resetting = mode === "reset" || settingAdmin;
  const resetLabel = t(settingAdmin ? "auth.adminSetup" : "auth.reset");
  const inviteOnly = config.registrationMode === "invite_only";
  const canRegister = !config.maintenance && (config.registrationMode === "open" || inviteOnly)
    && (invitation?.canRegister ?? true);
  const reviewRequired = invitation?.reviewRequired ?? config.reviewRequired;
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
    if (submitting || (registering && !canRegister)) return;
    setErrorState(null);
    setNotice(null);

    const identifier = settingAdmin ? "admin" : email.trim();
    const trimmedUsername = username.trim();
    if (mode === "login" && !identifier) {
      setErrorState({ kind: "key", key: "auth.errorLoginId" });
      return;
    }
    if (registering && !USERNAME_PATTERN.test(trimmedUsername)) {
      setErrorState({ kind: "key", key: "auth.errorUsername" });
      return;
    }
    if ((registering || mode === "reset") && !identifier.includes("@")) {
      setErrorState({ kind: "key", key: "auth.errorInvalidEmail" });
      return;
    }
    if (settingAdmin && !/^[a-f0-9]{32}$/i.test(code.trim())) {
      setErrorState({ kind: "key", key: "auth.invalidAdminCode" });
      return;
    }
    if (settingAdmin && (password.length < 8 || password.length > 128 ||
      password.toUpperCase() === code.trim().toUpperCase())) {
      setErrorState({ kind: "key", key: "auth.invalidAdminPassword" });
      return;
    }
    if (password.length < 8) {
      setErrorState({ kind: "key", key: "auth.errorShortPassword" });
      return;
    }
    const trimmedDisplayName = displayName.trim();
    if (
      registering &&
      (trimmedDisplayName.length === 0 || trimmedDisplayName.length > 100)
    ) {
      setErrorState({ kind: "key", key: "auth.errorShortDisplayName" });
      return;
    }

    if (registering && inviteOnly && !invitation && !inviteCode.trim()) {
      setErrorState({ kind: "key", key: "teamModal.joinCodeInvalid" });
      return;
    }

    setSubmitting(true);
    try {
      if (resetting) {
        await api.auth.reset({ email: identifier, code: code.trim(), password });
        if (!isMountedRef.current) return;
        changeMode("login");
        if (settingAdmin) setEmail(identifier);
        setNotice(settingAdmin ? "auth.adminSetupDone" : "auth.resetDone");
        return;
      }
      await beforeAuthenticate?.();
      if (!isMountedRef.current) return;
      const response =
        mode === "login"
          ? await api.auth.login({ email: identifier, password })
          : await api.auth.register({
              email: identifier,
              username: trimmedUsername,
              password,
              displayName: trimmedDisplayName,
              reason: reviewRequired ? reason.trim() : undefined,
              inviteCode: invitation?.code ?? (inviteOnly ? inviteCode.trim() : undefined),
              locale,
            });
      if (!isMountedRef.current) return;
      if ("pending" in response) {
        invitation?.dismiss();
        changeMode("login");
        setPassword("");
        setNotice("auth.pending");
        return;
      }
      if (registering) invitation?.dismiss();
      onAuthenticated(response);
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorState({
        kind: "message",
        message: getErrorMessage(err, t("auth.errorFailed")) +
          (err instanceof ApiError && err.code === "ACCOUNT_REJECTED" && config.allowReapply && canRegister
            ? ` ${t("auth.reapply")}` : ""),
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
    changeMode("login");
    setEmail(demoEmail);
    setPassword(demoPassword);
    setShowPassword(false);
    setErrorState(null);
  };

  const changeMode = (next: typeof mode) => {
    if (mode === "login" && !email.includes("@")) setEmail("");
    setMode(next);
    setNotice(null);
    setReason("");
    setCode("");
    if (resetting || next === "reset" || next === "adminSetup") setPassword("");
    setInviteCode("");
    setShowPassword(false);
    setErrorState(null);
    if (registering || next === "reset" || (resetting && next === "login")) emailInput.current?.focus();
  };

  return (
    <div
      data-glass-canvas="root"
      className="auth-page relative isolate flex min-h-dvh flex-col bg-background"
    >
      <div className="auth-particles" aria-hidden="true">
        {PARTICLES.map(([x, y, size], index) => (
          <span
            key={index}
            style={{
              left: `${x}%`,
              top: `${y}%`,
              width: size,
              animationDelay: `-${index * 1370}ms`,
            }}
          />
        ))}
      </div>
      <header className="mx-auto flex w-full max-w-[1600px] items-center justify-between px-4 pt-4 sm:px-[4%] sm:pt-6">
        <div className="flex items-center gap-2 text-lg font-bold tracking-tight sm:gap-2.5 sm:text-xl">
          <span className="grid size-8 place-items-center rounded-[10px] bg-primary text-primary-foreground shadow-[var(--shadow-sm)] sm:size-9">
            <Check className="size-5 stroke-[2.75]" aria-hidden="true" />
          </span>
          NextTodo
        </div>
        <div className="flex items-center gap-0.5 sm:gap-1">
          <Select
            value={palette}
            onValueChange={(value) => {
              if (isThemePalette(value)) setPalette(value);
            }}
          >
            <SelectTrigger
              aria-label={t("settings.palette")}
              className="h-11 border-transparent bg-transparent px-2 text-sm text-text-secondary shadow-none hover:border-transparent hover:bg-card/70 sm:pointer-fine:h-9"
            >
              <span className="size-3 rounded-full bg-primary" />
              <span className="max-[380px]:sr-only">
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent align="end">
              {THEME_PALETTES.map((option) => (
                <SelectItem key={option} value={option} className="text-sm pointer-coarse:min-h-11">
                  {t(`settings.palette.${option}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleLocale}
                disabled={submitting}
                aria-label={switchLocaleLabel}
                className="size-11 hover:bg-card/70 sm:pointer-fine:size-9"
              >
                <Languages className="size-[18px]" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{switchLocaleLabel}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={cycleTheme}
                aria-label={t("theme.switchAria", { theme: themeLabel })}
                className="size-11 hover:bg-card/70 sm:pointer-fine:size-9"
              >
                <ThemeIcon className="size-[18px]" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {t("theme.title", { theme: themeLabel })}
            </TooltipContent>
          </Tooltip>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1248px] flex-1 items-center p-4 max-md:content-center max-md:gap-4 sm:w-[88%] sm:px-0 md:grid-cols-[1fr_clamp(320px,38vw,420px)] md:gap-[6%] md:pt-6 md:pb-20">
        <div className="min-w-0">
          <p className="hidden text-[clamp(30px,4vw,46px)] leading-tight font-bold tracking-tight text-balance md:block">
            {t("auth.headline")}
          </p>
          <p className="mt-4 hidden max-w-[26em] text-base leading-relaxed text-pretty text-text-secondary md:block lg:text-lg">
            {t("auth.tagline")}
          </p>
          <svg
            aria-hidden="true"
            viewBox="0 0 332 80"
            fill="none"
            className="pointer-events-none mx-auto w-[184px] overflow-visible text-primary md:mx-0 md:mt-9 md:w-4/5 md:max-w-[332px] md:-translate-x-1"
          >
            <g stroke="currentColor" strokeWidth="1.5" opacity=".45">
              <path d={COMPLETED_PATH} />
              <path d={`M166 60${PENDING_PATH}`} strokeDasharray="4 4" />
            </g>
            <g className="auth-flow" stroke="currentColor" strokeLinecap="round">
              <path {...FLOW_PATH} className="auth-trail" strokeWidth="3" opacity=".55" />
              <path {...FLOW_PATH} strokeWidth="18" opacity=".15" />
              <path {...FLOW_PATH} strokeWidth="10" />
              <path {...FLOW_PATH} strokeWidth="4" className="text-primary-foreground" stroke="currentColor" />
            </g>
            <g stroke="currentColor" strokeWidth="12" strokeOpacity=".1" className="fill-primary">
              <circle cx="20" cy="20" r="12" />
              <circle cx="166" cy="60" r="12" />
              <circle cx="312" cy="20" r="12" className="fill-background" />
            </g>
            <circle cx="312" cy="20" r="11" stroke="currentColor" strokeWidth="2" />
            <circle className="auth-pulse" cx="312" cy="20" r="12" stroke="currentColor" strokeWidth="1.6" />
            <Check x="12" y="12" size={16} strokeWidth={3} className="text-primary-foreground" />
            <Check x="158" y="52" size={16} strokeWidth={3} className="text-primary-foreground" />
          </svg>
        </div>

        <Card
          data-glass-surface="auth-card"
          className="mx-auto w-full min-w-0 max-w-[420px] rounded-[20px] p-5 shadow-[var(--shadow-lg)] sm:p-8 md:p-6 lg:p-8 xl:p-9 dark:shadow-[var(--shadow-md)]"
        >
          <div key={mode} className="animate-fade-up">
            <h1
              id="auth-title"
              className="text-2xl font-semibold tracking-tight lg:text-[28px] lg:leading-9"
            >
              {resetting ? resetLabel : registering ? t("auth.createAccount") : t("auth.welcome")}
            </h1>
            <p id="auth-help" className="mt-1.5 text-sm wrap-anywhere text-muted-foreground">
              {settingAdmin ? t("auth.adminSetupHelp") : resetting ? t("auth.resetHelp") : registering && reviewRequired ? t("auth.review") : invitation
                ? t(!invitation.canRegister ? "invite.loginOnly" : registering ? "invite.registerHint" : "invite.loginHint")
                : registering
                ? t(inviteOnly ? "auth.inviteDescription" : "auth.registerDescription")
                : t("auth.loginDescription")}
            </p>
          </div>

          {invitation && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-border bg-brand-soft px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 wrap-anywhere font-semibold">{t("invite.team", { name: invitation.name })}</span>
              <Button type="button" variant="ghost" size="sm" disabled={submitting} onClick={() => {
                changeMode("login");
                invitation.dismiss();
              }}>
                {t("common.cancel")}
              </Button>
            </div>
          )}
          {config.announcement && (
            <p className="mt-4 max-h-36 overflow-auto border-l-2 border-primary pl-3 text-sm whitespace-pre-wrap wrap-anywhere">{config.announcement}</p>
          )}
          {config.maintenance && <p className="mt-4 text-sm text-danger-text">{t("auth.maintenance")}</p>}
          {(notice || sessionNotice) && !errorText && (
            <div
              role="status"
              className="mt-4 flex items-start gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-text-secondary"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>{notice ? t(notice) : sessionNotice}</span>
            </div>
          )}

          {errorText && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm text-danger-text"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 wrap-anywhere">{errorText}</span>
            </div>
          )}

          <form
            id="auth-form"
            aria-labelledby="auth-title"
            onSubmit={handleSubmit}
            className="mt-6 space-y-4"
            noValidate
          >
            {registering && (
              <div className="animate-fade-up space-y-1.5">
                <Label htmlFor="auth-display-name">{t("auth.displayName")}</Label>
                <Input
                  id="auth-display-name"
                  autoComplete="name"
                  autoFocus
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t("auth.displayNamePlaceholder")}
                />
              </div>
            )}

            {registering && (
              <div className="animate-fade-up space-y-1.5">
                <Label htmlFor="auth-username">{t("auth.username")}</Label>
                <Input
                  id="auth-username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t("auth.usernamePlaceholder")}
                />
              </div>
            )}

            {settingAdmin ? (
              <div className="space-y-1.5">
                <input type="hidden" autoComplete="username" value="admin" />
                <Label htmlFor="auth-admin-code">{t("auth.adminCode")}</Label>
                <Input
                  id="auth-admin-code"
                  type="password"
                  autoComplete="one-time-code"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby="auth-help"
                  autoFocus
                  disabled={submitting}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="auth-email">{t(mode === "login" ? "auth.loginId" : "auth.email")}</Label>
                <Input
                  ref={emailInput}
                  id="auth-email"
                  autoFocus={notice === "auth.adminSetupDone"}
                  type={mode === "login" ? "text" : "email"}
                  autoComplete={mode === "login" ? "username" : "email"}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t(mode === "login" ? "auth.loginIdPlaceholder" : "auth.emailPlaceholder")}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="auth-password">{t(resetting ? "auth.newPassword" : "auth.password")}</Label>
              <div className="relative">
                <Input
                  id="auth-password"
                  disabled={settingAdmin && submitting}
                  type={showPassword ? "text" : "password"}
                  autoComplete={registering || resetting ? "new-password" : "current-password"}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="pr-12"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    registering || resetting
                      ? t("auth.passwordPlaceholder")
                      : t("auth.loginPasswordPlaceholder")
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={
                    showPassword
                      ? t("settings.security.hidePassword")
                      : t("settings.security.showPassword")
                  }
                  aria-controls="auth-password"
                  className="absolute top-1/2 right-0.5 size-11 -translate-y-1/2 hover:bg-transparent hover:text-primary"
                  onClick={() => setShowPassword((shown) => !shown)}
                >
                  {showPassword ? (
                    <EyeOff className="size-[18px]" />
                  ) : (
                    <Eye className="size-[18px]" />
                  )}
                </Button>
              </div>
            </div>

            {registering && inviteOnly && !invitation && (
              <div className="space-y-1.5">
                <Label htmlFor="auth-invite-code">{t("teamModal.joinCodeLabel")}</Label>
                <Input
                  id="auth-invite-code"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder={t("teamModal.joinCodePlaceholder")}
                />
              </div>
            )}

            {registering && reviewRequired && (
              <div className="space-y-1.5">
                <Label htmlFor="auth-reason">{t("auth.reason")}</Label>
                <Input id="auth-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
            )}
            {mode === "reset" && (
              <div className="space-y-1.5">
                <Label htmlFor="auth-code">{t("auth.resetCode")}</Label>
                <Input id="auth-code" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
              </div>
            )}
            <Button
              type="submit"
              disabled={submitting || (registering && !canRegister) || (resetting && !code.trim())}
              aria-busy={submitting}
              className="mt-1.5 h-auto min-h-12 w-full px-2 text-sm font-semibold whitespace-normal sm:text-[15px]"
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              {resetting ? resetLabel : registering && reviewRequired ? t("auth.apply") : registering
                ? t(inviteOnly || invitation ? "auth.submitInvite" : "auth.submitRegister")
                : t("auth.signIn")}
            </Button>
          </form>

          {canRegister && !resetting && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-1 text-sm text-text-secondary">
              {registering ? t("auth.hasAccount") : t("auth.noAccount")}
              <Button
                variant="link"
                aria-controls="auth-form"
                disabled={submitting}
                onClick={() => changeMode(registering ? "login" : "register")}
                className="h-auto px-1 py-1 text-sm font-semibold pointer-coarse:min-h-11"
              >
                {registering ? t("auth.backToLogin") : t("auth.createAccount")}
              </Button>
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2">
            {mode === "reset" && (
              <Button variant="link" disabled={submitting} onClick={() => changeMode("adminSetup")}
                className="h-auto max-w-full px-2 whitespace-normal max-lg:min-h-11 pointer-coarse:min-h-11">
                {t("auth.adminSetup")}
              </Button>
            )}
            {!registering && (
              <Button variant="link" disabled={submitting} className="px-2 max-lg:min-h-11 pointer-coarse:min-h-11"
                onClick={() => changeMode(resetting ? "login" : "reset")}>
                {t(resetting ? "auth.backToLogin" : "auth.reset")}
              </Button>
            )}
            <Button asChild variant="link" className="px-2 max-lg:min-h-11 pointer-coarse:min-h-11">
              <a href="/help/" target="_blank" rel="noopener noreferrer">
                {t("help.title")} <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </Button>
          </div>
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
      </main>
    </div>
  );
}
