import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import type { Mission } from "@missionforge/mission-format";

// Mirrors apps/desktop/src-tauri/src/project.rs (ARCHITECTURE.md "Desktop IPC").
export interface Project { formatVersion: string; name: string; missions: Mission[] }
export interface RecentProject { path: string; name: string }

export const api = {
  createProject: (path: string, name: string) => invoke<Project>("create_project", { path, name }),
  openProject: (path: string) => invoke<Project>("open_project", { path }),
  saveProject: (path: string, project: Project) => invoke<void>("save_project", { path, project }),
  recentProjects: () => invoke<RecentProject[]>("recent_projects"),
  /** Schema errors for one mission; empty = valid. */
  validateMission: (mission: Mission) => invoke<string[]>("validate_mission", { mission }),
  /** Extracted AC Identity worlds available on this machine (tools/ac-world, ADR-009). */
  worldScenes: () => invoke<string[]>("world_scenes"),
  /** Raw .glb bytes of one extracted world. */
  worldFile: async (scene: string) => toArrayBuffer(await invoke<unknown>("world_file", { scene })),
  /** Writes an exported mission; the backend accepts .json paths only. */
  exportFile: (path: string, contents: string) => invoke<void>("export_file", { path, contents }),
};

/** Tauri hands raw bytes over as an ArrayBuffer on the fast IPC path but as a number[] when it falls back
 * to postMessage (seen in the macOS app); the GLTF loader needs an ArrayBuffer. */
export function toArrayBuffer(data: unknown): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice().buffer;
  if (Array.isArray(data)) return Uint8Array.from(data as number[]).buffer;
  throw new Error(`World file came back as ${typeof data}, expected bytes`);
}

export async function pickFolder(title: string): Promise<string | null> {
  const r = await open({ directory: true, title });
  return typeof r === "string" ? r : null;
}

export const confirmDiscard = () =>
  ask("You have unsaved changes. Discard them?", { title: "Unsaved changes", kind: "warning" });

export async function pickSavePath(defaultPath: string): Promise<string | null> {
  return save({ defaultPath, filters: [{ name: "Mission JSON", extensions: ["json"] }] });
}
