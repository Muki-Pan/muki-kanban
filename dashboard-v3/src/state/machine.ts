import { FOCUS_LIMIT } from "../data/fixtures";
import type { Bucket, BucketState, UiState } from "../data/types";

const transitions: Record<Bucket, Bucket[]> = {
  inbox: ["focus", "later"],
  later: ["inbox"],
  focus: ["later", "done"],
  done: ["inbox"],
};

export type MoveResult =
  | { ok: true; state: UiState }
  | { ok: false; reason: string; state: UiState };

function findBucket(buckets: BucketState, id: string): Bucket | null {
  for (const key of ["inbox", "focus", "later", "done"] as Bucket[]) {
    if (buckets[key].includes(id)) return key;
  }
  return null;
}

export function moveAction(
  state: UiState,
  id: string,
  from: Bucket,
  to: Bucket,
  titleForAnnounce?: string,
): MoveResult {
  const actual = findBucket(state.buckets, id);
  if (actual == null) {
    return { ok: false, reason: "missing-id", state };
  }
  if (actual !== from) {
    return { ok: false, reason: "source-mismatch", state };
  }
  if (!transitions[from]?.includes(to)) {
    return { ok: false, reason: "illegal-transition", state };
  }
  if (state.buckets[to].includes(id)) {
    return { ok: false, reason: "already-in-target", state };
  }
  if (to === "focus" && state.buckets.focus.length >= FOCUS_LIMIT) {
    return { ok: false, reason: "focus-full", state };
  }

  const nextBuckets: BucketState = {
    inbox: [...state.buckets.inbox],
    focus: [...state.buckets.focus],
    later: [...state.buckets.later],
    done: [...state.buckets.done],
  };
  nextBuckets[from] = nextBuckets[from].filter((x) => x !== id);
  nextBuckets[to] = [...nextBuckets[to], id];

  let selectedFocusId = state.selectedFocusId;
  let expandedRoadmapId = state.expandedRoadmapId;
  let laterOpen = state.laterOpen;

  if (to === "focus") {
    selectedFocusId = id;
    expandedRoadmapId = null;
  }
  if (from === "focus" && selectedFocusId === id) {
    selectedFocusId = nextBuckets.focus[0] ?? null;
  }
  if (to === "later") {
    laterOpen = true;
  }

  const announce = titleForAnnounce
    ? `${titleForAnnounce} → ${to}`
    : `${id} → ${to}`;

  return {
    ok: true,
    state: {
      ...state,
      buckets: nextBuckets,
      selectedFocusId,
      expandedRoadmapId,
      confirmEndId: null,
      laterOpen,
      announce,
    },
  };
}

export function shiftOrder(
  state: UiState,
  key: "inbox" | "focus",
  id: string,
  delta: -1 | 1,
): UiState {
  const list = [...state.buckets[key]];
  const index = list.indexOf(id);
  if (index < 0) return state;
  const next = index + delta;
  if (next < 0 || next >= list.length) return state;
  [list[index], list[next]] = [list[next], list[index]];
  return {
    ...state,
    buckets: { ...state.buckets, [key]: list },
  };
}

export function selectFocus(state: UiState, id: string): UiState {
  if (!state.buckets.focus.includes(id)) return state;
  return {
    ...state,
    selectedFocusId: id,
    expandedRoadmapId: null,
    confirmEndId: null,
  };
}

export function canMoveToFocus(state: UiState): boolean {
  return state.buckets.focus.length < FOCUS_LIMIT;
}
