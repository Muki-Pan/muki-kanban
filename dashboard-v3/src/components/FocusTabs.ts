import { getAction, getProject } from "../data/fixtures";
import type { UiState } from "../data/types";
import { escapeHtml } from "./ProjectMeta";

export function renderFocusTabs(state: UiState): string {
  return `<div class="tabs">${state.buckets.focus
    .map((id) => {
      const action = getAction(id);
      const project = action ? getProject(action.projectId) : undefined;
      if (!action || !project) return "";
      const on = id === state.selectedFocusId ? "on" : "";
      return `<button type="button" data-act="select:${id}" class="${on}" title="${escapeHtml(action.title)}">
        <span class="dot" style="--pc:${project.color}"></span>${escapeHtml(project.name)}
      </button>`;
    })
    .join("")}</div>`;
}
