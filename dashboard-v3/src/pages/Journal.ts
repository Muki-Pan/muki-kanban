import { getAction, getProject } from "../data/fixtures";
import type { UiState } from "../data/types";
import { escapeHtml } from "../components/ProjectMeta";

export function renderJournal(state: UiState): string {
  const rows =
    state.buckets.done.length === 0
      ? `<div class="empty">本轮还没有结束的行动。</div>`
      : state.buckets.done
          .map((id) => {
            const action = getAction(id);
            const project = action ? getProject(action.projectId) : undefined;
            if (!action || !project) return "";
            return `<div class="jrow">
              <div>
                <strong>${escapeHtml(action.title)}</strong>
                <span>${escapeHtml(project.name)}</span>
              </div>
              <span class="spacer"></span>
              <button type="button" class="secondary" data-act="move:${id}:done:inbox">↩ 扔回 Inbox</button>
            </div>`;
          })
          .join("");

  return `<div class="head">
      <h2>Journal <span class="count">${state.buckets.done.length}</span></h2>
      <span class="small">本轮结束的行动 · 示例</span>
    </div>
    <div class="journal">${rows}</div>`;
}
