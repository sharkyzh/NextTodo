import { useLayoutEffect, useRef } from "react";

export function useSlidingTabs(activeValue: string | undefined) {
  const tabsRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const tabs = tabsRef.current;
    const active = tabs?.querySelector<HTMLButtonElement>('button[aria-checked="true"], button[aria-selected="true"]');
    if (!tabs || !active) return;

    const alignUnderline = () => {
      tabs.style.setProperty("--sliding-tab-x", `${active.offsetLeft}px`);
      tabs.style.setProperty("--sliding-tab-width", `${active.offsetWidth}px`);
    };
    alignUnderline();

    // A preceding tab can shift the active one when its label or count changes.
    const observer = new ResizeObserver(alignUnderline);
    tabs.querySelectorAll("button").forEach((button) => observer.observe(button, { box: "border-box" }));
    return () => observer.disconnect();
  }, [activeValue]);

  return tabsRef;
}
