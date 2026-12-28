/** Portable data contract shared by the CLI and the Waterfall Worker. */
export const projects = [
  { key: 'waterfall', id: 'proj_waterfall_v3', name: 'Waterfall', repo: 'Muki-Pan/muki-kanban', dir: 'Waterfall-v3' },
  { key: 'lyric-pool', id: 'proj_lyric_pool', name: 'Lyric Pool', repo: null, dir: 'lyric-pool' },
];

// Bind the private pilot independently in each environment. A repository
// supplied by the worktree or by an incoming checkpoint cannot select it.
export function bindRepo(project, repo) {
  if (project.repo || typeof repo !== 'string' || !/^[\w-]+\/[\w.-]+$/.test(repo) ||
      repo.toLowerCase() === projects[0].repo.toLowerCase()) return project;
  return { ...project, repo };
}

export const validId = id => typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);

const limits = { branch: 255, done: 600, decision: 600, acceptance: 500, next: 400, risk: 400 };
export const sensitive = /(?:wf_live_|github_pat_|gh[pousr]_|\bsk-[A-Za-z0-9_-]{12}|-----BEGIN .*PRIVATE KEY|Bearer\s+\S|(?:password|secret|api[_-]?key|token)\s*[:=]\s*\S|https?:\/\/[^/\s]+@)/i;

export function validateCheckpoint(project, value) {
  if (!project || !value || typeof value !== 'object' || Array.isArray(value)) return 'checkpoint';
  const fields = ['id', 'repo', 'head', 'pr', 'createdAt', 'baseVersion', ...Object.keys(limits)];
  if (Object.keys(value).some(k => !fields.includes(k))) return 'unknown_field';
  if (!validId(value.id)) return 'id';
  if (!project.repo || value.repo !== project.repo) return 'repo';
  if (typeof value.head !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value.head)) return 'head';
  if (value.pr !== null && (!Number.isSafeInteger(value.pr) || value.pr < 1)) return 'pr';
  if (typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt)) ||
      new Date(value.createdAt).toISOString() !== value.createdAt) return 'createdAt';
  if (!Number.isSafeInteger(value.baseVersion) || value.baseVersion < 0) return 'baseVersion';
  for (const [key, limit] of Object.entries(limits)) {
    const text = value[key];
    if (typeof text !== 'string' || !text.trim() || text.length > limit || /[\u0000-\u001f\u007f]/.test(text)) return key;
    if (sensitive.test(text)) return 'sensitive_text';
  }
  return null;
}
