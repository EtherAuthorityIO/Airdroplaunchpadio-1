export const FOOTER_SOCIAL_HOSTS = {
  telegram: ["t.me", "telegram.me"],
  x: ["x.com", "twitter.com"],
  discord: ["discord.com", "discord.gg"],
  instagram: ["instagram.com"],
  facebook: ["facebook.com"],
  youtube: ["youtube.com", "youtu.be"],
  medium: ["medium.com"],
  linkedin: ["linkedin.com"],
} as const;

export type FooterSocialPlatform = keyof typeof FOOTER_SOCIAL_HOSTS;
export type FooterSocialLinkValue = { platform: FooterSocialPlatform; url: string };

export function isHttpsUrlForHost(value: unknown, hostSuffixes: readonly string[]): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    return url.protocol === "https:"
      && !url.username
      && !url.password
      && hostSuffixes.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

export function isValidFooterSocialUrl(platform: string, value: unknown): value is string {
  const hosts = FOOTER_SOCIAL_HOSTS[platform as FooterSocialPlatform];
  return Boolean(hosts && isHttpsUrlForHost(value, hosts));
}

export function isValidTelegramSupportUrl(value: unknown): value is string {
  return isHttpsUrlForHost(value, FOOTER_SOCIAL_HOSTS.telegram);
}

export function isValidFooterEmail(value: unknown): value is string {
  return typeof value === "string"
    && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function filterValidFooterSocialLinks(value: unknown): FooterSocialLinkValue[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: FooterSocialLinkValue[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as { platform?: unknown; url?: unknown };
    if (typeof candidate.platform !== "string" || seen.has(candidate.platform)) continue;
    if (!isValidFooterSocialUrl(candidate.platform, candidate.url)) continue;
    seen.add(candidate.platform);
    result.push({ platform: candidate.platform as FooterSocialPlatform, url: candidate.url });
  }
  return result;
}
