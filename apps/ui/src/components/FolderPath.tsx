import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { inTauriShell } from "../shell/hotkey.ts";
import { Button } from "./ui.tsx";

/** What Open folder does, said with the button (design §3.4). */
export const OPEN_FOLDER_EXPLAIN = "Opens the project's folder.";

/**
 * Open the folder in the system's file manager: the desktop shell's `open_folder` command
 * (apps/desktop/src-tauri/src/folder.rs), which opens only an existing folder. Null when this
 * page is not in the desktop shell (a browser shows the path to copy instead).
 */
export function folderOpener(): ((path: string) => Promise<void>) | null {
  if (!inTauriShell()) return null;
  return async (path) => {
    await invoke("open_folder", { path });
  };
}

/**
 * ADR 0132: the system's folder window (the desktop shell's `choose_folder` command): the full
 * path the person picked, or null when they closed it. Null when this page is not in the desktop
 * shell: a browser never tells a page a folder's path.
 */
export function folderChooser(): (() => Promise<string | null>) | null {
  if (!inTauriShell()) return null;
  return async () => (await invoke<string | null>("choose_folder")) ?? null;
}

/** Without trailing separators, for comparing two spellings of one folder. */
function trimmed(path: string): string {
  return path.trim().replace(/[\\/]+$/, "");
}

/**
 * U-111 (W8j-lce-folder-id): the name the Overview and Files show for a project's folder: the
 * folder's own name for a folder the person linked (`repos[0]`), else the project's name
 * ("Atlas's folder") for Forerunner's own folder, whose path ends in the project's id. The full
 * path stays on hover, in Copy path and in Open folder.
 */
export function folderNameOf(
  project: { name: string; repos?: readonly string[] | undefined },
  path: string,
): string {
  const linked = project.repos?.[0];
  if (linked && trimmed(linked) === trimmed(path)) {
    const last = trimmed(path).split(/[\\/]/).pop();
    if (last) return last;
  }
  return `${project.name}'s folder`;
}

/**
 * The project's folder (design §3.4 "Your files", §3.10): the path, **Open folder** in the
 * desktop app, and **Copy path** everywhere (a browser cannot open a folder). With `name`
 * (U-111), the name is shown and the path is on hover, in Copy path and in Open folder.
 */
export function FolderPath({
  path,
  name,
  open = folderOpener(),
  testId = "folder",
  explain = OPEN_FOLDER_EXPLAIN,
}: {
  path: string;
  /** The folder's name a person knows (`folderNameOf`), shown instead of the path. */
  name?: string;
  open?: ((path: string) => Promise<void>) | null;
  testId?: string;
  /** Open folder's one line (the Local only row opens that folder, not the project's). */
  explain?: string;
}) {
  const [note, setNote] = useState<string | null>(null);
  // U-111: where the clipboard refuses, the path is shown in place of the name to select.
  const [pathShown, setPathShown] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(path);
      setNote("Copied.");
    } catch {
      setPathShown(true);
      setNote("Select the path and copy it.");
    }
  };
  return (
    <span className="flex flex-wrap items-center gap-2" data-testid={testId}>
      {name && !pathShown ? (
        <span className="break-all font-medium" title={path} data-testid={`${testId}-path`}>
          {name}
        </span>
      ) : (
        <code
          className="select-all break-all rounded bg-neutral-100 px-1.5 py-0.5 text-xs dark:bg-neutral-800"
          data-testid={`${testId}-path`}
        >
          {path}
        </code>
      )}
      {open ? (
        <Button
          onClick={() =>
            void open(path).catch((e: unknown) =>
              setNote(`The folder did not open: ${e instanceof Error ? e.message : String(e)}`),
            )
          }
          title={explain}
          data-testid={`${testId}-open`}
        >
          Open folder
        </Button>
      ) : null}
      <Button variant="ghost" onClick={() => void copy()} data-testid={`${testId}-copy`}>
        Copy path
      </Button>
      {note ? (
        <output className="text-xs text-neutral-500" data-testid={`${testId}-note`}>
          {note}
        </output>
      ) : null}
    </span>
  );
}
