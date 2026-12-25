export const PAGE = 50;

export type Role = "focus" | "buffer" | "waiting" | "backlog" | "done";
export type RoleMap = Partial<Record<Role, string>>; // role -> todoist_section_id
export type SectionInfo = { id: string; name: string };

export const ROLE_DEF: { role: Role; label: string; names: string[] }[] = [
  { role: "focus", label: "Focus", names: ["focus", "today"] },
  { role: "buffer", label: "Buffer", names: ["buffer"] },
  { role: "waiting", label: "Waiting", names: ["waiting", "pending", "parked", "blocked"] },
  { role: "backlog", label: "Backlog", names: ["backlog", "inbox", "later", "someday"] },
  { role: "done", label: "Done", names: ["done"] },
];

export type Prefs = {
  focusCap: number;
  durations: number[];
  bufferOn: boolean;
  timerEnd: "hard" | "gentle";
  planBanner: boolean;
  completeAction: "done" | "close";
  defaultMinutes: number;
  deviceOn: boolean;
  screenOffMin: number;
};

export const DEFAULT_PREFS: Prefs = {
  focusCap: 3,
  durations: [5, 10, 15, 25, 50, 90],
  bufferOn: true,
  timerEnd: "hard",
  planBanner: true,
  completeAction: "done",
  defaultMinutes: 5,
  deviceOn: false,
  screenOffMin: 5,
};

export type Task = {
  id: string;
  content: string;
  priority: number; // 4 = highest
  project_id?: string | null;
  section_id?: string | null;
  description?: string | null;
  due?: { datetime?: string; date: string } | null;
  duration?: { amount: number; unit: string } | null;
  added_at?: string;
};

export type Project = { id: string; name: string; is_favorite?: boolean };
export type SectionMap = Record<string, string>; // lowercase section name -> id

export type Session = {
  task_id: string;
  task_name: string;
  planned_minutes: number;
  actual_minutes: number;
  agent_minutes?: number;
  opencode_sessions?: string[];
  repo?: string;
  completed: boolean;
  timestamp: number;
  synced?: boolean;
};

export type Mutation = { path: string; method: string; body?: object; localId?: string };
export type CompletedItem = { id: string; content: string; completed_at: string };

export type AddExtra = {
  repo?: string;
  server?: string;
  model?: string;
  prompt?: string;
  note?: string;
  sessions?: string[];
  jira?: string;
  mode?: "save" | "drive" | "agent";
  captureFields?: { duration?: number; priority?: number; sectionName?: string };
  targetRole?: Role;
};

export type MappingProps = {
  sectionList: SectionInfo[];
  roles: RoleMap;
  bufferOn: boolean;
  onCreate: (name: string) => Promise<SectionInfo>;
  onSave: (r: RoleMap) => void;
};
