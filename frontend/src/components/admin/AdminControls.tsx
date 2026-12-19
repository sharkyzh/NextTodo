import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { resolveFocusTarget } from "@/lib/focusRestore";
import type { AdminActions, AdminSnapshot, AdminTeam, AdminUser } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Inbox, Loader2, Search, Send, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { Section } from "./adminRoutes";

export interface AdminNavigateOptions {
  logFilter?: string;
  query?: string;
  anchor?: string;
}

interface AdminContextValue {
  data: AdminSnapshot;
  current: AdminUser;
  byId: Map<string, AdminUser>;
  teamsById: Map<string, AdminTeam>;
  busy: boolean;
  save: <K extends keyof AdminActions>(
    action: K,
    body: AdminActions[K],
    options?: { onCommitted?: () => void },
  ) => Promise<boolean>;
  reload: () => Promise<void>;
  testingMail: boolean;
  testMail: (to: string) => Promise<boolean>;
  navigate: (section: Section, id?: string, options?: AdminNavigateOptions) => void;
}

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin() {
  const context = useContext(AdminContext);
  if (!context) throw new Error("Missing admin context");
  const { locale, t } = useI18n();
  const { current, byId } = context;
  return {
    ...context,
    locale,
    t,
    root: current.role === "root",
    canEdit: current.role === "root" || current.role === "operator",
    name: (id: string) => byId.get(id)?.displayName ?? id,
    date: (value: string | null) => (value ? new Date(value).toLocaleString(locale) : "—"),
    limit: (value: number) => (value === -1 ? t("admin.unlimited") : String(value)),
  };
}

export function size(bytes: number) {
  if (bytes < 1000) return bytes + " B";
  if (bytes < 1_000_000) return (bytes / 1000).toFixed(1) + " KB";
  if (bytes < 1_000_000_000) return (bytes / 1_000_000).toFixed(1) + " MB";
  return (bytes / 1_000_000_000).toFixed(1) + " GB";
}

