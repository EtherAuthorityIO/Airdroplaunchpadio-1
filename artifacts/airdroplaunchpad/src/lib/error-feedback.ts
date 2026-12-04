const SECRET_ASSIGNMENT = /(\b[\w-]*(?:token|secret|api[_-]?key|password|passwd|authorization|cookie)[\w-]*\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi;
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null;
}

export function safeErrorDetails(value: unknown): string {
  const root = asRecord(value);
  const response = asRecord(root?.data);
  const apiError = asRecord(response?.error);
  const nestedError = asRecord(root?.error);
  const message = typeof apiError?.message === 'string'
    ? apiError.message
    : typeof nestedError?.message === 'string'
      ? nestedError.message
      : typeof root?.message === 'string'
        ? root.message
        : typeof value === 'string'
          ? value
          : '';
  const code = typeof apiError?.code === 'string' ? apiError.code : undefined;
  const requestId = typeof apiError?.requestId === 'string' ? apiError.requestId : undefined;
  const safeMessage = message
    .replace(CONTROL_CHARACTERS, ' ')
    .replace(BEARER_TOKEN, 'Bearer [redacted]')
    .replace(SECRET_ASSIGNMENT, '$1[redacted]')
    .trim()
    .slice(0, 1200);

  const parts = [
    safeMessage || 'The request failed without a readable error message.',
    code ? `Code: ${code.replace(CONTROL_CHARACTERS, '').slice(0, 100)}` : '',
    requestId ? `Request ID: ${requestId.replace(CONTROL_CHARACTERS, '').slice(0, 120)}` : '',
  ].filter(Boolean);
  return parts.join('\n');
}

export function emitGlobalActionError(error: unknown): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-error', { detail: { error } }));
}
