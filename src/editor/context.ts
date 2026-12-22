import { createContext, use, useSyncExternalStore } from "react";
import type { Style } from "../data/queries";
import type { Scene } from "../engine/scene";
import type { EditorDoc } from "../engine/types";
import type { Player } from "./player";
import type { Project, ProjectState, Version } from "./project";

/** Selected words by their place in the scene (`from`..`to`), or one piece of video. */
export type Selection = { kind: "words"; from: number; to: number } | { kind: "segment"; id: string } | null;

export type Editor = {
  project: Project;
  state: ProjectState;
  version: Version;
  doc: EditorDoc;
  scene: Scene;
  styles: Style[];
  fontReady: boolean;
  player: Player;
  /** Changes with the same `gesture` (one drag) are one step to undo. `seek` moves the playhead once the change is in. */
  change: (next: (doc: EditorDoc) => EditorDoc, options?: { gesture?: string; seek?: number }) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  selection: Selection;
  select: (selection: Selection) => void;
  /** Hides or cuts the selection, depending on "Video meeknippen". */
  removeSelection: () => void;
  split: () => void;
  copy: () => void;
  cut: () => void;
  paste: () => void;
  canPaste: boolean;
};

export const EditorContext = createContext<Editor | null>(null);
export const useEditor = () => use(EditorContext)!;

/** Something derived from the playhead; the component only renders when the result changes. */
export const usePlayer = <T extends string | number | boolean>(player: Player, select: (player: Player) => T): T => useSyncExternalStore(player.subscribe, () => select(player));

export const selectedIds = (scene: Scene, selection: Selection): string[] =>
  selection?.kind === "words" ? [...new Set(scene.words.slice(selection.from, selection.to + 1).map((w) => w.id))] : [];
