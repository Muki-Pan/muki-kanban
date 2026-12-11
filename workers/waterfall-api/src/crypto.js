/** SHA-256 hex digest for agent token storage (never store plaintext). */
export async function sha256Hex(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function addSecondsIso(seconds) {
  return new Date(Date.now() + seconds * 1000).toISOString();
}
