import { getProject, priorityDots } from "../data/fixtures";
import type { DashboardAction } from "../data/types";

export function renderProjectMeta(
  action: DashboardAction,
  opts: { showPriority?: boolean } = {},
): string {
  const project = getProject(action.projectId);
  if (!project) return "";
  const showPriority = opts.showPriority !== false;
  const pri = priorityDots(action.suggestedPriority);
  const dots = Array.from({ length: pri.count }, () => "<i></i>").join("");

  return `<div class="meta">
    <span class="dot" style="--pc:${project.color}"></span>
    <button type="button" class="project" data-act="project:${action.id}">${escapeHtml(project.name)} ›</button>
    ${
      showPriority
        ? `<span class="priority ${pri.high ? "high" : ""}" title="${pri.label}" aria-label="${pri.label} priority">${dots}</span>`
        : ""
    }
  </div>`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
