import type { OpenCodeConfig, OpenCodeRepo, OpenCodeServer } from "./types.ts";

export const DEFAULT_WORKSPACE_DIR = "/Users/justinyu";
export const ORCA_BRIDGE_DEFAULT_ENDPOINT = "http://127.0.0.1:49375/api";
export const ORCA_LAUNCHER_URL = "tasktorun-orca://start";

export const ORCA_DEFAULT_SERVER: OpenCodeServer = {
  id: "orca",
  name: "Orca Local (Antigravity)",
  endpoint: ORCA_BRIDGE_DEFAULT_ENDPOINT,
  password: "",
  defaultDir: DEFAULT_WORKSPACE_DIR,
  repos: [],
  enabled: true,
};

export const KNOWN_REPOS: OpenCodeRepo[] = [
  { label: "vyond/devops", dir: "/Users/justinyu/Develop/vyond/devops" },
  { label: "vyond/eks-manifest", dir: "/Users/justinyu/Develop/vyond/eks-manifest" },
  {
    label: "vyond/qa-autotest-account-pool",
    dir: "/Users/justinyu/Develop/vyond/qa-autotest-account-pool",
  },
  { label: "vyond/turbo", dir: "/Users/justinyu/Develop/vyond/turbo" },
  { label: "vyond/next", dir: "/Users/justinyu/Develop/vyond/next" },
  {
    label: "vyond/devops-software-review-hub",
    dir: "/Users/justinyu/Develop/vyond/devops-software-review-hub",
  },
  {
    label: "vyond/devops-ai-helper",
    dir: "/Users/justinyu/Develop/vyond/devops-ai-helper",
  },
  {
    label: "my-timebox-focus-app",
    dir: "/Users/justinyu/Develop/my-diy-random-thing/my-timebox-focus-app",
  },
];

export const DEFAULT_SERVERS: OpenCodeServer[] = [
  {
    id: "local",
    name: "MacBook Local",
    endpoint: "",
    password: "",
    defaultDir: DEFAULT_WORKSPACE_DIR,
    repos: KNOWN_REPOS,
    enabled: true,
  },
  {
    id: "devbox",
    name: "Cloud Devbox",
    endpoint: "https://devbox.vyond.ts.net/api",
    password: "",
    defaultDir: "/home/ubuntu/vyond",
    repos: [
      { label: "vyond/devops", dir: "/home/ubuntu/vyond/devops" },
      { label: "vyond/eks-manifest", dir: "/home/ubuntu/vyond/eks-manifest" },
      { label: "vyond/turbo", dir: "/home/ubuntu/vyond/turbo" },
      {
        label: "vyond/qa-autotest-account-pool",
        dir: "/home/ubuntu/vyond/qa-autotest-account-pool",
      },
    ],
    enabled: false,
  },
  {
    id: "homelab",
    name: "Home Server",
    endpoint: "http://opencode:4096/api",
    password: "",
    defaultDir: "/workspace",
    repos: [
      { label: "my-timebox-focus-app", dir: "/workspace/my-timebox-focus-app" },
      { label: "homelab/infra", dir: "/workspace/infra" },
    ],
    enabled: true,
  },
];

export const DEFAULT_OC_CONFIG: OpenCodeConfig = {
  endpoint: "",
  password: "",
  autoRunQueued: true,
  defaultServerId: "local",
  defaultModel: "",
  favoriteModels: [],
  favoriteProjects: [],
  servers: DEFAULT_SERVERS,
};
