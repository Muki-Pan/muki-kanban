import { describe, expect, it } from "vitest";
import {
  actions,
  createInitialUiState,
  dualActionFixture,
} from "../data/fixtures";
import { isSafeResumeUrl } from "../utils/url";
import { moveAction, selectFocus, shiftOrder } from "./machine";

describe("dashboard state machine", () => {
  it("moves Inbox → Later with same id and no duplicate", () => {
    const start = createInitialUiState();
    const result = moveAction(start, "act-pluvia-review", "inbox", "later", "回顾");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.buckets.inbox).not.toContain("act-pluvia-review");
    expect(result.state.buckets.later).toEqual(["act-pluvia-review"]);
    expect(result.state.laterOpen).toBe(true);

    const back = moveAction(result.state, "act-pluvia-review", "later", "inbox");
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.state.buckets.inbox.filter((id) => id === "act-pluvia-review")).toHaveLength(1);

    const illegal = moveAction(back.state, "act-pluvia-review", "later", "inbox");
    expect(illegal.ok).toBe(false);
  });

  it("Inbox → Focus selects new action and enforces 3 limit", () => {
    let state = createInitialUiState();
    let r = moveAction(state, "act-pluvia-review", "inbox", "focus");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.selectedFocusId).toBe("act-pluvia-review");
    expect(r.state.buckets.focus).toHaveLength(3);

    state = r.state;
    r = moveAction(state, "act-waterfall-ia", "inbox", "focus");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("focus-full");
  });

  it("rejects illegal transitions and source mismatch", () => {
    const state = createInitialUiState();
    expect(moveAction(state, "act-lyric-editor", "inbox", "later").ok).toBe(false);
    expect(moveAction(state, "missing", "inbox", "later").ok).toBe(false);
    expect(moveAction(state, "act-pluvia-review", "inbox", "done").ok).toBe(false);
  });

  it("Focus → Later clears selection to remaining first", () => {
    const state = createInitialUiState();
    const r = moveAction(state, "act-lyric-editor", "focus", "later");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.selectedFocusId).toBe("act-portfolio-cases");
    expect(r.state.laterOpen).toBe(true);
  });

  it("end path is Focus → done only after move", () => {
    const state = createInitialUiState();
    const r = moveAction(state, "act-lyric-editor", "focus", "done");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.buckets.done).toContain("act-lyric-editor");
    expect(r.state.buckets.focus).not.toContain("act-lyric-editor");

    const undo = moveAction(r.state, "act-lyric-editor", "done", "inbox");
    expect(undo.ok).toBe(true);
    if (!undo.ok) return;
    expect(undo.state.buckets.inbox).toContain("act-lyric-editor");
  });

  it("manual sort changes order without changing priority suggestions", () => {
    const state = createInitialUiState();
    const next = shiftOrder(state, "inbox", "act-pluvia-review", 1);
    expect(next.buckets.inbox).toEqual([
      "act-waterfall-ia",
      "act-pluvia-review",
    ]);
    const action = actions.find((a) => a.id === "act-pluvia-review");
    expect(action?.suggestedPriority).toBe("low");
  });

  it("selectFocus only switches detail for focus members", () => {
    const state = createInitialUiState();
    expect(selectFocus(state, "act-portfolio-cases").selectedFocusId).toBe(
      "act-portfolio-cases",
    );
    expect(selectFocus(state, "act-pluvia-review").selectedFocusId).toBe(
      "act-lyric-editor",
    );
  });

  it("same project can hold two distinct Action IDs", () => {
    const state = createInitialUiState();
    const withDual = {
      ...state,
      buckets: {
        ...state.buckets,
        inbox: [...state.buckets.inbox, dualActionFixture.id],
      },
    };
    // Simulate catalog awareness — IDs remain distinct keys
    expect(dualActionFixture.projectId).toBe("proj-waterfall");
    expect(dualActionFixture.id).not.toBe("act-waterfall-ia");
    const a = moveAction(withDual, "act-waterfall-ia", "inbox", "later");
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.state.buckets.inbox).toContain(dualActionFixture.id);
    expect(a.state.buckets.later).toContain("act-waterfall-ia");
    expect(a.state.buckets.later).not.toContain(dualActionFixture.id);
  });

  it("resume URL validation allows only http(s)", () => {
    expect(isSafeResumeUrl("https://example.com/resume/x")).toBe(true);
    expect(isSafeResumeUrl("http://localhost:5173")).toBe(true);
    expect(isSafeResumeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeResumeUrl(null)).toBe(false);
    expect(isSafeResumeUrl("")).toBe(false);
  });

  it("Portfolio fixture has null resume link", () => {
    const portfolio = actions.find((a) => a.id === "act-portfolio-cases");
    expect(portfolio?.resumeUrl).toBeNull();
    expect(isSafeResumeUrl(portfolio?.resumeUrl)).toBe(false);
  });
});
