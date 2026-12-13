import { createInitialUiState, getAction } from "../data/fixtures";
import type { Bucket, Page, UiState } from "../data/types";
import { moveAction, selectFocus, shiftOrder } from "./machine";

type Listener = (state: UiState) => void;

let state: UiState = createInitialUiState();
const listeners = new Set<Listener>();

export function getState(): UiState {
  return state;
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setState(next: UiState): void {
  state = next;
  for (const listener of listeners) listener(state);
}

export function resetDemo(): void {
  setState(createInitialUiState());
}

export function toggleTheme(): void {
  setState({
    ...state,
    theme: state.theme === "dark" ? "light" : "dark",
  });
}

export function setPage(page: Page): void {
  setState({
    ...state,
    page,
    projectId: page === "project" ? state.projectId : null,
    confirmEndId: null,
    expandedRoadmapId: null,
  });
}

export function openProjectFromAction(actionId: string): void {
  setState({
    ...state,
    page: "project",
    projectId: actionId,
    expandedRoadmapId: actionId,
    confirmEndId: null,
  });
}

export function dispatch(act: string): boolean {
  const [a, x, y, z] = act.split(":");

  if (a === "move" && x && y && z) {
    const action = getAction(x);
    const result = moveAction(
      state,
      x,
      y as Bucket,
      z as Bucket,
      action?.title,
    );
    if (result.ok) {
      setState(result.state);
      return true;
    }
    return false;
  }

  if (a === "select" && x) {
    setState(selectFocus(state, x));
    return true;
  }

  if (a === "detail" && x) {
    setState({
      ...state,
      expandedRoadmapId: state.expandedRoadmapId === x ? null : x,
    });
    return true;
  }

  if (a === "confirm" && x) {
    if (!state.buckets.focus.includes(x)) return false;
    setState({ ...state, confirmEndId: x });
    return true;
  }

  if (a === "cancel") {
    setState({ ...state, confirmEndId: null });
    return true;
  }

  if (a === "sort") {
    setState({ ...state, sortMode: !state.sortMode });
    return true;
  }

  if ((a === "up" || a === "down") && x && y) {
    if (x !== "inbox" && x !== "focus") return false;
    setState(shiftOrder(state, x, y, a === "up" ? -1 : 1));
    return true;
  }

  if (a === "page" && x) {
    setPage(x as Page);
    return true;
  }

  if (a === "project" && x) {
    openProjectFromAction(x);
    return true;
  }

  if (a === "reset") {
    resetDemo();
    return true;
  }

  if (a === "theme") {
    toggleTheme();
    return true;
  }

  return false;
}

export function setLaterOpen(open: boolean): void {
  if (state.laterOpen === open) return;
  setState({ ...state, laterOpen: open });
}
