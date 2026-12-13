export function agentIconSvg(iconKey?: string): string {
  if (iconKey === "chatgpt") {
    return `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M10 2.3c2.8-1.4 6 .5 6.3 3.3 2.8 1 3.2 4.7 1 6.5.1 3.2-2.8 5.4-5.6 4.3-2.4 2-6 .9-6.8-2.1-3.2-.5-4.7-4-2.8-6.4C1.7 4.8 5 2.5 7.6 3.5Z"/><path d="m7 6 5-2 4 3v5l-5 3-5-3V7l5-3m-5 3 5 3 5-3m-5 3v5"/></svg>`;
  }
  if (iconKey === "cursor") {
    return `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="m10 2 7 4v8l-7 4-7-4V6Z M3 6l7 4 7-4m-7 4v8 M3 6l14 8"/></svg>`;
  }
  return `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="3"/><path d="m5 7 3 3-3 3m5 0h5"/></svg>`;
}

export function brandWavesSvg(): string {
  return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 6c3 0 3-3 6-3s3 3 6 3 3-3 6-3M3 12c3 0 3-3 6-3s3 3 6 3 3-3 6-3M3 18c3 0 3-3 6-3s3 3 6 3 3-3 6-3"/></svg>`;
}

export function sunSvg(): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/></svg>`;
}

export function moonSvg(): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/></svg>`;
}
