import { moonSvg, sunSvg } from "../icons/agents";
import type { UiState } from "../data/types";

export function renderThemeToggle(state: UiState): string {
  const light = state.theme === "light";
  const label = light ? "切换深色主题" : "切换浅色主题";
  return `<button type="button" class="theme" id="theme" data-act="theme" title="${label}" aria-label="${label}">${
    light ? moonSvg() : sunSvg()
  }</button>`;
}

export function applyThemeToDocument(theme: "dark" | "light"): void {
  document.documentElement.classList.toggle("light", theme === "light");
  document.documentElement.classList.toggle("dark", theme === "dark");
}
