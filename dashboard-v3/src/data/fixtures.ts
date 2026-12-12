import type { DashboardAction, Project, UiState } from "./types";

/**
 * Visual-alignment fixture matching handoff HTML v0.7.
 * resumeUrl values are SAFE TEST LINKS only (example.com) — never private sessions.
 */
export const projects: Project[] = [
  {
    id: "proj-waterfall",
    name: "Waterfall",
    color: "#9181b5",
    phases: [
      { id: "wf-p0", label: "数据基础", state: "complete" },
      { id: "wf-p1", label: "Agent 接入", state: "complete" },
      { id: "wf-p2", label: "产品设计", state: "current" },
      { id: "wf-p3", label: "Dashboard MVP", state: "upcoming" },
      { id: "wf-p4", label: "实际使用", state: "upcoming" },
    ],
  },
  {
    id: "proj-lyric",
    name: "Lyric Pool",
    color: "#a28bb8",
    phases: [
      { id: "ly-p0", label: "产品基础", state: "complete" },
      { id: "ly-p1", label: "笔记本设计", state: "current" },
      { id: "ly-p2", label: "开发", state: "upcoming" },
      { id: "ly-p3", label: "Beta", state: "upcoming" },
    ],
  },
  {
    id: "proj-portfolio",
    name: "Portfolio 2027",
    color: "#8aa2b6",
    phases: [
      { id: "pf-p0", label: "设计考古", state: "complete" },
      { id: "pf-p1", label: "案例素材", state: "current" },
      { id: "pf-p2", label: "写作", state: "upcoming" },
      { id: "pf-p3", label: "网站", state: "upcoming" },
    ],
  },
  {
    id: "proj-pluvia",
    name: "Pluvia",
    color: "#7f9d89",
    phases: [
      { id: "pl-p0", label: "构想", state: "complete" },
      { id: "pl-p1", label: "开发", state: "complete" },
      { id: "pl-p2", label: "实际使用", state: "current" },
      { id: "pl-p3", label: "迭代", state: "upcoming" },
    ],
  },
];

export const actions: DashboardAction[] = [
  {
    id: "act-waterfall-ia",
    projectId: "proj-waterfall",
    title: "确认 Dashboard 信息架构",
    reason: "后端核心联动已验证，可以推进产品设计。",
    suggestedPriority: "high",
    agent: {
      id: "agent-chatgpt",
      name: "ChatGPT",
      platform: "chatgpt",
      iconKey: "chatgpt",
    },
    resumeUrl: "https://example.com/resume/waterfall-ia",
    bucket: "inbox",
    userOrder: 1,
    phaseId: "wf-p2",
  },
  {
    id: "act-lyric-editor",
    projectId: "proj-lyric",
    title: "推进 Notebook Editor",
    reason: "核心交互已确认，整理实施规范。",
    suggestedPriority: "high",
    agent: {
      id: "agent-chatgpt",
      name: "ChatGPT",
      platform: "chatgpt",
      iconKey: "chatgpt",
    },
    resumeUrl: "https://example.com/resume/lyric-editor",
    bucket: "focus",
    userOrder: 0,
    phaseId: "ly-p1",
  },
  {
    id: "act-portfolio-cases",
    projectId: "proj-portfolio",
    title: "整理核心案例素材",
    reason: "三个 Selected Works 席位已锁定。",
    suggestedPriority: "medium",
    agent: {
      id: "agent-cursor",
      name: "Cursor",
      platform: "cursor",
      iconKey: "cursor",
    },
    resumeUrl: null,
    bucket: "focus",
    userOrder: 1,
    phaseId: "pf-p1",
  },
  {
    id: "act-pluvia-review",
    projectId: "proj-pluvia",
    title: "回顾个人使用体验",
    reason: "产品上线，目前进入个人观察阶段。",
    suggestedPriority: "low",
    agent: {
      id: "agent-codex",
      name: "Codex",
      platform: "codex",
      iconKey: "codex",
    },
    resumeUrl: "https://example.com/resume/pluvia-review",
    bucket: "inbox",
    userOrder: 0,
    phaseId: "pl-p2",
  },
];

/** Extra fixture for I13 same-project dual Action tests (not in default UI order). */
export const dualActionFixture: DashboardAction = {
  id: "act-waterfall-backend",
  projectId: "proj-waterfall",
  title: "核对后端 gap 清单",
  reason: "同项目并行行动：前端与后端需独立 Focus tab。",
  suggestedPriority: "medium",
  agent: {
    id: "agent-cursor",
    name: "Cursor",
    platform: "cursor",
    iconKey: "cursor",
  },
  resumeUrl: "https://example.com/resume/waterfall-backend",
  bucket: "inbox",
  userOrder: 2,
  phaseId: "wf-p2",
};

export const FOCUS_LIMIT = 3;

export function createInitialUiState(): UiState {
  return {
    buckets: {
      inbox: ["act-pluvia-review", "act-waterfall-ia"],
      focus: ["act-lyric-editor", "act-portfolio-cases"],
      later: [],
      done: [],
    },
    selectedFocusId: "act-lyric-editor",
    expandedRoadmapId: null,
    confirmEndId: null,
    sortMode: false,
    laterOpen: true,
    page: "dashboard",
    projectId: null,
    theme: "dark",
    announce: "",
  };
}

export function getProject(projectId: string): Project | undefined {
  return projects.find((p) => p.id === projectId);
}

export function getAction(
  actionId: string,
  catalog: DashboardAction[] = actions,
): DashboardAction | undefined {
  return catalog.find((a) => a.id === actionId);
}

export function priorityDots(priority: DashboardAction["suggestedPriority"]): {
  count: number;
  label: string;
  high: boolean;
} {
  if (priority === "high") return { count: 3, label: "High", high: true };
  if (priority === "medium") return { count: 2, label: "Medium", high: false };
  return { count: 1, label: "Low", high: false };
}
