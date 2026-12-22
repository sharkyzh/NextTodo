import { useEffect, useLayoutEffect, useRef, type ComponentProps, type ReactNode, type Ref } from "react";
import { VisuallyHidden } from "radix-ui";
import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { useOptionalTheme } from "@/lib/theme";
import {
  isFocusableLiveElement,
  resolveFocusTarget,
  restoreFocusIfLost,
  type FocusTargetResolver,
} from "@/lib/focusRestore";
import { useIsDesktop } from "@/lib/useMediaQuery";
import type { CollapseMode } from "@/lib/useDesktopSidebar";
import { cn } from "@/lib/utils";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div data-glass-canvas="root" className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      {children}
    </div>
  );
}

export function AppMain({ hidden, children }: { hidden?: boolean; children: ReactNode }) {
  return (
    <main hidden={hidden} className={hidden ? undefined : "flex min-w-0 flex-1 flex-col overflow-hidden"}>
      {children}
    </main>
  );
}

export const sidebarItemClass = "group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-text-secondary outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-[current=page]:bg-active-surface aria-[current=page]:font-medium aria-[current=page]:text-foreground";

export const sidebarStyles = {
  switcher: "flex min-w-0 flex-1 items-center justify-between gap-1 rounded-lg py-1.5 pr-1 pl-2 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50",
  search: "h-8 bg-card text-xs font-normal hover:bg-accent",
  shortcut: "rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[10px] font-medium text-muted-foreground",
  navigation: "min-h-0 flex-1 overflow-y-auto px-3 py-1",
  group: "mt-2.5 space-y-0.5 border-t border-border/70 pt-2.5",
  heading: "mb-1 px-2 text-[11px] font-medium tracking-wide text-muted-foreground",
  footer: "border-t border-border px-3 py-2.5",
  account: "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm text-foreground outline-none transition-colors hover:bg-accent focus-visible:bg-accent data-[state=open]:bg-accent max-lg:h-11",
};

export function AppSidebar({
  title, desktopMode, isOpenMobile, onCloseMobile, mobileReturnFocusTo,
  onBeforeRestoreFocus, children,
}: {
  title: string;
  desktopMode: "expanded" | CollapseMode;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  mobileReturnFocusTo?: FocusTargetResolver;
  onBeforeRestoreFocus?: () => boolean;
  children: (isDesktop: boolean, icons: boolean) => ReactNode;
}) {
  const isDesktopViewport = useIsDesktop();
  const mobileOpenerRef = useRef<HTMLElement | null>(null);
  const wasMobileOpenRef = useRef(false);
  const mobileDrawerOpen = isOpenMobile && !isDesktopViewport;
  const liquidGlassEnabled = useOptionalTheme()?.liquidGlassEnabled;
  const desktopSidebarRef = useRef<HTMLElement>(null);
  const previousSelection = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    const sidebar = desktopSidebarRef.current;
    const previous = previousSelection.current;
    const current = isDesktopViewport && liquidGlassEnabled
      ? sidebar?.querySelector<HTMLButtonElement>('[data-sidebar-nav] button[aria-current="page"]') ?? null
      : null;
    previousSelection.current = current;
    if (!current || !previous || previous === current || !sidebar?.contains(previous)) return;
    // Only move the glass layer. Unsupported browsers keep the static highlight.
    if (
      typeof KeyframeEffect === "undefined" ||
      !("pseudoElement" in KeyframeEffect.prototype) ||
      !window.matchMedia("(prefers-reduced-motion: no-preference) and (forced-colors: none)").matches
    ) return;

    const from = previous.getBoundingClientRect();
    const to = current.getBoundingClientRect();
    if (!from.width || !to.width) return;
    const dy = from.top - to.top;
    const widthRatio = from.width / to.width;
    current.animate([
      { transform: `translateY(${dy}px) scaleX(${widthRatio})` },
      { transform: `translateY(${dy / 2}px) scale(${(1 + widthRatio) / 2}, 1.09)` },
      { transform: "none" },
    ], { pseudoElement: "::before", duration: 220, easing: "cubic-bezier(0.22, 0.7, 0.3, 1)" });
  });

  if (mobileDrawerOpen && !wasMobileOpenRef.current) {
    const active =
      typeof document !== "undefined" ? document.activeElement : null;
    mobileOpenerRef.current = isFocusableLiveElement(active) ? active : null;
  }
  wasMobileOpenRef.current = mobileDrawerOpen;

  useEffect(() => {
    if (isDesktopViewport && isOpenMobile) {
      onCloseMobile();
    }
  }, [isDesktopViewport, isOpenMobile, onCloseMobile]);

  const renderSidebarContent = (isDesktop: boolean, icons = false) => (
    <aside
      ref={isDesktop ? desktopSidebarRef : undefined}
      data-sidebar-surface={isDesktop ? "desktop" : "mobile"}
      className={cn("flex h-full flex-col border-r border-border bg-sidebar select-none", icons ? "w-14" : "w-64")}
    >
      {children(isDesktop, icons)}
    </aside>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <div
        data-viewport-only="desktop"
        data-sidebar-shell="desktop"
        className={cn(
          "hidden h-full shrink-0 overflow-clip lg:block motion-safe:transition-[width] motion-safe:duration-200",
          desktopMode === "expanded" ? "w-64" : desktopMode === "icons" ? "w-14" : "w-0",
        )}
      >
        {desktopMode !== "hidden" && renderSidebarContent(true, desktopMode === "icons")}
      </div>

      {/* Mobile off-canvas drawer */}
      <Sheet
        open={mobileDrawerOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onCloseMobile();
        }}
      >
        <SheetContent
          side="left"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (onBeforeRestoreFocus?.()) {
              event.preventDefault();
              return;
            }
            const target = resolveFocusTarget([
              mobileOpenerRef.current,
              mobileReturnFocusTo,
            ]);
            if (target) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          className="w-64 p-0 lg:hidden"
        >
          <VisuallyHidden.Root>
            <SheetTitle>{title}</SheetTitle>
          </VisuallyHidden.Root>
          {renderSidebarContent(false)}
        </SheetContent>
      </Sheet>
    </>
  );
}

