import { getAction } from "../data/fixtures";
import type { UiState } from "../data/types";
import { isSafeResumeUrl } from "../utils/url";
import { renderAgentBadge } from "./AgentBadge";
import { renderEndConfirmation } from "./EndConfirmation";
import { escapeHtml, renderProjectMeta } from "./ProjectMeta";
import { renderRoadmap } from "./Roadmap";

function renderResume(actionId: string): string {
  const action = getAction(actionId);
  if (!action) return "";
  if (isSafeResumeUrl(action.resumeUrl)) {
    return `<a class="primary" href="${action.resumeUrl}" target="_blank" rel="noopener noreferrer">继续工作 ↗</a>`;
  }
  return `<button type="button" class="primary" disabled title="尚未配置工作区链接">未配置链接 ↗</button>`;
}

function sortArrows(id: string, state: UiState): string {
  const list = state.buckets.focus;
  const index = list.indexOf(id);
  const upDisabled = index <= 0;
  const downDisabled = index < 0 || index === list.length - 1;
  return (
    `<button type="button" class="sortbtn" data-act="up:focus:${id}" ${upDisabled ? "disabled" : ""}>↑</button>` +
    `<button type="button" class="sortbtn" data-act="down:focus:${id}" ${downDisabled ? "disabled" : ""}>↓</button>`
  );
}

export function renderFocusDetail(actionId: string, state: UiState): string {
  const action = getAction(actionId);
  if (!action) return "";

  return `<article class="focus" data-bucket="focus" data-id="${actionId}">
    <div class="fhead">
      <div>
        ${renderProjectMeta(action, { showPriority: false })}
        <h3>${escapeHtml(action.title)}</h3>
      </div>
      ${renderResume(actionId)}
    </div>
    <p>${escapeHtml(action.reason)}</p>
    ${renderRoadmap(actionId, state)}
    <div class="foot">
      ${renderAgentBadge(action.agent)}
      <span class="spacer"></span>
      ${state.sortMode ? sortArrows(actionId, state) : ""}
    </div>
    <div class="actions">
      <button type="button" class="ghost" data-act="confirm:${actionId}">✓ 结束</button>
      <button type="button" class="ghost" data-act="move:${actionId}:focus:later">稍后</button>
      <span class="spacer"></span>
    </div>
    ${state.confirmEndId === actionId ? renderEndConfirmation(actionId) : ""}
  </article>`;
}
