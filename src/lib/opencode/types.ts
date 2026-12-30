import type { FormInfo, PermissionRequest } from "@opencode/client";

export type TriageState =
  | "needs_you" // Agent asked a question / form option, OR finished turn and is waiting for your steer
  | "working" // OpenCode agent is actively generating / running tools
  | "queued"; // Idle / manual task / or queued for OpenCode agent

export type OpenCodeRepo = {
  label: string;
  dir: string;
};

export type OpenCodeServer = {
  /** Short slug used in Todoist `[opencode:srv=<id>]` and `~<id>` quick-add syntax */
  id: string;
  /** Display label, e.g. "MacBook Local", "Cloud Devbox", "Home Server" */
  name: string;
  /** Empty = `/opencode-api` (local Vite bridge), or remote URL e.g. `https://devbox.ts.net/api` */
  endpoint: string;
  /** Optional Basic auth password when connecting directly to `opencode serve` */
  password?: string;
  /** Default workspace directory on that server (e.g. `/Users/justinyu` or `/home/ubuntu`) */
  defaultDir?: string;
  /** Preferred default model on this execution server */
  defaultModel?: string;
  /** Projects / repositories available on this execution server */
  repos?: OpenCodeRepo[];
  /** Whether to poll this server for live sessions */
  enabled?: boolean;
};

export type OpenCodeConfig = {
  /** Legacy primary endpoint (mirrored to default server) */
  endpoint: string;
  /** Legacy primary password (mirrored to default server) */
  password: string;
  /** When true and a target OpenCode server is connected, automatically start tasks marked `queue=1` */
  autoRunQueued: boolean;
  /** Default execution server ID when a task doesn't specify `srv=...` */
  defaultServerId: string;
  /** Global preferred default model when no task/server model is set */
  defaultModel?: string;
  /** Favorite model keys (`providerID/id`) shown first in model selectors */
  favoriteModels?: string[];
  /** Favorite project labels or dirs pinned to the top of project dropdowns */
  favoriteProjects?: string[];
  /** Configured execution servers (local laptop, remote devboxes, homelab, etc.) */
  servers: OpenCodeServer[];
};

export type OpenCodeVerifyResult = {
  serverId: string;
  serverName: string;
  ok: boolean;
  endpoint: string;
  sessionCount: number;
  activeCount: number;
  latencyMs: number;
  error?: string;
  errorKind?: "auth" | "connection" | "mixed_content" | "http";
  checkedAt: number;
};

export type OpenCodeModelRef = {
  id: string;
  providerID: string;
  variant?: string;
};

export type OpenCodeModelOption = {
  /** Combined `providerID/id` key */
  key: string;
  providerID: string;
  id: string;
  name: string;
  isDefault?: boolean;
};

export type OpenCodeFormRequest = FormInfo;
export type FormDraft = Record<string, string | string[]>;
export type OpenCodePermissionRequest = PermissionRequest;

export type OpenCodeLiveSession = {
  id: string;
  title: string;
  directory: string;
  repoShort: string;
  serverId: string;
  serverName: string;
  modelKey?: string;
  status: "running" | "question" | "ready" | "idle";
  updatedAt: number;
  busyAt?: number;
  idleAt?: number;
  viewedAt?: number;
  cost?: number;
  form?: OpenCodeFormRequest;
  permission?: OpenCodePermissionRequest;
};

export type OpenCodeSlashItem = {
  id: string;
  name: string;
  description: string;
  kind: "command" | "skill" | "tool";
  argHint?: string;
};

export type OpenCodeFileAttachment = {
  uri: string;
  name?: string;
  mime?: string;
  size?: number;
  source?: { type: "inline" } | { type: "uri"; uri: string };
};

export type SessionFileDiff = {
  file: string;
  shortFile: string;
  additions: number;
  deletions: number;
  patch: string;
};

export type SessionToolStep = {
  name: string;
  detail: string;
  label: string;
  status: "running" | "completed" | "error";
};

export type SessionStepItem =
  | { kind: "reasoning"; text: string }
  | {
      kind: "tool";
      name: string;
      detail: string;
      label: string;
      status: "running" | "completed" | "error";
    };

export type SessionTurnFile = {
  name?: string;
  mime: string;
  data?: string;
};

export type SessionTurn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  files?: SessionTurnFile[];
  tools: string[];
  steps: SessionStepItem[];
  hasOpaqueReasoning?: boolean;
  isStreaming?: boolean;
  timestamp?: number;
};

export type SessionSummary = {
  lastAssistantText: string;
  lastToolCall?: string;
  recentTools: SessionToolStep[];
  filesChanged: SessionFileDiff[];
  totalAdditions: number;
  totalDeletions: number;
  totalCost?: number;
  turns: SessionTurn[];
  updatedAt?: number;
};

export type TaskMetaStatus = "backlog" | "queued" | "running" | "needs_you" | "done";

export type TaskMeta = {
  note: string;
  prompt: string;
  repo: string;
  server?: string;
  model?: string;
  sessions: string[];
  queued?: boolean;
  status?: TaskMetaStatus;
  jira?: string;
  parked?: boolean;
  wait?: string;
};

export interface TaskDraft {
  title?: string;
  note?: string;
  prompt?: string;
  replyText?: string;
  notesOpen?: boolean;
}

export interface TaskContextCopyInput {
  taskId: string;
  title: string;
  projectName?: string;
  priority?: number;
  durationMinutes?: number;
  jiraKey?: string;
  notes?: string;
  serverId?: string;
  repo?: string;
  directory?: string;
  sessionId?: string;
  lastAssistantText?: string;
}

export type BacklogSignal = "blocker" | "deadline" | "recent" | "agent" | "quick";

export type TriageTaskInput = {
  id: string;
  content: string;
  priority: number;
  description?: string | null;
  due?: { datetime?: string; date: string } | null;
  duration?: { amount: number; unit: string } | null;
  added_at?: string;
};

export type BacklogSuggestion = {
  taskId: string;
  score: number;
  suggestedMinutes: number;
  strategy: "focus" | "agent";
  signals: BacklogSignal[];
  targetServerId?: string;
  targetRepo?: string;
};

export type TriageResult = {
  suggestions: BacklogSuggestion[];
  source: "opencode" | "heuristic";
  serverName?: string;
  modelLabel?: string;
};

export type JiraAssignedIssue = {
  key: string;
  summary: string;
  status: string;
  priority?: string;
  url?: string;
  description?: string;
  suggestedRepo?: string;
  matchedSessionIds?: string[];
};

export type JiraPullResult = {
  issues: JiraAssignedIssue[];
  serverName?: string;
  fetchedAt: number;
  error?: string;
};
