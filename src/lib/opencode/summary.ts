import { openCodeClient, resolveServer } from "./config.ts";
import type {
  SessionFileDiff,
  SessionSummary,
  SessionToolStep,
  SessionTurn,
  SessionTurnFile,
} from "./types.ts";

const summaryCache = new Map<
  string,
  { updatedAt: number; fetchedAt: number; summary: SessionSummary }
>();

export function invalidateSessionSummary(sessionID: string) {
  const existing = summaryCache.get(sessionID);
  if (existing) {
    summaryCache.set(sessionID, { updatedAt: 0, fetchedAt: 0, summary: existing.summary });
  }
}

function shortFilePath(p: string): string {
  const clean = p.trim().replace(/^\/+/, "");
  const parts = clean.split("/");
  return parts.length > 2 ? parts.slice(-2).join("/") : clean;
}

function stripPatchHeader(patch: string): string {
  const lines = patch.split("\n");
  const idx = lines.findIndex((l) => l.startsWith("@@"));
  const body = idx !== -1 ? lines.slice(idx) : lines;
  return body.slice(0, 60).join("\n");
}

function buildFallbackPatch(oldStr?: string, newStr?: string) {
  const oldLines = oldStr ? oldStr.split("\n") : [];
  const newLines = newStr ? newStr.split("\n") : [];
  const header = `@@ -1,${oldLines.length} +1,${newLines.length} @@`;
  return {
    patch: [
      header,
      ...oldLines.slice(0, 18).map((l) => `- ${l}`),
      ...newLines.slice(0, 24).map((l) => `+ ${l}`),
    ].join("\n"),
    additions: newLines.length,
    deletions: oldLines.length,
  };
}

