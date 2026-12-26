export type SettingsSectionId =
  | "profile"
  | "appearance"
  | "preferences"
  | "notifications"
  | "mcp"
  | "shortcuts"
  | "workspaces"
  | "transfer"
  | "about";

export const SETTINGS_SECTIONS: readonly SettingsSectionId[] = [
  "profile",
  "appearance",
  "preferences",
  "notifications",
  "mcp",
  "shortcuts",
  "workspaces",
  "transfer",
  "about",
];

export const SETTINGS_BASE_HASH = "#/settings";

export type TeamSection = "general" | "members" | "push";
export type TeamDestination = TeamSection | "create" | "join";

export function getTeamHash(section: TeamSection) {
  return section === "general" ? "#/team" : `#/team/${section}`;
}

export function isSettingsSectionId(value: string): value is SettingsSectionId {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

export function getSettingsHash(section?: SettingsSectionId): string {
  return section ? `${SETTINGS_BASE_HASH}/${section}` : SETTINGS_BASE_HASH;
}

export function parseSettingsHash(hash: string): {
  open: boolean;
  section: SettingsSectionId;
  teamSection?: TeamSection;
} {
  const team = /^#\/team(?:\/(members|push))?\/?$/.exec(hash);
  if (team) {
    const section = team[1];
    return {
      open: true,
      section: "workspaces",
      teamSection: section === "members" || section === "push" ? section : "general",
    };
  }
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
