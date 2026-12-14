const CHUNK_RELOAD_KEY = 'alp:chunk-reload-at';
const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

export function attemptChunkReload(options?: {
  now?: number;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  reload?: () => void;
}): boolean {
  const now = options?.now ?? Date.now();
  const storage = options?.storage !== undefined
    ? options.storage
    : (typeof window !== 'undefined' ? window.sessionStorage : null);
  const reload = options?.reload ?? (() => {
    if (typeof window !== 'undefined') window.location.reload();
  });

  try {
    const raw = storage?.getItem(CHUNK_RELOAD_KEY);
    const lastAttempt = raw ? Number(raw) : 0;
    if (Number.isFinite(lastAttempt) && lastAttempt > 0 && now - lastAttempt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    storage?.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    // If sessionStorage is unavailable (e.g. private browsing restrictions), do not loop blindly.
    return false;
  }

  reload();
  return true;
}
