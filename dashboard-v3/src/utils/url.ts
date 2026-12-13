/**
 * Only allow explicitly validated http(s) URLs for Resume links.
 * Rejects javascript:, data:, and other schemes.
 */
export function isSafeResumeUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
