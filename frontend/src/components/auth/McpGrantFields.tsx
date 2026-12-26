import type { McpGrant, McpScope, WorkspaceSummaryDto } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const emptyMcpGrant: McpGrant = { workspaceId: "", scopes: ["tasks:read"], consent: false };

interface McpGrantFieldsProps {
  workspaces: WorkspaceSummaryDto[];
  permissions: McpScope[];
  value: McpGrant;
  onChange: (value: McpGrant) => void;
  disabled: boolean;
}

export function McpGrantFields({ workspaces, permissions, value, onChange, disabled }: McpGrantFieldsProps) {
  const { t } = useI18n();
  const { workspaceId, scopes, consent } = value;
  const workspace = workspaces.find(w => w.id === workspaceId);

  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-4 text-sm">
      <div className="grid min-w-0 gap-1.5">
        {t("mcp.workspace")}
        <Select value={workspace?.id ?? ""} disabled={disabled}
          onValueChange={id => onChange({ ...emptyMcpGrant, workspaceId: id })}>
          <SelectTrigger aria-label={t("mcp.workspace")} className="w-full min-w-0 max-lg:min-h-11 pointer-coarse:min-h-11">
            <SelectValue placeholder={t("mcp.choose")} />
          </SelectTrigger>
          <SelectContent>
            {workspaces.map(w => <SelectItem key={w.id} value={w.id} className="max-lg:min-h-11 pointer-coarse:min-h-11">{w.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <fieldset className="grid min-w-0 gap-x-3 sm:grid-cols-2">
        <legend className="mb-1 font-medium">{t("mcp.scopes")}</legend>
        {permissions.map(scope => (
          <label key={scope} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-4 shrink-0 accent-primary" disabled={scope === "tasks:read"}
              checked={scopes.includes(scope)} onChange={e => onChange({
                workspaceId, consent: false,
                scopes: e.target.checked ? [...scopes, scope] : scopes.filter(s => s !== scope),
              })} />
            {t(`mcp.${scope}`)}
          </label>
        ))}
      </fieldset>
      <label className="flex items-start gap-2 rounded-lg bg-muted p-3 text-xs leading-5 text-text-secondary">
        <input required type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={consent}
          onChange={e => onChange({ ...value, consent: e.target.checked })} />
        {t("mcp.consent")}
      </label>
    </fieldset>
  );
}
