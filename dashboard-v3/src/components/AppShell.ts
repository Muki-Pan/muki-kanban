import { brandWavesSvg } from "../icons/agents";
import type { UiState } from "../data/types";
import { renderDashboard } from "../pages/Dashboard";
import { renderJournal } from "../pages/Journal";
import { renderProjectDetail, renderProjects } from "../pages/Projects";
import { renderThemeToggle } from "./ThemeToggle";

function navActive(state: UiState, page: string): boolean {
  if (page === "projects") return state.page === "projects" || state.page === "project";
  return state.page === page;
}

export function renderApp(state: UiState): string {
  const body =
    state.page === "dashboard"
      ? renderDashboard(state)
      : state.page === "projects"
        ? renderProjects(state)
        : state.page === "project"
          ? renderProjectDetail(state)
          : renderJournal(state);

  return `<header class="top">
      <button type="button" class="brand" data-act="page:dashboard" aria-label="Waterfall 首页">
        ${brandWavesSvg()}waterfall
      </button>
      <nav class="nav" aria-label="主导航">
        <button type="button" data-act="page:dashboard" class="${navActive(state, "dashboard") ? "active" : ""}" ${navActive(state, "dashboard") ? 'aria-current="page"' : ""}>Dashboard</button>
        <button type="button" data-act="page:projects" class="${navActive(state, "projects") ? "active" : ""}" ${navActive(state, "projects") ? 'aria-current="page"' : ""}>Projects</button>
        <button type="button" data-act="page:journal" class="${navActive(state, "journal") ? "active" : ""}" ${navActive(state, "journal") ? 'aria-current="page"' : ""}>Journal</button>
      </nav>
      <span class="spacer"></span>
      ${renderThemeToggle(state)}
    </header>
    <main class="shell">
      <div id="app">${body}</div>
      <footer class="footer">
        <span>Waterfall v0.7 · Local mock / dashboard-v3</span>
        <button type="button" class="ghost" data-act="reset">↻ 重置演示</button>
      </footer>
    </main>
    <div class="sr" id="live" aria-live="polite">${state.announce}</div>`;
}
