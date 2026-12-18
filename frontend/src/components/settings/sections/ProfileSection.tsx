import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  AVATAR_COLORS,
  type ChangePasswordRequest,
  type UpdateProfileRequest,
  type UserDto,
  type WorkspaceSummaryDto,
} from "@contracts/api";
import {
  AlertCircle,
  Calendar,
  Check,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Mail,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { api } from "@/api/endpoints";
import { ApiError, getErrorMessage, isAbortError } from "@/api/client";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/components/ui/ToastProvider";
import { useI18n } from "@/lib/i18n";
import { getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { cn } from "@/lib/utils";

interface ProfileSectionProps {
  user: UserDto;
  activeWorkspace?: WorkspaceSummaryDto;
  onUpdateProfile?: (patch: UpdateProfileRequest) => Promise<UserDto>;
  onChangePassword?: (body: ChangePasswordRequest) => Promise<void>;
  onUserUpdated?: (updatedUser: UserDto) => void;
  onLogout?: () => void;
}

function formatJoinedDate(iso: string, locale: "zh-CN" | "en"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale === "zh-CN" ? "zh-CN" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function ProfileSection({
  user,
  activeWorkspace,
  onUpdateProfile,
  onChangePassword,
  onUserUpdated,
  onLogout,
}: ProfileSectionProps) {
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Committed baseline state (keeps standalone C6 mode accurate even without parent onUserUpdated)
  const [committedProfile, setCommittedProfile] = useState(() => ({
    displayName: user.displayName,
    avatarColor: user.avatarColor,
  }));

  // Profile form state
  const [draftName, setDraftName] = useState(user.displayName);
  const [draftAvatarColor, setDraftAvatarColor] = useState(user.avatarColor);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [prevUserSnapshot, setPrevUserSnapshot] = useState(() => ({
    id: user.id,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
  }));

  if (
    prevUserSnapshot.id !== user.id ||
    prevUserSnapshot.displayName !== user.displayName ||
    prevUserSnapshot.avatarColor !== user.avatarColor
  ) {
    setPrevUserSnapshot({
      id: user.id,
      displayName: user.displayName,
      avatarColor: user.avatarColor,
    });
    if (prevUserSnapshot.id !== user.id) {
      setCommittedProfile({
        displayName: user.displayName,
        avatarColor: user.avatarColor,
      });
      setDraftName(user.displayName);
      setDraftAvatarColor(user.avatarColor);
      setProfileError(null);
    } else {
      if (prevUserSnapshot.displayName !== user.displayName) {
        setCommittedProfile((curr) => ({
          ...curr,
          displayName: user.displayName,
        }));
        setDraftName((curr) =>
          curr === prevUserSnapshot.displayName ? user.displayName : curr,
        );
      }
      if (prevUserSnapshot.avatarColor !== user.avatarColor) {
        setCommittedProfile((curr) => ({
          ...curr,
          avatarColor: user.avatarColor,
        }));
        setDraftAvatarColor((curr) =>
          curr.toUpperCase() === prevUserSnapshot.avatarColor.toUpperCase()
            ? user.avatarColor
            : curr,
        );
      }
    }
  }

  // Password form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [currentPasswordError, setCurrentPasswordError] = useState<string | null>(
    null,
  );
  const [newPasswordError, setNewPasswordError] = useState<string | null>(null);
  const [confirmPasswordError, setConfirmPasswordError] = useState<string | null>(
    null,
  );
  const [passwordFormError, setPasswordFormError] = useState<string | null>(null);

  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const trimmedDraftName = draftName.trim();
  const nameChanged = trimmedDraftName !== committedProfile.displayName;
  const colorChanged =
    draftAvatarColor.toUpperCase() !==
    committedProfile.avatarColor.toUpperCase();
  const isProfileDirty = nameChanged || colorChanged;

  const liveDisplayName = trimmedDraftName || committedProfile.displayName;
  const joinedFormatted = formatJoinedDate(user.createdAt, locale);

  const activeSwatchIndex = AVATAR_COLORS.findIndex(
    (c) => c.toUpperCase() === draftAvatarColor.toUpperCase(),
  );
  const focusableSwatchIndex = activeSwatchIndex >= 0 ? activeSwatchIndex : 0;

  const handleResetProfile = () => {
    setDraftName(committedProfile.displayName);
    setDraftAvatarColor(committedProfile.avatarColor);
    setProfileError(null);
  };

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isProfileDirty || profileSaving) return;

    if (
      nameChanged &&
      (trimmedDraftName.length < 1 || trimmedDraftName.length > 100)
    ) {
      setProfileError(t("settings.profile.displayNameError"));
      return;
    }

    const patch: UpdateProfileRequest = {};
    if (nameChanged) {
      patch.displayName = trimmedDraftName;
    }
    if (colorChanged) {
      patch.avatarColor = draftAvatarColor;
    }

    setProfileError(null);
    setProfileSaving(true);
    try {
      const updated = onUpdateProfile
        ? await onUpdateProfile(patch)
        : await api.auth.updateProfile(patch);
      if (!isMountedRef.current) return;
      setCommittedProfile({
        displayName: updated.displayName,
        avatarColor: updated.avatarColor,
      });
      setDraftName(updated.displayName);
      setDraftAvatarColor(updated.avatarColor);
      if (!onUpdateProfile) {
        onUserUpdated?.(updated);
      }
      pushToast({
        title: t("settings.profile.savedToast"),
        tone: "success",
      });
    } catch (err) {
      if (!isMountedRef.current || isAbortError(err)) return;
      if (err instanceof ApiError && err.details) {
        const fieldMsg =
          err.details.displayName?.[0] ??
          err.details.avatarColor?.[0] ??
          err.details.profile?.[0];
        setProfileError(fieldMsg || getErrorMessage(err));
      } else {
        setProfileError(getErrorMessage(err));
      }
    } finally {
      if (isMountedRef.current) {
        setProfileSaving(false);
      }
    }
  };

  const handleSwatchKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIndex = (index + 1) % AVATAR_COLORS.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIndex = (index - 1 + AVATAR_COLORS.length) % AVATAR_COLORS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = AVATAR_COLORS.length - 1;
    }
    if (nextIndex !== null) {
      e.preventDefault();
      setDraftAvatarColor(AVATAR_COLORS[nextIndex]);
      setProfileError(null);
      swatchRefs.current[nextIndex]?.focus();
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (passwordSaving) return;

    let nextCurrErr: string | null = null;
    let nextNewErr: string | null = null;
    let nextConfirmErr: string | null = null;

    if (!currentPassword) {
      nextCurrErr = t("settings.security.currentRequired");
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      nextNewErr = t("settings.security.newLengthError");
    } else if (currentPassword && newPassword === currentPassword) {
      nextNewErr = t("settings.security.samePasswordError");
    }
    if (confirmPassword !== newPassword) {
      nextConfirmErr = t("settings.security.confirmMismatch");
    }

    setCurrentPasswordError(nextCurrErr);
    setNewPasswordError(nextNewErr);
    setConfirmPasswordError(nextConfirmErr);
    setPasswordFormError(null);

    if (nextCurrErr || nextNewErr || nextConfirmErr) {
      return;
    }

    setPasswordSaving(true);
    try {
      if (onChangePassword) {
        await onChangePassword({
          currentPassword,
          newPassword,
        });
      } else {
        await api.auth.changePassword({
          currentPassword,
          newPassword,
        });
      }
      if (!isMountedRef.current) return;
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setCurrentPasswordError(null);
      setNewPasswordError(null);
      setConfirmPasswordError(null);
      setPasswordFormError(null);
      pushToast({
        title: t("settings.security.passwordChangedToast"),
        tone: "success",
      });
    } catch (err) {
      if (!isMountedRef.current || isAbortError(err)) return;
      if (err instanceof ApiError) {
        const currErr = err.details?.currentPassword?.[0] ?? null;
        const newErr = err.details?.newPassword?.[0] ?? null;
        if (currErr || newErr) {
          setCurrentPasswordError(currErr);
          setNewPasswordError(newErr);
        } else if (err.code === "INVALID_CURRENT_PASSWORD") {
          setCurrentPasswordError(err.message);
        } else {
          setPasswordFormError(getErrorMessage(err));
        }
      } else {
        setPasswordFormError(getErrorMessage(err));
      }
    } finally {
      if (isMountedRef.current) {
        setPasswordSaving(false);
      }
    }
  };

  const canSubmitPassword =
    currentPassword.length > 0 &&
    newPassword.length > 0 &&
    confirmPassword.length > 0 &&
    !passwordSaving;

  return (
    <div className="space-y-8">
      {/* Section Header */}
      <div>
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {t("settings.profile.title")}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("settings.profile.description")}
        </p>
      </div>

      {/* Live Identity Summary Banner */}
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <Avatar
            data-testid="profile-live-avatar"
            name={liveDisplayName}
            color={draftAvatarColor}
            size="lg"
            className="shadow-[var(--shadow-sm)]"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-semibold text-foreground">
                {liveDisplayName}
              </span>
              {activeWorkspace && (
                <Badge
                  variant={
                    activeWorkspace.role === "admin" ? "brand" : "secondary"
                  }
                >
                  {getWorkspaceRoleLabel(activeWorkspace.role, locale)}
                </Badge>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {user.username && (
                <span className="truncate">{t("auth.username")} · {user.username}</span>
              )}
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{user.email}</span>
              </span>
              {joinedFormatted && (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t("settings.profile.joinedOn", { date: joinedFormatted })}
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Profile Edit Form */}
      <form onSubmit={handleProfileSubmit} className="space-y-5">
        {profileError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-xs text-destructive"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{profileError}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="settings-display-name">
            {t("settings.profile.displayName")}
          </Label>
          <Input
            id="settings-display-name"
            type="text"
            value={draftName}
            maxLength={100}
            disabled={profileSaving}
            placeholder={t("settings.profile.displayNamePlaceholder")}
            onChange={(e) => {
              setDraftName(e.target.value);
              if (profileError) setProfileError(null);
            }}
            className="max-w-md bg-card"
          />
          <p className="text-[11px] text-muted-foreground">
            {t("settings.profile.displayNameHint")}
          </p>
        </div>

        <div className="space-y-2">
          <span
            id="settings-avatar-color-label"
            className="block text-xs font-medium text-text-secondary"
          >
            {t("settings.profile.avatarColor")}
          </span>
          <div
            role="radiogroup"
            aria-labelledby="settings-avatar-color-label"
            aria-label={t("settings.profile.avatarColorAria")}
            className="flex flex-wrap items-center gap-2.5"
          >
            {AVATAR_COLORS.map((color, idx) => {
              const selected = idx === activeSwatchIndex;
              const isFocusable = idx === focusableSwatchIndex;
              return (
                <button
                  key={color}
                  ref={(el) => {
                    swatchRefs.current[idx] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={t("settings.profile.avatarColorOptionAria", {
                    color,
                  })}
                  tabIndex={isFocusable ? 0 : -1}
                  disabled={profileSaving}
                  onClick={() => {
                    setDraftAvatarColor(color);
                    if (profileError) setProfileError(null);
                  }}
                  onKeyDown={(e) => handleSwatchKeyDown(e, idx)}
                  style={{ backgroundColor: color }}
                  className={cn(
                    "flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white transition-transform outline-none hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
                    selected
                      ? "ring-2 ring-ring ring-offset-2 ring-offset-background"
                      : "ring-1 ring-black/10 dark:ring-white/15",
                  )}
                >
                  {selected && <Check className="h-4 w-4 stroke-[2.75]" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Button
            type="submit"
            disabled={!isProfileDirty || profileSaving}
          >
            {profileSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t("common.saveChanges")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={!isProfileDirty || profileSaving}
            onClick={handleResetProfile}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t("settings.profile.reset")}
          </Button>
        </div>
      </form>

      <Separator />

      {/* Security / Change Password Form */}
      <div className="space-y-5">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {t("settings.security.title")}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("settings.security.description")}
            </p>
          </div>
        </div>

        <form onSubmit={handlePasswordSubmit} className="max-w-md space-y-4">
          {passwordFormError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{passwordFormError}</span>
            </div>
          )}

          {/* Current password */}
          <div className="space-y-1.5">
            <Label htmlFor="settings-current-password">
              {t("settings.security.currentPassword")}
            </Label>
            <div className="relative">
              <Input
                id="settings-current-password"
                type={showCurrentPassword ? "text" : "password"}
                autoComplete="current-password"
                value={currentPassword}
                disabled={passwordSaving}
                aria-invalid={currentPasswordError ? true : undefined}
                aria-describedby={
                  currentPasswordError
                    ? "settings-current-password-error"
                    : undefined
                }
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (currentPasswordError) setCurrentPasswordError(null);
                  if (passwordFormError) setPasswordFormError(null);
                }}
                className="bg-card pr-9"
              />
              <button
                type="button"
                data-testid="toggle-current-password"
                aria-label={
                  showCurrentPassword
                    ? t("settings.security.hidePassword")
                    : t("settings.security.showPassword")
                }
                aria-pressed={showCurrentPassword}
                onClick={() => setShowCurrentPassword((v) => !v)}
                className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {showCurrentPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            {currentPasswordError && (
              <p
                id="settings-current-password-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {currentPasswordError}
              </p>
            )}
          </div>

          {/* New password */}
          <div className="space-y-1.5">
            <Label htmlFor="settings-new-password">
              {t("settings.security.newPassword")}
            </Label>
            <div className="relative">
              <Input
                id="settings-new-password"
                type={showNewPassword ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                disabled={passwordSaving}
                placeholder={t("settings.security.newPasswordPlaceholder")}
                aria-invalid={newPasswordError ? true : undefined}
                aria-describedby={
                  newPasswordError ? "settings-new-password-error" : undefined
                }
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (newPasswordError) setNewPasswordError(null);
                  if (passwordFormError) setPasswordFormError(null);
                }}
                className="bg-card pr-9"
              />
              <button
                type="button"
                data-testid="toggle-new-password"
                aria-label={
                  showNewPassword
                    ? t("settings.security.hidePassword")
                    : t("settings.security.showPassword")
                }
                aria-pressed={showNewPassword}
                onClick={() => setShowNewPassword((v) => !v)}
                className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {showNewPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            {newPasswordError && (
              <p
                id="settings-new-password-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {newPasswordError}
              </p>
            )}
          </div>

          {/* Confirm new password */}
          <div className="space-y-1.5">
            <Label htmlFor="settings-confirm-password">
              {t("settings.security.confirmPassword")}
            </Label>
            <div className="relative">
              <Input
                id="settings-confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                disabled={passwordSaving}
                aria-invalid={confirmPasswordError ? true : undefined}
                aria-describedby={
                  confirmPasswordError
                    ? "settings-confirm-password-error"
                    : undefined
                }
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (confirmPasswordError) setConfirmPasswordError(null);
                  if (passwordFormError) setPasswordFormError(null);
                }}
                className="bg-card pr-9"
              />
              <button
                type="button"
                data-testid="toggle-confirm-password"
                aria-label={
                  showConfirmPassword
                    ? t("settings.security.hidePassword")
                    : t("settings.security.showPassword")
                }
                aria-pressed={showConfirmPassword}
                onClick={() => setShowConfirmPassword((v) => !v)}
                className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {showConfirmPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            {confirmPasswordError && (
              <p
                id="settings-confirm-password-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {confirmPasswordError}
              </p>
            )}
          </div>

          <div className="pt-1">
            <Button type="submit" disabled={!canSubmitPassword}>
              {passwordSaving && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              {t("settings.security.updatePassword")}
            </Button>
          </div>
        </form>
      </div>

      {/* Session Footer Row */}
      {onLogout && (
        <>
          <Separator />
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                {t("settings.session.title")}
              </div>
              <p className="text-xs text-muted-foreground">
                {t("settings.session.description")}
              </p>
            </div>
            <Button
              type="button"
              variant="destructive-outline"
              onClick={onLogout}
            >
              <LogOut className="h-3.5 w-3.5" />
              {t("app.signOut")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
