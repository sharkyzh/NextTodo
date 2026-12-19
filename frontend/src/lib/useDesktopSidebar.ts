import { useState } from "react";

type Area = "workspace" | "admin";
export type CollapseMode = "icons" | "hidden";
export interface SidebarPreferences {
  area: Area;
  modes: Record<Area, CollapseMode>;
  setMode: (area: Area, mode: CollapseMode) => void;
}

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Keep the in-memory setting when browser storage is unavailable.
  }
}

export function useDesktopSidebar(userId: string, area: Area) {
  const prefix = `nexttodo.sidebar.${userId}.`;
  const collapsedKey = prefix + area + ".collapsed";
  function load() {
    const mode = (key: Area): CollapseMode =>
      read(prefix + key + ".mode") === "hidden" ? "hidden" : "icons";
    return {
      collapsedKey,
      collapsed: read(collapsedKey) === "true",
      modes: { workspace: mode("workspace"), admin: mode("admin") },
    };
  }

  const [state, setState] = useState(load);
  if (state.collapsedKey !== collapsedKey) setState(load());

  const preferences: SidebarPreferences = {
    area,
    modes: state.modes,
    setMode(target, mode) {
      write(prefix + target + ".mode", mode);
      setState(prev => ({ ...prev, modes: { ...prev.modes, [target]: mode } }));
    },
  };

  return {
    preferences,
    collapsed: state.collapsed,
    hidden: state.collapsed && state.modes[area] === "hidden",
    setCollapsed(collapsed: boolean) {
      write(collapsedKey, String(collapsed));
      setState(prev => ({ ...prev, collapsed }));
    },
  };
}
