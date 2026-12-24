import { useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from "react";
import type { OpenCodeFileAttachment } from "../lib/opencode";

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

const EXT_MIME: Record<string, string> = {
  md: "text/markdown",
  txt: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  json: "application/json",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  ts: "text/plain",
  tsx: "text/plain",
  js: "text/plain",
  jsx: "text/plain",
  py: "text/plain",
  yaml: "text/plain",
  yml: "text/plain",
};

function readFileAsAttachment(file: File): Promise<OpenCodeFileAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === "string" ? reader.result : "";
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      const mime = file.type || EXT_MIME[ext] || "application/octet-stream";
      const commaIdx = raw.indexOf(",");
      resolve({
        uri: commaIdx >= 0 ? `data:${mime};base64,${raw.slice(commaIdx + 1)}` : raw,
        name: file.name || "attachment",
        mime,
        size: file.size,
        source: { type: "inline" },
      });
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function formatBytes(bytes?: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function useFileAttachments(
  enabled: boolean,
  focusTargetRef: RefObject<HTMLTextAreaElement | null>,
) {
  const [attachedFiles, setAttachedFiles] = useState<OpenCodeFileAttachment[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const addFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    const oversized = incoming.filter((f) => f.size > MAX_ATTACHMENT_BYTES);
    const valid = incoming.filter((f) => f.size <= MAX_ATTACHMENT_BYTES);
    setAttachError(
      oversized.length > 0
        ? `Skipped ${oversized.map((f) => f.name).join(", ")} (exceeds 20 MB limit).`
        : null,
    );
    if (valid.length === 0) return;
    try {
      const read = await Promise.all(valid.map(readFileAsAttachment));
      setAttachedFiles((prev) => [...prev, ...read]);
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : "Failed to read file");
    }
  };

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

  const dragHandlers = {
    onDragEnter: (e: DragEvent) => {
      if (!enabled || !hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current += 1;
      setIsDraggingFiles(true);
    },
    onDragOver: (e: DragEvent) => {
      if (!enabled || !hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      if (!isDraggingFiles) setIsDraggingFiles(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!enabled || !hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDraggingFiles(false);
    },
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = 0;
      setIsDraggingFiles(false);
      if (!enabled) return;
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) {
        void addFiles(files);
        focusTargetRef.current?.focus();
      }
    },
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!enabled) return;
    const files = e.clipboardData?.files;
    if (files && files.length > 0) {
      e.preventDefault();
      void addFiles(files);
    }
  };

  const removeAt = (idx: number) => setAttachedFiles((prev) => prev.filter((_, i) => i !== idx));
  const clearAll = () => {
    setAttachedFiles([]);
    setAttachError(null);
  };

  return {
    attachedFiles,
    isDraggingFiles,
    attachError,
    setAttachError,
    fileInputRef,
    addFiles,
    dragHandlers,
    onPaste,
    removeAt,
    clearAll,
  };
}
