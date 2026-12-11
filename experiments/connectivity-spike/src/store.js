'use strict';

const fs = require('fs');
const path = require('path');

const STATUSES = Object.freeze(['Backlog', 'Ready', 'In Progress', 'Review', 'Done']);

function loadSeed(seedPath) {
  const raw = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  const state = {
    owner: raw.owner,
    agents: new Map(raw.agents.map((a) => [a.token, { ...a }])),
    ownerSession: raw.ownerSession,
    project: { ...raw.project, ownerId: raw.owner.id },
    phase: { ...raw.phase },
    tasks: new Map(raw.tasks.map((t) => [t.id, { ...t, acceptance: [...(t.acceptance || [])] }])),
    evidence: [],
    handoffs: [],
    approvals: [],
    events: [],
  };
  return state;
}

function createStore(seedPath = path.join(__dirname, '..', 'fixtures', 'seed.json')) {
  const state = loadSeed(seedPath);
  let seq = 0;
  const nextId = (prefix) => `${prefix}_${Date.now().toString(36)}_${++seq}`;

  const api = {
    STATUSES,
    snapshot() {
      return {
        project: state.project,
        phase: state.phase,
        tasks: [...state.tasks.values()],
        evidence: [...state.evidence],
        handoffs: [...state.handoffs],
        approvals: [...state.approvals],
        events: [...state.events],
      };
    },

    resolveAuth(token) {
      if (!token) return null;
      if (token === state.ownerSession.token) {
        return {
          kind: 'owner',
          id: state.owner.id,
          name: 'Owner',
          scopes: ['*'],
        };
      }
      const agent = state.agents.get(token);
      if (!agent) return null;
      return {
        kind: 'agent',
        id: agent.id,
        name: agent.name,
        scopes: [...agent.scopes],
      };
    },

    hasScope(actor, scope) {
      if (!actor) return false;
      if (actor.scopes.includes('*')) return true;
      return actor.scopes.includes(scope);
    },

    listTasks({ status, projectId } = {}) {
      let tasks = [...state.tasks.values()];
      if (projectId) tasks = tasks.filter((t) => t.projectId === projectId);
      if (status) tasks = tasks.filter((t) => t.status === status);
      return tasks;
    },

    getTask(id) {
      return state.tasks.get(id) || null;
    },

    getContextPack(taskId) {
      const task = state.tasks.get(taskId);
      if (!task) return null;
      const evidence = state.evidence.filter((e) => e.taskId === taskId);
      const handoffs = state.handoffs.filter((h) => h.taskId === taskId);
      const approvals = state.approvals.filter((a) => a.subjectType === 'task' && a.subjectId === taskId);
      const latestHandoff = handoffs[handoffs.length - 1] || null;
      return {
        project: state.project,
        phase: state.phase,
        task,
        evidence,
        handoffs,
        approvals,
        latestHandoff,
        // Compact agent-facing pack — keep tokens low.
        agentBrief: {
          taskId: task.id,
          title: task.title,
          status: task.status,
          priority: task.priority,
          blocked: task.blocked,
          blockedReason: task.blockedReason,
          acceptance: task.acceptance,
          claimHolder: task.claimHolder,
          latestHandoff: latestHandoff
            ? {
                from: latestHandoff.fromActor,
                at: latestHandoff.createdAt,
                context: latestHandoff.context,
              }
            : null,
          evidenceSummaries: evidence.map((e) => ({
            kind: e.kind,
            summary: e.summary,
            uri: e.uri,
          })),
        },
      };
    },

    claimTask(taskId, actor) {
      const task = state.tasks.get(taskId);
      if (!task) return { ok: false, code: 404, error: 'task_not_found' };
      if (task.blocked) return { ok: false, code: 409, error: 'task_blocked' };
      if (task.claimHolder && task.claimHolder !== actor.id) {
        return {
          ok: false,
          code: 409,
          error: 'already_claimed',
          claimHolder: task.claimHolder,
          claimVersion: task.claimVersion,
        };
      }
      if (task.status === 'Done') return { ok: false, code: 409, error: 'task_done' };

      task.claimHolder = actor.id;
      task.claimVersion += 1;
      if (task.status === 'Backlog' || task.status === 'Ready') {
        task.status = 'In Progress';
      }
      const event = {
        id: nextId('evt'),
        taskId,
        type: 'claimed',
        actor: actor.id,
        payload: { claimVersion: task.claimVersion, status: task.status },
        createdAt: new Date().toISOString(),
      };
      state.events.push(event);
      return { ok: true, task: { ...task }, event };
    },

    updateTask(taskId, actor, patch) {
      const task = state.tasks.get(taskId);
      if (!task) return { ok: false, code: 404, error: 'task_not_found' };

      if (patch.status && !STATUSES.includes(patch.status)) {
        return { ok: false, code: 400, error: 'invalid_status' };
      }

      // Agents may only update a task they hold (or unclaimed Ready/Backlog notes via claim first).
      if (actor.kind === 'agent') {
        if (task.claimHolder && task.claimHolder !== actor.id) {
          return { ok: false, code: 403, error: 'not_claim_holder' };
        }
        if (patch.status === 'Done' && task.risk === 'high') {
          return { ok: false, code: 403, error: 'high_risk_requires_human_approval' };
        }
      }

      const before = { ...task };
      if (typeof patch.title === 'string') task.title = patch.title;
      if (typeof patch.body === 'string') task.body = patch.body;
      if (typeof patch.priority === 'string') task.priority = patch.priority;
      if (typeof patch.blocked === 'boolean') {
        task.blocked = patch.blocked;
        task.blockedReason = patch.blocked ? patch.blockedReason || task.blockedReason : null;
      }
      if (patch.status) task.status = patch.status;
      if (patch.status === 'Done') task.claimHolder = null;

      const event = {
        id: nextId('evt'),
        taskId,
        type: 'updated',
        actor: actor.id,
        payload: { before, after: { ...task }, patch },
        createdAt: new Date().toISOString(),
      };
      state.events.push(event);
      return { ok: true, task: { ...task }, event };
    },

    addEvidence(taskId, actor, { kind, summary, uri }) {
      const task = state.tasks.get(taskId);
      if (!task) return { ok: false, code: 404, error: 'task_not_found' };
      const row = {
        id: nextId('evd'),
        taskId,
        kind: kind || 'note',
        summary,
        uri: uri || null,
        createdBy: actor.id,
        createdAt: new Date().toISOString(),
      };
      state.evidence.push(row);
      state.events.push({
        id: nextId('evt'),
        taskId,
        type: 'evidence_added',
        actor: actor.id,
        payload: { evidenceId: row.id, kind: row.kind },
        createdAt: row.createdAt,
      });
      return { ok: true, evidence: row };
    },

    addHandoff(taskId, actor, { toActor, context }) {
      const task = state.tasks.get(taskId);
      if (!task) return { ok: false, code: 404, error: 'task_not_found' };
      const row = {
        id: nextId('hnd'),
        taskId,
        fromActor: actor.id,
        toActor: toActor || null,
        context: context || {},
        createdAt: new Date().toISOString(),
      };
      state.handoffs.push(row);
      // Release claim so the next agent can take over.
      if (task.claimHolder === actor.id) {
        task.claimHolder = null;
        if (task.status === 'In Progress') task.status = 'Ready';
      }
      state.events.push({
        id: nextId('evt'),
        taskId,
        type: 'handoff',
        actor: actor.id,
        payload: { handoffId: row.id, toActor: row.toActor },
        createdAt: row.createdAt,
      });
      return { ok: true, handoff: row, task: { ...task } };
    },

    requestApproval(taskId, actor, note) {
      const task = state.tasks.get(taskId);
      if (!task) return { ok: false, code: 404, error: 'task_not_found' };
      const row = {
        id: nextId('apr'),
        subjectType: 'task',
        subjectId: taskId,
        status: 'pending',
        requestedBy: actor.id,
        decidedBy: null,
        note: note || null,
        createdAt: new Date().toISOString(),
        decidedAt: null,
      };
      state.approvals.push(row);
      task.blocked = true;
      task.blockedReason = 'awaiting human approval';
      return { ok: true, approval: row, task: { ...task } };
    },

    decideApproval(approvalId, actor, decision, note) {
      if (actor.kind !== 'owner') {
        return { ok: false, code: 403, error: 'agent_cannot_approve' };
      }
      const row = state.approvals.find((a) => a.id === approvalId);
      if (!row) return { ok: false, code: 404, error: 'approval_not_found' };
      if (row.status !== 'pending') return { ok: false, code: 409, error: 'already_decided' };
      row.status = decision;
      row.decidedBy = actor.id;
      row.decidedAt = new Date().toISOString();
      if (note) row.note = note;

      const task = state.tasks.get(row.subjectId);
      if (task && decision === 'approved') {
        task.blocked = false;
        task.blockedReason = null;
      }
      if (task && decision === 'rejected') {
        task.blocked = true;
        task.blockedReason = note || 'approval rejected';
      }
      return { ok: true, approval: row, task: task ? { ...task } : null };
    },
  };

  return api;
}

module.exports = { createStore, STATUSES };
