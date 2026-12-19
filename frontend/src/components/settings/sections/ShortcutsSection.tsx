import type { SmartView } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { getSmartViewMeta } from "@/lib/taskMeta";
import { SettingsCard } from "../SettingsCard";

interface ShortcutItem {
  label: string;
  keys: string[];
  joiner?: "+" | " ";
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

function KeyCap({ children }: { children: string }) {
  return (
    <kbd className="inline-flex min-w-[24px] items-center justify-center rounded-md border border-border bg-sidebar px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground shadow-[0_1px_0_var(--border-strong)]">
      {children}
    </kbd>
  );
}

const SMART_VIEW_SHORTCUTS: readonly { view: SmartView; key: string }[] = [
  { view: "inbox", key: "1" },
  { view: "today", key: "2" },
  { view: "upcoming", key: "3" },
  { view: "all", key: "4" },
  { view: "completed", key: "5" },
  { view: "archived", key: "6" },
];

export function ShortcutsSection() {
  const { locale, t } = useI18n();

  const groups: ShortcutGroup[] = [
    {
      title: t("settings.shortcuts.groupGlobal"),
      items: [
        {
          label: t("settings.shortcuts.openPalette"),
          keys: ["Ctrl / ⌘", "K"],
          joiner: "+",
        },
        {
          label: t("settings.shortcuts.quickAdd"),
          keys: ["N"],
        },
        {
          label: t("settings.shortcuts.dismiss"),
          keys: ["Esc"],
        },
      ],
    },
    {
      title: t("settings.shortcuts.groupViews"),
      items: SMART_VIEW_SHORTCUTS.map(({ view, key }) => ({
        label: getSmartViewMeta(view, locale).label,
        keys: [key],
      })),
    },
    {
      title: t("settings.shortcuts.groupLayout"),
      items: [
        {
          label: t("settings.shortcuts.toggleView"),
          keys: ["V"],
        },
      ],
    },
    {
      title: t("settings.shortcuts.groupDnd"),
      items: [
        {
          label: t("settings.shortcuts.dndPickDrop"),
          keys: [t("settings.shortcuts.keySpace")],
        },
        {
          label: t("settings.shortcuts.dndMove"),
          keys: ["↑", "↓"],
          joiner: " ",
        },
        {
          label: t("settings.shortcuts.dndCancel"),
          keys: ["Esc"],
        },
      ],
    },
  ];

  return (
    <div className="space-y-5">
      {/* Section Header */}
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {t("settings.shortcuts.title")}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("settings.shortcuts.description")}
        </p>
      </div>

      {/* Grouped Shortcut Reference */}
      <div className="space-y-4">
        {groups.map((group) => (
          <SettingsCard key={group.title} className="space-y-3">
            <h3 className="text-base font-semibold text-foreground">
              {group.title}
            </h3>
            <div className="divide-y divide-border border-t border-border">
              {group.items.map((item) => (
                <div
                  key={`${group.title}-${item.label}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2.5 last:pb-0"
                >
                  <span className="text-sm text-foreground">{item.label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {item.keys.map((keyLabel, idx) => (
                      <span
                        key={`${keyLabel}-${idx}`}
                        className="inline-flex items-center gap-1"
                      >
                        {idx > 0 && item.joiner === "+" && (
                          <span
                            aria-hidden="true"
                            className="text-[11px] text-muted-foreground"
                          >
                            +
                          </span>
                        )}
                        <KeyCap>{keyLabel}</KeyCap>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </SettingsCard>
        ))}
      </div>
    </div>
  );
}
