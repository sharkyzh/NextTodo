import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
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

export function AppSidebar({
  title, isCollapsedDesktop, isOpenMobile, onCloseMobile, mobileReturnFocusTo,
  onBeforeRestoreFocus, children,
}: {
  title: string;
  isCollapsedDesktop: boolean;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  mobileReturnFocusTo?: FocusTargetResolver;
  onBeforeRestoreFocus?: () => boolean;
  children: (isDesktop: boolean) => ReactNode;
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

  const renderSidebarContent = (isDesktop: boolean) => (
    <aside
      ref={isDesktop ? desktopSidebarRef : undefined}
      data-sidebar-surface={isDesktop ? "desktop" : "mobile"}
      className="flex h-full w-64 flex-col border-r border-border bg-sidebar select-none"
    >
      {children(isDesktop)}
    </aside>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      {!isCollapsedDesktop && (
        <div
          data-viewport-only="desktop"
          data-sidebar-shell="desktop"
          className="hidden h-full shrink-0 lg:block"
        >
          {renderSidebarContent(true)}
        </div>
      )}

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

function toggleSidebar(change: () => void, next: "expand" | "collapse") {
  change();
  requestAnimationFrame(() => {
    restoreFocusIfLost([() => document.querySelector<HTMLButtonElement>(`[data-sidebar-trigger="${next}"]`)]);
  });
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
  title, description, count, projectColor, isCalendar, showMobileDescription,
  sidebarCollapsedDesktop, onExpandDesktopSidebar, onOpenMobileSidebar,
  mobileMenuTriggerRef, expandSidebarTriggerRef, actions, children,
}: {
  title: string;
  description: ReactNode;
  count?: ReactNode;
  projectColor?: string;
  isCalendar?: boolean;
  showMobileDescription?: boolean;
  sidebarCollapsedDesktop: boolean;
  onExpandDesktopSidebar: () => void;
  onOpenMobileSidebar: () => void;
  mobileMenuTriggerRef?: Ref<HTMLButtonElement>;
  expandSidebarTriggerRef?: Ref<HTMLButtonElement>;
  actions: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <header
      data-glass-surface="header"
      data-calendar-header={isCalendar || undefined}
      className="max-h-[60dvh] shrink-0 overflow-y-auto border-b border-border bg-background/95 px-4 py-1.5 backdrop-blur-sm sm:px-6 md:min-h-[72px] md:py-3"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-start md:gap-x-2">
        <div className="flex min-w-0 items-center gap-2.5 md:items-start">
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
                  className="mt-0.5 hidden lg:inline-flex"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("header.expandSidebar")}</TooltipContent>
            </Tooltip>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h1 title={title} className="truncate text-xl font-semibold tracking-tight text-foreground md:text-[22px] md:leading-7">
                {projectColor && (
                  <span className="mr-2 inline-block size-3 rounded-full align-middle" style={{ backgroundColor: projectColor }} />
                )}
                {title}
              </h1>
              {count != null && (
                <Badge variant="brand" className="min-w-6 max-w-full justify-center text-xs whitespace-normal tabular-nums">
                  {count}
                </Badge>
              )}
            </div>
            <p
              className={cn(
                "mt-0.5 truncate text-xs text-muted-foreground",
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
