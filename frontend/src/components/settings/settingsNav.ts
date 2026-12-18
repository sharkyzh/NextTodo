export type SettingsSectionId =
  | "profile"
  | "appearance"
  | "preferences"
  | "notifications"
  | "shortcuts"
  | "workspaces"
  | "about";

export const SETTINGS_SECTIONS: readonly SettingsSectionId[] = [
  "profile",
  "appearance",
  "preferences",
  "notifications",
  "shortcuts",
  "workspaces",
  "about",
];

export const SETTINGS_BASE_HASH = "#/settings";

export function isSettingsSectionId(value: string): value is SettingsSectionId {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

export function getSettingsHash(section?: SettingsSectionId): string {
  return section ? `${SETTINGS_BASE_HASH}/${section}` : SETTINGS_BASE_HASH;
}

export function parseSettingsHash(hash: string): {
  open: boolean;
  section: SettingsSectionId;
} {
  if (hash === SETTINGS_BASE_HASH || hash === `${SETTINGS_BASE_HASH}/`) {
    return { open: true, section: "profile" };
  }
  if (hash.startsWith(`${SETTINGS_BASE_HASH}/`)) {
    const raw = hash.slice(`${SETTINGS_BASE_HASH}/`.length).split(/[/?#]/)[0];
    if (isSettingsSectionId(raw)) {
      return { open: true, section: raw };
    }
    return { open: true, section: "profile" };
  }
  return { open: false, section: "profile" };
}