export function Panel({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 border-t border-border pt-5 first:border-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-text-secondary">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Details({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-5 gap-y-3 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-text-secondary">{label}</dt>
          <dd className="min-w-0 text-right tabular-nums wrap-anywhere">
            {value || (value === 0 ? 0 : "—")}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface TableHeaderConfig {
  label: string;
  align?: "left" | "right";
  className?: string;
  cellClassName?: string;
  mobileFullWidth?: boolean;
  sortActive?: boolean;
  sortDir?: "asc" | "desc";
  onSort?: () => void;
}

export function Table({
  headers,
  rows,
  empty,
}: {
  headers: (string | TableHeaderConfig)[];
  rows: { key: string | number; cells: ReactNode[]; selected?: boolean; onClick?: () => void }[];
  empty?: ReactNode;
}) {
  const { t } = useAdmin();
  const normalized = headers.map<TableHeaderConfig>((h) =>
    typeof h === "string" ? { label: h } : h,
  );
  const stack = normalized.length > 3;

  return (
    <Card className="min-w-0 overflow-auto rounded-xl shadow-[var(--shadow-sm)]">
      <table className={"w-full text-left text-sm tabular-nums" + (stack ? " max-md:block" : "")}>
        <thead
          className={
            "border-b border-border bg-muted/75 text-xs whitespace-nowrap text-text-secondary" +
            (stack ? " max-md:sr-only" : "")
          }
        >
          <tr>
            {normalized.map((col, i) => (
              <th
                scope="col"
                key={i}
                aria-sort={
                  col.onSort
                    ? col.sortActive
                      ? col.sortDir === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                    : undefined
                }
                className={cn("px-4 py-3 font-medium", col.align === "right" && "md:text-right", col.className)}
              >
                {col.onSort ? (
                  <button
                    type="button"
                    onClick={col.onSort}
                    className={cn(
                      "inline-flex items-center gap-1 rounded text-left font-medium transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                      col.align === "right" && "md:justify-end",
                    )}
                  >
                    <span>{col.label}</span>
                    {col.sortActive ? (
                      col.sortDir === "asc" ? (
                        <ArrowUp className="size-3.5 text-primary" aria-hidden="true" />
                      ) : (
                        <ArrowDown className="size-3.5 text-primary" aria-hidden="true" />
                      )
                    ) : (
                      <ArrowUpDown className="size-3 text-muted-foreground/70" aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  col.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={"divide-y divide-border" + (stack ? " max-md:block" : "")}>
          {!rows.length && (
            <tr className={stack ? "max-md:block" : undefined}>
              <td
                colSpan={normalized.length}
                className="max-md:block"
              >
                <div className="list-empty">
                  <div aria-hidden="true" className="list-empty-icon"><Inbox className="size-5" /></div>
                  {empty ?? t("admin.none")}
                </div>
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr
              key={row.key}
              onClick={row.onClick && ((event) => {
                // Keep the detail button as the focus target when the sheet closes.
                event.currentTarget.querySelector("button")?.focus({ preventScroll: true });
                row.onClick?.();
              })}
              className={cn(
                "transition-colors hover:bg-accent/50 focus-within:bg-accent/50",
                row.onClick && "cursor-pointer",
                stack && "max-md:grid max-md:grid-cols-2 max-md:gap-3 max-md:p-4",
                row.selected && "bg-brand-soft",
              )}
            >
              {row.cells.map((cell, i) => {
                const col = normalized[i];
                return (
                  <td
                    key={i}
                    className={cn(
                      "align-middle wrap-anywhere",
                      stack
                        ? "max-md:min-w-0 max-md:first:col-span-2 max-md:last:even:col-span-2 md:max-w-72 md:px-4 md:py-3"
                        : "px-4 py-3",
                      stack && col?.mobileFullWidth && "max-md:col-span-2",
                      col?.align === "right" && "md:text-right",
                      col?.cellClassName,
                    )}
                  >
                    {stack && (
                      <span
                        aria-hidden="true"
                        className="mb-1 block text-xs text-muted-foreground md:hidden"
                      >
                        {col?.label}
                      </span>
                    )}
                    {stack && col?.align === "right" ? (
                      <div className="max-md:text-right">{cell}</div>
                    ) : (
                      cell
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function PaginationBar({
  page,
  pageSize,
  total,
  summary,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  summary: string;
  onPageChange: (nextPage: number) => void;
}) {
  const { t } = useI18n();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-text-secondary tabular-nums">
      <span role="status">{summary}</span>
      {totalPages > 1 && (
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="max-sm:size-9 max-sm:p-0"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft className="size-3.5" aria-hidden="true" />
            <span className="max-sm:sr-only">{t("admin.prevPage")}</span>
          </Button>
          <span aria-live="polite">{t("admin.pageInfo", { page, totalPages })}</span>
          <Button
            variant="outline"
            size="sm"
            className="max-sm:size-9 max-sm:p-0"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            <span className="max-sm:sr-only">{t("admin.nextPage")}</span>
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}

export function StatusBadge({
  children,
  tone,
}: {
  children: ReactNode;
  tone: "success" | "warning" | "danger" | "neutral";
}) {
  const dot =
    tone === "success"
      ? "bg-success"
      : tone === "warning"
        ? "bg-warning"
        : tone === "danger"
          ? "bg-destructive"
          : "bg-muted-foreground";
  return (
    <Badge variant="secondary" className="gap-1.5 text-xs font-normal text-foreground">
      <span className={"size-1.5 rounded-full " + dot} aria-hidden="true" />
      {children}
    </Badge>
  );
}

export function MailTestForm({ unsaved = false }: { unsaved?: boolean }) {
  const { current, root, busy, testingMail, testMail, data: { diagnostics, smtp }, t } = useAdmin();
  const [recipient, setRecipient] = useState(() => current.email.includes("@") ? current.email : "");
  const [result, setResult] = useState<boolean | null>(null);
  const configVersion = useRef(0);
  const recipientId = useId();
  const disabled = unsaved || busy || testingMail;

  useEffect(() => {
    setResult(null);
    return () => {
      configVersion.current += 1;
    };
  }, [unsaved, smtp.host, smtp.port, smtp.from, smtp.user, smtp.passwordConfigured]);

  if (!root || !diagnostics.mailConfigured) return null;
  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const to = recipient.trim();
        if (!to || disabled) return;
        const version = configVersion.current;
        setResult(null);
        const sent = await testMail(to);
        if (version === configVersion.current) setResult(sent);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium text-foreground">{t("admin.testMailTitle")}</h3>
        <span role="status">
          {result !== null && !unsaved && (
            <StatusBadge tone={result ? "success" : "danger"}>
              {t(result ? "admin.testMailSuccess" : "admin.testMailFailed")}
            </StatusBadge>
          )}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-text-secondary">
        {t(unsaved ? "admin.testMailSaveFirst" : "admin.testMailDesc")}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56 space-y-1.5 sm:max-w-sm">
          <label htmlFor={recipientId} className="text-sm text-text-secondary">
            {t("admin.testMailRecipient")}
          </label>
          <Input
            id={recipientId}
            type="email"
            required
            maxLength={254}
            value={recipient}
            onChange={(event) => {
              setResult(null);
              setRecipient(event.target.value);
            }}
            placeholder={t("admin.testMailPlaceholder")}
            disabled={disabled}
            className="bg-background"
          />
        </div>
        <Button type="submit" size="md" variant="outline" disabled={disabled || !recipient.trim()}>
          {testingMail ? (
            <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          ) : (
            <Send className="size-4" aria-hidden="true" />
          )}
          {t(testingMail ? "admin.testMailSending" : "admin.testMailSend")}
        </Button>
      </div>
    </form>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const label = ariaLabel ?? placeholder ?? t("admin.search");
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        className={cn("h-9 bg-card pl-9 shadow-none max-lg:h-11", value && "pr-8")}
        aria-label={label}
        placeholder={placeholder ?? t("admin.search")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button
          type="button"
          aria-label={t("common.clear")}
          onClick={() => onChange("")}
          className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function useAdminOverlayFocus() {
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element | null>(null);
  function onOpenAutoFocus(event: Event) {
    event.preventDefault();
    opener.current = document.activeElement;
    heading.current?.focus({ preventScroll: true });
  }
  function onCloseAutoFocus(event: Event) {
    event.preventDefault();
    resolveFocusTarget([
      opener.current instanceof HTMLElement ? opener.current : null,
      () => document.querySelector<HTMLInputElement>('main input[type="search"]'),
    ])?.focus({ preventScroll: true });
  }
  return { heading, onOpenAutoFocus, onCloseAutoFocus };
}

export function DetailSheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const { t, busy } = useAdmin();
  const { heading, ...focus } = useAdminOverlayFocus();
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <SheetContent
        {...focus}
        showCloseButton
        closeLabel={t("common.close")}
        aria-describedby={undefined}
        className="max-w-xl max-sm:rounded-none"
      >
        <SheetTitle
          ref={heading}
          tabIndex={-1}
          className="shrink-0 truncate border-b border-border py-4 pr-12 pl-5 text-lg outline-none"
        >
          {title}
        </SheetTitle>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

export function AdminDialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const { t, busy } = useAdmin();
  const { heading, ...focus } = useAdminOverlayFocus();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        {...focus}
        showCloseButton
        closeLabel={t("common.close")}
        aria-describedby={undefined}
        className="block max-h-[90dvh] max-w-xl overflow-y-auto"
      >
        <DialogTitle
          ref={heading}
          tabIndex={-1}
          className="mb-5 pr-8 text-lg outline-none wrap-anywhere"
        >
          {title}
        </DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  detail,
  confirmLabel,
  cancelLabel,
  danger,
  busy = false,
  onConfirm,
  trigger,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  detail?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => Promise<boolean | void> | boolean | void;
  trigger?: ReactNode;
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const locked = busy || pending;
  const wasOpenRef = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);

  if (open && !wasOpenRef.current && typeof document !== "undefined") {
    const active = document.activeElement;
    openerRef.current =
      active instanceof HTMLElement && !active.closest('[data-slot="alert-dialog-content"]')
        ? active
        : null;
  }
  wasOpenRef.current = open;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && locked) return;
        onOpenChange(next);
      }}
    >
      {trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          if (trigger) {
            const activeTrigger = openerRef.current;
            if (
              activeTrigger &&
              activeTrigger.isConnected &&
              !activeTrigger.hasAttribute("disabled")
            ) {
              return;
            }
          }
          event.preventDefault();
          resolveFocusTarget([
            openerRef.current,
            () => document.querySelector<HTMLElement>('[data-slot="sheet-content"] [tabindex="-1"]'),
            () => document.querySelector<HTMLElement>('main input[type="search"]'),
          ])?.focus({ preventScroll: true });
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base wrap-anywhere">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-sm leading-relaxed wrap-anywhere">
            {description}
          </AlertDialogDescription>
          {detail && (
            <div className="mt-1 rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs text-foreground wrap-anywhere">
              {detail}
            </div>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={locked}>
            {cancelLabel ?? t("common.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button
              variant={danger ? "destructive" : "default"}
              disabled={locked}
              onClick={async (event) => {
                event.preventDefault();
                if (locked) return;
                setPending(true);
                try {
                  const result = await onConfirm();
                  if (result !== false) {
                    onOpenChange(false);
                  }
                } finally {
                  setPending(false);
                }
              }}
            >
              {confirmLabel ?? t("admin.confirm")}
            </Button>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function Confirm({
  label,
  target,
  description,
  run,
  danger,
  disabled,
  size: buttonSize,
}: {
  label: string;
  target: string;
  description?: ReactNode;
  run: () => Promise<boolean>;
  danger?: boolean;
  disabled?: boolean;
  size?: ButtonProps["size"];
}) {
  const [open, setOpen] = useState(false);
  const { busy, t } = useAdmin();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title={label}
      description={description ?? t("admin.confirmAction")}
      detail={target}
      danger={danger}
      busy={busy}
      onConfirm={run}
      trigger={
        <Button
          variant={danger ? "destructive-outline" : "outline"}
          size={buttonSize}
          disabled={disabled || busy}
        >
          {label}
        </Button>
      }
    />
  );
}

export type Limit =
  | "createLimit"
  | "joinLimit"
  | "memberLimit"
  | "userMb"
  | "teamMb"
  | "totalMb"
  | "fileMb"
  | "inviteDays"
  | "inviteUses"
  | "warningPercent";

export function LimitField({
  name,
  value,
  inherit,
  onValueChange,
  disabled,
  readOnly,
}: {
  name: Limit;
  value: number | string | null;
  inherit?: number;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  readOnly?: boolean;
}) {
  const { limit, t } = useAdmin();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const max =
    name === "fileMb"
      ? 10
      : name === "warningPercent"
        ? 100
        : name === "inviteDays"
          ? 3650
          : 1000000;
  const min = name === "fileMb" || name === "warningPercent" ? 1 : -1;
  const noZero = name === "memberLimit" || name === "inviteUses" || name === "inviteDays";
  const unit =
    name === "fileMb" || name === "userMb" || name === "teamMb" || name === "totalMb"
      ? "MB"
      : name === "warningPercent"
        ? "%"
        : name === "inviteDays"
          ? t("admin.unitDays")
          : name === "inviteUses"
            ? t("admin.unitUses")
            : null;
  const placeholder =
    inherit !== undefined ? t("admin.inheritGlobal", { value: limit(inherit) }) : undefined;

  const isControlled = onValueChange !== undefined;

  useEffect(() => {
    if (!isControlled || !inputRef.current) return;
    const str = value === null ? "" : String(value).trim();
    const invalidZero = noZero && str !== "" && Number(str) === 0;
    inputRef.current.setCustomValidity(invalidZero ? t("admin.noZero") : "");
  }, [isControlled, value, noZero, t]);

  if (readOnly) {
    return (
      <dl className="space-y-1.5 text-sm">
        <dt className="text-text-secondary">{t(`admin.${name}`)}</dt>
        <dd className="font-medium tabular-nums">
          {value == null ? placeholder : limit(Number(value))}
        </dd>
      </dl>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 text-sm text-text-secondary">
      <label htmlFor={inputId} className="text-sm text-text-secondary">
        {t(`admin.${name}`)}
      </label>
      <div className="relative flex items-center">
        <Input
          ref={inputRef}
          id={inputId}
          name={name}
          type="number"
          step={1}
          min={min}
          max={max}
          disabled={disabled}
          className={cn("bg-background tabular-nums max-md:h-11", unit && "pr-12")}
          required={inherit === undefined}
          {...(isControlled
            ? { value: value === null ? "" : String(value) }
            : { defaultValue: value ?? "" })}
          placeholder={placeholder}
          onChange={({ target }) => {
            target.setCustomValidity(
              noZero && target.valueAsNumber === 0 ? t("admin.noZero") : "",
            );
            onValueChange?.(target.value);
          }}
        />
        {unit && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 text-xs text-muted-foreground"
          >
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}

export function readLimit(form: FormData, name: Limit) {
  const field = form.get(name);
  return field ? Number(field) : null;
}
