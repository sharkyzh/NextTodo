import { useState, type ComponentProps } from "react";
import { TeamSettingsPage } from "@/components/settings/TeamSettingsPage";
import type { TeamSection } from "@/components/settings/settingsNav";

type Props = Pick<ComponentProps<typeof TeamSettingsPage>,
  "user" | "workspace" | "members" | "onWorkspaceUpdated" | "onLeftWorkspace" | "onMembersChanged"
> & { initialSection?: TeamSection };

export function TeamPageFixture({ initialSection = "general", ...props }: Props) {
  const [section, setSection] = useState(initialSection);
  return (
    <TeamSettingsPage
      {...props}
      section={section}
      onSelectSection={setSection}
      workspaces={[props.workspace]}
      onSelectWorkspace={() => {}}
      onOpenAction={() => {}}
      onBack={() => {}}
      sidebarCollapsedDesktop={false}
      onOpenMobileSidebar={() => {}}
      onExpandDesktopSidebar={() => {}}
    />
  );
}