export function toggleSidebar(change: () => void, next: "expand" | "collapse") {
  change();
  requestAnimationFrame(() => {
    // The task header stays mounted while the settings page is active.
    restoreFocusIfLost(Array.from(document.querySelectorAll<HTMLButtonElement>(`[data-sidebar-trigger="${next}"]`)));
  });
}

export function SidebarIcon({
  label, hint = label, dot, className, children, ...props
}: ComponentProps<"button"> & { label: string; hint?: ReactNode; dot?: "danger" | "warning" }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            "relative grid size-9 shrink-0 place-items-center rounded-lg text-text-secondary transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 [&>svg]:size-[18px]",
            "aria-[current=page]:bg-active-surface aria-[current=page]:text-primary aria-pressed:bg-active-surface aria-pressed:text-primary",
            className,
          )}
          {...props}
        >
          {children}
          {dot && <span aria-hidden="true" className={cn("absolute top-1 right-1 size-1.5 rounded-full", dot === "danger" ? "bg-destructive" : "bg-warning")} />}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{hint}</TooltipContent>
    </Tooltip>
  );
}

export function SidebarRail({ title, onExpand, expandRef, children }: {
  title: string;
  onExpand: () => void;
  expandRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <>
      <SidebarIcon
        ref={expandRef}
        label={t("header.expandSidebar")}
        data-sidebar-trigger="expand"
        className="mx-auto my-2"
        onFocus={event => {
          if (!event.currentTarget.matches(":focus-visible")) event.preventDefault();
        }}
        onClick={() => toggleSidebar(onExpand, "collapse")}
      >
        <PanelLeftOpen />
      </SidebarIcon>
      <nav data-sidebar-nav="" aria-label={title} className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-1 [scrollbar-width:none]">
        {children}
      </nav>
    </>
  );
}

