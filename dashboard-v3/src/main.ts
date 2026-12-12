import "./styles/app.css";
import { renderApp } from "./components/AppShell";
import { applyThemeToDocument } from "./components/ThemeToggle";
import {
  dispatch,
  getState,
  resetDemo,
  setLaterOpen,
  subscribe,
} from "./state/store";

declare global {
  interface Window {
    __waterfall?: {
      getState: typeof getState;
      dispatch: typeof dispatch;
      resetDemo: typeof resetDemo;
    };
  }
}

window.__waterfall = { getState, dispatch, resetDemo };

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root");
}

function paint(): void {
  const state = getState();
  applyThemeToDocument(state.theme);
  root!.innerHTML = renderApp(state);

  const later = document.getElementById("later") as HTMLDetailsElement | null;
  if (later) {
    later.addEventListener("toggle", () => {
      if (later.isConnected) setLaterOpen(later.open);
    });
  }
}

subscribe(paint);

root.addEventListener("click", (event) => {
  const target = (event.target as HTMLElement).closest(
    "[data-act]",
  ) as HTMLElement | null;
  if (!target) return;
  if (target instanceof HTMLButtonElement && target.disabled) return;

  const act = target.dataset.act;
  if (!act) return;

  event.preventDefault();
  dispatch(act);
});

paint();
