import type { AppUser, appUserRoles, appUserStatuses } from "@workspace/db";

export type PanelKey = "user" | "project_desk" | "admin";
export type PanelRole = (typeof appUserRoles)[number];
export type PanelStatus = (typeof appUserStatuses)[number];

export function hasProjectDeskAccess(
  user: Pick<AppUser, "role" | "status" | "projectDeskAccess">,
): boolean {
  return user.status === "active" && (
    user.role === "project_owner"
    || user.role === "super_admin"
    || (user.role === "admin" && user.projectDeskAccess)
  );
}

export function canAccessPanel(
  role: PanelRole,
  status: PanelStatus,
  panel: PanelKey,
  projectDeskAccess = false,
): boolean {
  if (status !== "active") return false;
  if (panel === "user") return true;
  if (role === "super_admin") return true;
  if (panel === "project_desk") return role === "project_owner" || (role === "admin" && projectDeskAccess);
  return role === "admin";
}

export function panelAccessForUser(
  user: Pick<AppUser, "role" | "status" | "projectDeskAccess">,
  panel: PanelKey,
): boolean {
  if (panel === "project_desk") return hasProjectDeskAccess(user);
  return canAccessPanel(user.role, user.status, panel);
}
