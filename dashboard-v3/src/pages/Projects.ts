import { actions, getProject } from "../data/fixtures";
import type { UiState } from "../data/types";
import { renderAgentBadge } from "../components/AgentBadge";
import { escapeHtml, renderProjectMeta } from "../components/ProjectMeta";
import { renderRoadmap } from "../components/Roadmap";
import { isSafeResumeUrl } from "../utils/url";

function resume(actionId: string): string {
  const action = actions.find((a) => a.id === actionId);
  if (!action) return "";
  if (isSafeResumeUrl(action.resumeUrl)) {
    return `<a class="primary" href="${action.resumeUrl}" target="_blank" rel="noopener noreferrer">继续工作 ↗</a>`;
  }
  return `<button type="button" class="primary" disabled title="尚未配置工作区链接">未配置链接 ↗</button>`;
}

export function renderProjects(state: UiState): string {
  const cards = actions
    .map((action) => {
      const project = getProject(action.projectId);
      if (!project) return "";
      return `<article class="projectcard">
        ${renderProjectMeta(action, { showPriority: false })}
        <h3>${escapeHtml(action.title)}</h3>
        <p>${escapeHtml(action.reason)}</p>
        ${renderRoadmap(action.id, state)}
        <div class="foot">${renderAgentBadge(action.agent)}<span class="spacer"></span>${resume(action.id)}</div>
      </article>`;
    })
    .join("");

  return `<div class="head"><h2>Projects</h2><span class="small">示例项目 · 详情预览</span></div>
    <div class="projectgrid">${cards}</div>`;
}

export function renderProjectDetail(state: UiState): string {
  if (!state.projectId) return renderProjects(state);
  const action = actions.find((a) => a.id === state.projectId);
  const project = action ? getProject(action.projectId) : undefined;
  if (!action || !project) {
    return `<button type="button" class="ghost" data-act="page:dashboard">← 返回 Dashboard</button>
      <div class="empty" style="margin-top:16px">未找到项目</div>`;
  }

  return `${`<button type="button" class="ghost" data-act="page:dashboard">← 返回 Dashboard</button>`}
    <div class="head" style="margin-top:12px"><h2>${escapeHtml(project.name)}</h2><span class="small">项目详情预览</span></div>
    <article class="focus">
      <div class="fhead">
        <div>
          <h3>${escapeHtml(action.title)}</h3>
          <p>${escapeHtml(action.reason)}</p>
        </div>
        ${resume(action.id)}
      </div>
      ${renderRoadmap(action.id, { ...state, expandedRoadmapId: action.id })}
      <div class="foot">${renderAgentBadge(action.agent)}</div>
    </article>`;
}
