import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SlashCommandMenu } from "../../components/SlashCommandMenu";
import { useApp } from "../../context/AppContext";
import { useSlashAutocomplete } from "../../hooks/useSlashAutocomplete";
import { KNOWN_REPOS, mergeRepos, partitionReposByFavorite, resolveRepoDir } from "../../lib/opencode";
import { load, save } from "../../lib/storage";
import { deriveTitleFromPrompt, parseAdd, shortRepo } from "../../lib/todoist/helpers";
import type { AddExtra } from "../../lib/todoist/types";
import { resolveLastWorkableTarget } from "../../lib/todoist/workableTarget";
import { ComposerTargetBar } from "./ComposerTargetBar";

export function TaskComposer({
  draftKey,
  onCancel,
  defaultToLastWorkableTarget = false,
  onAdd,
}: {
  draftKey: string;
  onCancel: () => void;
  defaultToLastWorkableTarget?: boolean;
  onAdd: (raw: string, extra?: AddExtra) => Promise<string | undefined>;
}) {
  const { todoist, oc } = useApp();
  const ocServers = oc.ocConfig.servers;
  const defaultServerId = oc.ocConfig.defaultServerId;
  const defaultModel = oc.ocConfig.defaultModel ?? "";

  const [v, setV] = useState(() => load(draftKey, ""));
  const [showDetails, setShowDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [saveError, setSaveError] = useState(false);
  const [pasteMark, setPasteMark] = useState<{ offset: number; scroll: number } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const userTouchedTargetRef = useRef(false);

  const initialTarget = defaultToLastWorkableTarget
    ? resolveLastWorkableTarget(ocServers, oc.ocServerOnlineById, defaultServerId)
    : { server: defaultServerId, repo: "" };
  const [pickedRepo, setPickedRepo] = useState(initialTarget.repo || "");
  const [pickedServerId, setPickedServerId] = useState(initialTarget.server);
  const [pickedModel, setPickedModel] = useState("");

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    promptRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  useEffect(() => {
    if (userTouchedTargetRef.current) return;
    if (defaultToLastWorkableTarget) {
      const next = resolveLastWorkableTarget(ocServers, oc.ocServerOnlineById, defaultServerId);
      setPickedServerId(next.server);
      setPickedRepo(next.repo || "");
      setPickedModel("");
    } else {
      setPickedServerId(defaultServerId);
    }
  }, [defaultToLastWorkableTarget, defaultServerId, ocServers, oc.ocServerOnlineById]);

  useEffect(() => save(draftKey, v), [draftKey, v]);

  const isLong = v.includes("\n") || v.length > 140;
  const parsed = isLong
    ? {
        content: v.trim(),
        duration: undefined,
        priority: undefined,
        sectionName: undefined,
        server: undefined,
        repo: undefined,
        prompt: undefined,
      }
    : parseAdd(v, todoist.sections, ocServers, oc.ocProjectsByServer);

  const effectiveServerId =
    (!userTouchedTargetRef.current && parsed.server) ||
    (pickedServerId === "none"
      ? ""
      : pickedServerId ||
        (!userTouchedTargetRef.current && (parsed.repo || parsed.prompt) ? defaultServerId : ""));
  const isAgentComposer = Boolean(effectiveServerId);

  const activeSrvObj =
    ocServers.find((s) => s.id === (effectiveServerId || defaultServerId)) ?? ocServers[0];
  const discoveredProjects = oc.ocProjectsByServer[effectiveServerId || defaultServerId] ?? [];
  const serverRepos = mergeRepos(
    activeSrvObj?.repos?.length ? activeSrvObj.repos : KNOWN_REPOS,
    discoveredProjects,
  );
  const serverModels = oc.ocModelsByServer[effectiveServerId || defaultServerId] ?? [];
  const defaultModelObj = serverModels.find((m) => m.isDefault);
  const effectiveDefaultModel =
    activeSrvObj?.defaultModel || defaultModel || defaultModelObj?.key || "";
  const effectiveRepo =
    (!userTouchedTargetRef.current && parsed.repo) || (pickedServerId === "none" ? "" : pickedRepo);
  const isTargetOnline = effectiveServerId ? (oc.ocServerOnlineById[effectiveServerId] ?? false) : false;
  const targetLabel = effectiveRepo
    ? `${effectiveServerId || "agent"}/${shortRepo(effectiveRepo)}`
    : effectiveServerId || "Human";
  const effectiveRepoDir = effectiveRepo
    ? resolveRepoDir(effectiveRepo, effectiveServerId || defaultServerId, discoveredProjects)
    : activeSrvObj?.defaultDir;

  const slash = useSlashAutocomplete({
    enabled: isAgentComposer,
    serverId: effectiveServerId || defaultServerId,
    directory: effectiveRepoDir,
    text: v,
    onTextChange: setV,
    textareaRef: promptRef,
  });

  const submit = async (mode: "save" | "agent") => {
    if (!v.trim() || submitting.current || (mode === "agent" && !effectiveServerId)) return;
    submitting.current = true;
    setBusy(true);
    setSaveError(false);
    try {
      const id = await onAdd(deriveTitleFromPrompt(parsed.content || v), {
        repo: effectiveRepo || undefined,
        server: effectiveServerId || undefined,
        model: pickedModel || effectiveDefaultModel || undefined,
        ...(effectiveServerId ? { prompt: v } : { note: v }),
        mode,
        captureFields: {
          duration: parsed.duration,
          priority: parsed.priority,
          sectionName: mode === "save" ? parsed.sectionName : undefined,
        },
      });
      if (!id) return setSaveError(true);
      save(draftKey, "");
      onCancel();
    } catch {
      setSaveError(true);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="New task"
      className="task-composer"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <fieldset disabled={busy} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-5 py-2">
          <h2 className="text-base font-semibold">New task</h2>
          <button
            type="button"
            aria-label="Close and keep draft"
            onClick={onCancel}
            className="size-10 text-xl text-zinc-400"
          >
            ×
          </button>
        </header>

        <textarea
          ref={promptRef}
          aria-label="Task description"
          placeholder="Write a task…"
          value={v}
          className="min-h-20 flex-1 resize-none overscroll-contain bg-transparent px-5 py-4 text-base leading-relaxed outline-none"
          onChange={(e) => {
            setV(e.target.value);
            slash.resetForceOpen();
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text/plain");
            if (text.length >= 300 || text.split("\n").length >= 5) {
              setPasteMark({
                offset: e.currentTarget.selectionStart,
                scroll: e.currentTarget.scrollTop,
              });
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void submit(effectiveServerId ? "agent" : "save");
            } else if (slash.isOpen) {
              if (e.key === "Tab") {
                e.preventDefault();
                slash.applySelection(slash.filteredItems[slash.slashIndex] ?? slash.filteredItems[0]);
              } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const step = e.key === "ArrowDown" ? 1 : -1;
                slash.setSlashIndex(
                  (i) => (i + step + slash.filteredItems.length) % slash.filteredItems.length,
                );
              } else if (e.key === "Escape") {
                e.preventDefault();
                slash.dismiss();
              }
            }
          }}
        />

        {pasteMark && (
          <button
            type="button"
            className="self-start px-5 py-2 text-xs text-sky-300"
            onClick={() => {
              const editor = promptRef.current!;
              editor.focus({ preventScroll: true });
              editor.setSelectionRange(pasteMark.offset, pasteMark.offset);
              editor.scrollTop = pasteMark.scroll;
              setPasteMark(null);
            }}
          >
            ↶ Back to before paste
          </button>
        )}

        {slash.isOpen && (
          <SlashCommandMenu
            floating={false}
            serverId={effectiveServerId}
            items={slash.filteredItems}
            activeIndex={slash.slashIndex}
            onHover={slash.setSlashIndex}
            onSelect={slash.applySelection}
          />
        )}

        {showDetails && (
          <ComposerTargetBar
            effectiveServerId={effectiveServerId}
            effectiveRepo={effectiveRepo}
            pickedModel={pickedModel}
            activeSrvObj={activeSrvObj}
            serverRepos={serverRepos}
            serverModels={serverModels}
            defaultModelObj={defaultModelObj}
            effectiveDefaultModel={effectiveDefaultModel}
            isAgentComposer={isAgentComposer}
            isSlashMenuOpen={slash.isOpen}
            onSelectHuman={() => {
              userTouchedTargetRef.current = true;
              setPickedServerId("none");
              setPickedRepo("");
            }}
            onSelectServer={(s, nextRepos) => {
              userTouchedTargetRef.current = true;
              setPickedServerId(s.id);
              if (pickedRepo && !nextRepos.some((r) => r.label === pickedRepo)) {
                const { favorites } = partitionReposByFavorite(
                  nextRepos,
                  oc.ocConfig.favoriteProjects ?? [],
                );
                setPickedRepo(favorites[0]?.label ?? nextRepos[0]?.label ?? "");
              }
            }}
            onSelectRepo={(repoVal) => {
              userTouchedTargetRef.current = true;
              if (repoVal && (pickedServerId === "none" || !pickedServerId)) {
                setPickedServerId(effectiveServerId || defaultServerId || ocServers[0]?.id || "local");
              }
              setPickedRepo(repoVal);
            }}
            onSelectModel={(val) => {
              userTouchedTargetRef.current = true;
              setPickedModel(val);
            }}
            onToggleSlash={slash.toggleButton}
          />
        )}

        {saveError && (
          <p role="alert" className="px-5 py-2 text-sm text-orange-300">
            Couldn’t save. Your draft is here.
          </p>
        )}

        <footer className="flex items-center justify-between gap-2 border-t border-zinc-800 px-4 py-3">
          <button
            type="button"
            aria-expanded={showDetails}
            aria-label="Agent settings"
            onClick={() => setShowDetails(!showDetails)}
            className="min-w-0 truncate rounded px-2 py-2 text-xs text-zinc-400 hover:bg-zinc-800"
          >
            {targetLabel} ▾
          </button>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled={!v.trim()}
              className="rounded px-4 py-2 text-sm hover:bg-zinc-800 disabled:opacity-40"
              onClick={() => void submit("save")}
            >
              Save
            </button>
            {effectiveServerId && (
              <button
                type="button"
                disabled={!v.trim()}
                title="Run (⌘/Ctrl+Enter)"
                className="rounded bg-orange-500 px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-orange-400 disabled:opacity-40"
                onClick={() => void submit("agent")}
              >
                {isTargetOnline ? "Run" : "Queue"}
              </button>
            )}
          </div>
        </footer>
      </fieldset>
    </dialog>
  );
}
