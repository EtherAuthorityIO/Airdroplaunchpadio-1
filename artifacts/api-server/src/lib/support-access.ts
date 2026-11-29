export function isSupportAdministrator(role: string): boolean {
  return role === "admin" || role === "super_admin";
}

export function canAccessSupportConversation(
  accountId: string,
  role: string,
  conversationOwnerId: string,
): boolean {
  return accountId === conversationOwnerId || isSupportAdministrator(role);
}