export async function fetchOpenCodeSessionSummary(
  sessionID: string,
  knownUpdatedAt = 0,
  serverId?: string,
  forceRefresh = false,
): Promise<SessionSummary | null> {
  const cached = summaryCache.get(sessionID);
  if (
    !forceRefresh &&
    cached &&
    cached.summary.lastAssistantText &&
    Date.now() - cached.fetchedAt < 2500 &&
    knownUpdatedAt > 0 &&
    cached.updatedAt >= knownUpdatedAt
  ) {
    return cached.summary;
  }
  const srv = resolveServer(serverId);
  try {
    const { data: msgs } = await openCodeClient(srv).message.list({ sessionID, limit: 50 });
    let lastAssistantText = "";
    let lastErrorText = "";
    let lastToolCall: string | undefined;
    let updatedAt = knownUpdatedAt;
    let totalCost = 0;
    let hasCost = false;
    const groupedTurns: SessionTurn[] = [];
    const allToolSteps: SessionToolStep[] = [];
    const fileDiffMap = new Map<string, SessionFileDiff>();

    for (const m of [...msgs].reverse()) {
      if (m.type === "assistant" && typeof m.cost === "number" && Number.isFinite(m.cost)) {
        totalCost += m.cost;
        hasCost = true;
      }
      const msgTime =
        (m.type === "assistant" ? m.time?.completed : undefined) ?? m.time?.created ?? 0;
      if (msgTime > updatedAt) updatedAt = msgTime;

      if (m.type === "assistant" && m.error?.message?.trim()) {
        lastErrorText = `⚠️ ${m.error.message.trim()}`;
        const prevTurn = groupedTurns[groupedTurns.length - 1];
        if (prevTurn && prevTurn.role === "assistant" && !prevTurn.text) {
          prevTurn.text = lastErrorText;
        }
      }

      if (m.type === "user") {
        lastErrorText = "";
        const displayText = m.metadata?.displayText;
        const joinedUser = (m.text || (typeof displayText === "string" ? displayText : "")).trim();
        const userFiles: SessionTurnFile[] = (m.files ?? [])
          .filter((f) => Boolean(f?.mime || f?.name || f?.data))
          .map((f) => ({
            name: f.name,
            mime: f.mime || "application/octet-stream",
            data: f.data,
          }));
        if (joinedUser || userFiles.length > 0) {
          groupedTurns.push({
            id: m.id ?? `user_${groupedTurns.length}`,
            role: "user",
            text: joinedUser,
            ...(userFiles.length > 0 ? { files: userFiles } : {}),
            tools: [],
            steps: [],
            timestamp: m.time?.created,
          });
        }
        continue;
      }

      if (m.type === "skill") {
        const skillLabel = (m.skill || m.name || "").trim();
        if (skillLabel) {
          const prevTurn = groupedTurns[groupedTurns.length - 1];
          if (!prevTurn || prevTurn.role !== "user" || !prevTurn.text.includes(skillLabel)) {
            groupedTurns.push({
              id: m.id ?? `skill_${groupedTurns.length}`,
              role: "user",
              text: `/${skillLabel}`,
              tools: [],
              steps: [],
              timestamp: m.time?.created,
            });
          }
        }
        continue;
      }

      if (m.type !== "assistant") continue;

      let curTurn = groupedTurns[groupedTurns.length - 1];
      if (!curTurn || curTurn.role !== "assistant") {
        curTurn = {
          id: m.id ?? `asst_${groupedTurns.length}`,
          role: "assistant",
          text: "",
          tools: [],
          steps: [],
          timestamp: m.time?.created,
        };
        groupedTurns.push(curTurn);
      }

      for (const part of m.content ?? []) {
        if (part.type === "reasoning") {
          const rText = part.text?.trim() ?? "";
          if (rText) curTurn.steps.push({ kind: "reasoning", text: rText });
          else curTurn.hasOpaqueReasoning = true;
          continue;
        }

        if (part.type === "tool" && part.name) {
          const state = part.state;
          const input = state.status === "streaming" ? undefined : state.input;
          const metadata = state.status === "streaming" ? undefined : state.metadata;
          const field = (key: string) =>
            typeof input?.[key] === "string" ? input[key] : undefined;
          const path = field("path");
          const pattern = field("pattern");
          const questionDetail =
            part.name === "question" && Array.isArray(input?.questions)
              ? (() => {
                  const ans = metadata?.answers;
                  const picked = Array.isArray(ans)
                    ? ans.flatMap((a) => (Array.isArray(a) ? a : [])).filter(Boolean)
                    : [];
                  const headers = input.questions
                    .map((q) =>
                      q && typeof q === "object" && !Array.isArray(q) ? q.header || q.question : "",
                    )
                    .filter(Boolean)
                    .join(", ");
                  return picked.length > 0
                    ? `${headers ? `${headers} → ` : ""}${picked.join(", ")}`
                    : headers;
                })()
              : "";
          const rawDetail =
            questionDetail ||
            field("command")?.replace(/\s+/g, " ").trim() ||
            (path && pattern
              ? `${pattern} in ${shortFilePath(path)}`
              : path && shortFilePath(path)) ||
            pattern ||
            field("query") ||
            field("url") ||
            field("id") ||
            field("description") ||
            "";
          const shortDetail =
            rawDetail && rawDetail.length > 56 ? `${rawDetail.slice(0, 53)}…` : rawDetail;
          const label = shortDetail ? `${part.name} ${shortDetail}` : part.name;
          const st = part.state?.status;
          const status: SessionToolStep["status"] =
            st === "running" || st === "streaming"
              ? "running"
              : st === "error"
                ? "error"
                : "completed";
          const stepObj: SessionToolStep = { name: part.name, detail: shortDetail || "", label, status };
          allToolSteps.push(stepObj);
          curTurn.tools.push(label);
          curTurn.steps.push({ kind: "tool", ...stepObj });
          lastToolCall = label;

          const metaFiles = metadata?.files;
          if (Array.isArray(metaFiles) && metaFiles.length > 0) {
            for (const mf of metaFiles) {
              if (!mf || typeof mf !== "object" || Array.isArray(mf)) continue;
              const file = typeof mf.file === "string" && mf.file.trim();
              if (!file) continue;
              const prev = fileDiffMap.get(file);
              const cleanPatch = typeof mf.patch === "string" ? stripPatchHeader(mf.patch) : "";
              fileDiffMap.set(file, {
                file,
                shortFile: shortFilePath(file),
                additions: (prev?.additions ?? 0) + (typeof mf.additions === "number" ? mf.additions : 0),
                deletions: (prev?.deletions ?? 0) + (typeof mf.deletions === "number" ? mf.deletions : 0),
                patch: cleanPatch || prev?.patch || "",
              });
            }
          } else if ((part.name === "edit" || part.name === "write") && path) {
            const file = path.trim();
            const prev = fileDiffMap.get(file);
            const fb =
              part.name === "edit"
                ? buildFallbackPatch(field("oldString"), field("newString"))
                : buildFallbackPatch(undefined, field("content"));
            fileDiffMap.set(file, {
              file,
              shortFile: shortFilePath(file),
              additions: (prev?.additions ?? 0) + fb.additions,
              deletions: (prev?.deletions ?? 0) + fb.deletions,
              patch: fb.patch || prev?.patch || "",
            });
          }
          continue;
        }

        if (part.type === "text" && part.text?.trim()) {
          const cleanText = part.text.trim();
          curTurn.text = curTurn.text ? `${curTurn.text}\n\n${cleanText}` : cleanText;
        }
      }

      if (m.error?.message?.trim() && !curTurn.text) {
        curTurn.text = `⚠️ ${m.error.message.trim()}`;
      }
    }

    for (let i = groupedTurns.length - 1; i >= 0; i--) {
      const t = groupedTurns[i];
      if (t.role === "assistant" && t.text.trim()) {
        lastAssistantText = t.text.trim();
        break;
      }
    }
    if (!lastAssistantText) {
      lastAssistantText = lastErrorText || cached?.summary.lastAssistantText || "";
    }

    const filesChanged = Array.from(fileDiffMap.values());
    let totalAdditions = 0;
    let totalDeletions = 0;
    for (const f of filesChanged) {
      totalAdditions += f.additions;
      totalDeletions += f.deletions;
    }

    const summary: SessionSummary = {
      lastAssistantText,
      lastToolCall,
      recentTools: allToolSteps.slice(-4),
      filesChanged,
      totalAdditions,
      totalDeletions,
      ...(hasCost ? { totalCost } : {}),
      turns: groupedTurns.slice(-24),
      updatedAt,
    };
    summaryCache.set(sessionID, {
      updatedAt: lastAssistantText ? updatedAt : 0,
      fetchedAt: Date.now(),
      summary,
    });
    return summary;
  } catch {
    return cached?.summary ?? null;
  }
}
