import { getAction, getProject } from "../data/fixtures";
import type { UiState } from "../data/types";

export function renderRoadmap(actionId: string, state: UiState): string {
  const action = getAction(actionId);
  const project = action ? getProject(action.projectId) : undefined;
  if (!action || !project) return "";

  const currentIndex = project.phases.findIndex((p) => p.state === "current");
  const phaseIndex = currentIndex >= 0 ? currentIndex : 0;
  const current = project.phases[phaseIndex];
  const phaseNo = String(phaseIndex + 1).padStart(2, "0");
  const expanded = state.expandedRoadmapId === actionId;

  const milestones = project.phases
    .map((phase, i) => {
      const cls = i < phaseIndex ? "past" : i === phaseIndex ? "now" : "";
      return `<div class="step ${cls}">${phase.label}</div>`;
    })
    .join("");

  const detail = expanded
    ? `<div class="detail"><ul>${project.phases
        .map((phase, i) => {
          const mark = i < phaseIndex ? "✓" : i === phaseIndex ? "●" : "○";
          const suffix = i === phaseIndex ? " · 当前阶段" : "";
          return `<li>${mark} ${phase.label}${suffix}</li>`;
        })
        .join("")}</ul><button type="button" class="ghost" data-act="project:${actionId}">查看项目 ›</button></div>`
    : "";

  return `<div class="road">
    <div class="roadline">
      <span><span class="mono">Phase ${phaseNo}</span> · ${current?.label ?? ""}</span>
      <button type="button" class="ghost" data-act="detail:${actionId}">${expanded ? "收起 ∧" : "详情 ∨"}</button>
    </div>
    <div class="milestones">${milestones}</div>
    ${detail}
  </div>`;
}
