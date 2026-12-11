const DEFAULT_MAX = 1800;

function clip(str, max) {
  const s = String(str || '');
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1))}…`;
}

function parseJsonArray(raw) {
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/**
 * Compact agent-facing pack. Hard-capped to AGENT_BRIEF_MAX_CHARS.
 * Must include requirements (acceptance/requirements) for execution.
 */
export function buildAgentBrief(
  { task, latestHandoff, evidenceRows },
  { maxChars = DEFAULT_MAX } = {}
) {
  const requirements = [
    ...parseJsonArray(task.requirements_json),
    ...parseJsonArray(task.acceptance_json),
  ].filter((x, i, a) => x && a.indexOf(x) === i);

  const evidenceSummaries = (evidenceRows || []).slice(0, 5).map((e) => ({
    kind: e.kind,
    summary: clip(e.summary, 160),
    uri: e.uri ? clip(e.uri, 120) : null,
  }));

  let handoff = null;
  if (latestHandoff) {
    let context = {};
    try {
      context = JSON.parse(latestHandoff.context_json || '{}');
    } catch {
      context = {};
    }
    handoff = {
      from: latestHandoff.from_actor,
      at: latestHandoff.created_at,
      context: {
        done: Array.isArray(context.done) ? context.done.slice(0, 5).map((x) => clip(x, 120)) : [],
        next: Array.isArray(context.next) ? context.next.slice(0, 5).map((x) => clip(x, 120)) : [],
        risks: Array.isArray(context.risks) ? context.risks.slice(0, 5).map((x) => clip(x, 120)) : [],
      },
    };
  }

  const brief = {
    taskId: task.id,
    title: clip(task.title, 160),
    status: task.status,
    priority: task.priority,
    blocked: !!task.blocked,
    blockedReason: task.blocked_reason ? clip(task.blocked_reason, 160) : null,
    claimHolder: task.claim_holder,
    claimExpiresAt: task.claim_expires_at,
    requirements: requirements.slice(0, 12).map((r) => clip(r, 200)),
    bodyExcerpt: clip(task.body, 400),
    latestHandoff: handoff,
    evidenceSummaries,
  };

  let json = JSON.stringify(brief);
  if (json.length <= maxChars) return brief;

  // Progressive trim to fit budget while keeping requirements.
  brief.bodyExcerpt = clip(brief.bodyExcerpt, 120);
  brief.evidenceSummaries = brief.evidenceSummaries.slice(0, 2);
  if (brief.latestHandoff) {
    brief.latestHandoff.context.done = brief.latestHandoff.context.done.slice(0, 2);
    brief.latestHandoff.context.next = brief.latestHandoff.context.next.slice(0, 2);
    brief.latestHandoff.context.risks = brief.latestHandoff.context.risks.slice(0, 2);
  }
  json = JSON.stringify(brief);
  if (json.length <= maxChars) return brief;

  brief.requirements = brief.requirements.slice(0, 6).map((r) => clip(r, 100));
  brief.bodyExcerpt = clip(brief.bodyExcerpt, 80);
  return brief;
}
