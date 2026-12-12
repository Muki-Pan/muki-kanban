import type { UiState } from "../data/types";
import { renderFocusDetail } from "../components/FocusDetail";
import { renderFocusTabs } from "../components/FocusTabs";
import { renderInboxList, renderLaterList } from "../components/MessageList";

export function renderDashboard(state: UiState): string {
  const selected =
    state.selectedFocusId && state.buckets.focus.includes(state.selectedFocusId)
      ? state.selectedFocusId
      : (state.buckets.focus[0] ?? null);

  const focusBody =
    state.buckets.focus.length === 0
      ? `<div class="focus-empty">从 Inbox 选择一件接下来想做的事。</div>`
      : `${renderFocusTabs({ ...state, selectedFocusId: selected })}${
          selected ? renderFocusDetail(selected, { ...state, selectedFocusId: selected }) : ""
        }`;

  return `<div class="layout">
    <aside>
      <div class="head">
        <h2>Inbox <span class="count">${state.buckets.inbox.length}</span></h2>
        <button type="button" class="ghost" data-act="sort">${state.sortMode ? "✓ 完成排序" : "↕ 排序"}</button>
      </div>
      <div class="stack" id="inbox">${renderInboxList(state)}</div>
      <details id="later" class="later" ${state.laterOpen ? "open" : ""}>
        <summary>
          <strong>Later <span class="count">${state.buckets.later.length}</span></strong>
          <span class="arrow small">⌄</span>
        </summary>
        <div class="stack" id="later-list">${renderLaterList(state)}</div>
      </details>
    </aside>
    <section>
      <div class="head">
        <h2>Focus <span class="count">${state.buckets.focus.length}/3</span></h2>
        ${state.buckets.focus.length === 3 ? '<span class="small">Focus 已满</span>' : ""}
      </div>
      ${focusBody}
    </section>
  </div>`;
}
