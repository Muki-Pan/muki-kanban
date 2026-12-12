import type { UiState } from "../data/types";
import { renderMessageItem } from "./MessageItem";

export function renderInboxList(state: UiState): string {
  if (state.buckets.inbox.length === 0) {
    return `<div class="empty">Inbox 已清空</div>`;
  }
  return state.buckets.inbox
    .map((id) => renderMessageItem(id, "inbox", state))
    .join("");
}

export function renderLaterList(state: UiState): string {
  if (state.buckets.later.length === 0) {
    return `<div class="empty">暂无暂缓事项</div>`;
  }
  return state.buckets.later
    .map((id) => renderMessageItem(id, "later", state))
    .join("");
}
