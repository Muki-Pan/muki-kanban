import { getAction } from "../data/fixtures";
import type { Bucket, UiState } from "../data/types";
import { canMoveToFocus } from "../state/machine";
import { renderAgentBadge } from "./AgentBadge";
import { escapeHtml, renderProjectMeta } from "./ProjectMeta";

function sortArrows(key: "inbox" | "focus", id: string, state: UiState): string {
  const list = state.buckets[key];
  const index = list.indexOf(id);
  const upDisabled = index <= 0;
  const downDisabled = index < 0 || index === list.length - 1;
  return (
    `<button type="button" class="sortbtn" data-act="up:${key}:${id}" ${upDisabled ? "disabled" : ""}>↑</button>` +
    `<button type="button" class="sortbtn" data-act="down:${key}:${id}" ${downDisabled ? "disabled" : ""}>↓</button>`
  );
}

export function renderMessageItem(
  id: string,
  from: "inbox" | "later",
  state: UiState,
): string {
  const action = getAction(id);
  if (!action) return "";

  let ops = "";
  if (from === "inbox") {
    const focusDisabled = !canMoveToFocus(state);
    ops =
      (state.sortMode ? sortArrows("inbox", id, state) : "") +
      `<button type="button" class="ghost" data-act="move:${id}:inbox:later">稍后</button>` +
      `<button type="button" class="secondary" data-act="move:${id}:inbox:focus" ${focusDisabled ? "disabled" : ""}>先做 →</button>`;
  } else {
    ops = `<button type="button" class="secondary" data-act="move:${id}:later:inbox">↩ 扔回 Inbox</button>`;
  }

  return `<article class="msg" data-id="${id}" data-bucket="${from as Bucket}">
    ${renderProjectMeta(action)}
    <h3>${escapeHtml(action.title)}</h3>
    <p>${escapeHtml(action.reason)}</p>
    <div class="actions">${renderAgentBadge(action.agent)}<span class="spacer"></span>${ops}</div>
  </article>`;
}
