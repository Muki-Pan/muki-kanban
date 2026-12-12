export type SuggestedPriority = "high" | "medium" | "low";
export type Bucket = "inbox" | "focus" | "later" | "done";
export type Page = "dashboard" | "projects" | "journal" | "project";

export type AgentRef = {
  id: string;
  name: string;
  platform: string;
  iconKey?: "chatgpt" | "cursor" | "codex";
};

export type RoadmapPhase = {
  id: string;
  label: string;
  state: "complete" | "current" | "upcoming";
};

export type DashboardAction = {
  id: string;
  projectId: string;
  title: string;
  reason: string;
  suggestedPriority: SuggestedPriority;
  agent: AgentRef;
  /** Safe mock/test URL only — never real private session links */
  resumeUrl: string | null;
  bucket: Bucket;
  userOrder: number;
  phaseId: string | null;
};

export type Project = {
  id: string;
  name: string;
  color: string;
  phases: RoadmapPhase[];
};

export type BucketState = {
  inbox: string[];
  focus: string[];
  later: string[];
  done: string[];
};

export type UiState = {
  buckets: BucketState;
  selectedFocusId: string | null;
  expandedRoadmapId: string | null;
  confirmEndId: string | null;
  sortMode: boolean;
  laterOpen: boolean;
  page: Page;
  projectId: string | null;
  theme: "dark" | "light";
  announce: string;
};
