import type { AppUser, appUserRoles, appUserStatuses } from "@workspace/db";

export type PanelKey = "user" | "project_desk" | "admin";
export type PanelRole = (typeof appUserRoles)[number];
export type PanelStatus = (typeof appUserStatuses)[number];

export function canAccessPanel(
  role: PanelRole,
  status: PanelStatus,
  panel: PanelKey,
): boolean {
  if (status !== "active") return false;
  if (panel === "user") return true;
  if (role === "super_admin") return true;
  if (panel === "project_desk") return role === "project_owner";
  return role === "admin";
}

export function panelAccessForUser(
  user: Pick<AppUser, "role" | "status">,
  panel: PanelKey,
): boolean {
  return canAccessPanel(user.role, user.status, panel);
}