export function SidebarToggle({ isDesktop, onToggleCollapseDesktop, onCloseMobile }: {
  isDesktop: boolean;
  onToggleCollapseDesktop: () => void;
  onCloseMobile: () => void;
}) {
  const { t } = useI18n();
  return isDesktop ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          data-sidebar-trigger="collapse"
          onClick={() => toggleSidebar(onToggleCollapseDesktop, "expand")}
          aria-label={t("sidebar.collapse")}
          className="hidden lg:inline-flex"
        >
          <PanelLeftClose className="h-4 w-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t("sidebar.collapse")}</TooltipContent>
    </Tooltip>
  ) : (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={onCloseMobile}
      aria-label={t("sidebar.close")}
      className="lg:hidden"
    >
      <X className="h-4 w-4" />
    </Button>
  );
}

export function AppHeader({
  title, description, count, projectColor, isCalendar, showMobileDescription, withFilters,
  sidebarCollapsedDesktop, onExpandDesktopSidebar, onOpenMobileSidebar,
  mobileMenuTriggerRef, expandSidebarTriggerRef, headingRef, actions, children,
}: {
  title: string;
  description: ReactNode;
  count?: ReactNode;
  projectColor?: string;
  isCalendar?: boolean;
  showMobileDescription?: boolean;
  withFilters?: boolean;
  sidebarCollapsedDesktop: boolean;
  onExpandDesktopSidebar: () => void;
  onOpenMobileSidebar: () => void;
  mobileMenuTriggerRef?: Ref<HTMLButtonElement>;
  expandSidebarTriggerRef?: Ref<HTMLButtonElement>;
  headingRef?: Ref<HTMLHeadingElement>;
  actions: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <header className="max-h-[60dvh] shrink-0 overflow-y-auto">
      <div
        data-glass-surface="header"
        data-calendar-header={isCalendar || undefined}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-border px-4 backdrop-blur-sm max-[380px]:gap-x-1.5 max-[380px]:px-2 sm:px-6",
          "min-h-16 bg-sidebar bg-linear-to-r from-primary/3 via-transparent to-info/3 py-[9px] md:min-h-[76px] md:py-[13px] dark:from-primary/10 dark:to-info/10 glass:bg-none",
          withFilters && "md:grid-cols-[minmax(0,1fr)_auto_auto] md:gap-x-2",
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5 max-[380px]:gap-1.5 md:gap-3">
          <Button
            ref={mobileMenuTriggerRef}
            variant="outline"
            size="icon-sm"
            data-viewport-only="mobile"
            onClick={onOpenMobileSidebar}
            aria-label={t("header.openNavAria")}
            className="size-11 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </Button>

          {sidebarCollapsedDesktop && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  ref={expandSidebarTriggerRef}
                  variant="outline"
                  size="icon-sm"
                  data-viewport-only="desktop"
                  data-sidebar-trigger="expand"
                  onClick={() => toggleSidebar(onExpandDesktopSidebar, "collapse")}
                  aria-label={t("header.expandSidebar")}
                  className="hidden size-10 lg:inline-flex"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("header.expandSidebar")}</TooltipContent>
            </Tooltip>
          )}

          <div className="min-w-0">
            <div className={cn("flex items-center gap-x-2 gap-y-0.5", withFilters && "flex-wrap")}>
              <h1
                ref={headingRef}
                tabIndex={headingRef ? -1 : undefined}
                title={title}
                className="truncate text-[19px] font-bold tracking-tight text-foreground focus:outline-none max-[380px]:text-[17px] md:text-[22px] md:leading-7"
              >
                {projectColor && (
                  <span className="mr-2 inline-block size-3 rounded-full align-middle" style={{ backgroundColor: projectColor }} />
                )}
                {title}
              </h1>
              {count != null && (
                <Badge variant="brand" className={cn(
                  "min-w-6 max-w-full justify-center text-xs whitespace-normal tabular-nums",
                  !withFilters && "max-[380px]:sr-only",
                )}>
                  {count}
                </Badge>
              )}
            </div>
            <p
              className={cn(
                "truncate",
                "mt-0.5 text-[13px] leading-[18px] text-text-secondary md:mt-[3px]",
                !showMobileDescription && "max-md:sr-only",
              )}
            >
              {description}
            </p>
          </div>
        </div>
        {actions}
      </div>
      {children}
    </header>
  );
}
