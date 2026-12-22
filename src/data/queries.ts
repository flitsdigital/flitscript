import { useQuery } from "@tanstack/react-query";
import { captionStyleSchema, type CaptionStyle, type Format } from "../engine/types";
import { DEFAULT_STYLE } from "../engine/presets";
import type { Usage } from "../../server/http";
import { api, must, queryClient, supabase, type Client, type ExportRow, type StyleRow, type Video } from "./db";
import type { Json, TablesInsert } from "./schema";

export type { Usage };

/** Every key starts with its table, so a change invalidates the lists it shows up in. */
export const invalidate = (...tables: string[]) => Promise.all(tables.map((t) => queryClient.invalidateQueries({ queryKey: [t] })));

/* ---------------------------------------------------------------- workspaces */

export type Workspace = { id: string; name: string; plan_id: string; role: "owner" | "editor" };
export const loadWorkspaces = async (userId: string): Promise<Workspace[]> =>
  (await must(supabase.from("members").select("role, workspaces!inner(id, name, plan_id)").eq("user_id", userId).order("created_at"))).map((m) => ({
    ...m.workspaces,
    role: m.role as Workspace["role"],
  }));

export const useUsage = (ws: string) =>
  useQuery({ queryKey: ["usage", ws], queryFn: async () => (await must(supabase.rpc("workspace_usage", { ws }))) as unknown as Usage });

/* ---------------------------------------------------------------- clients */

export type ClientWithCount = Client & { count: number };
export const useClients = (ws: string) =>
  useQuery({
    queryKey: ["clients", ws],
    queryFn: async (): Promise<ClientWithCount[]> =>
      (await must(supabase.from("clients").select("*, videos(count)").eq("workspace_id", ws).order("name"))).map(({ videos, ...c }) => ({ ...c, count: videos[0]?.count ?? 0 })),
  });

export const CLIENT_COLORS = ["#FF8A5B", "#7DDB9A", "#7FB2FF", "#C9A7FF", "#F4F4F5", "#FFD166", "#FF7FA8", "#5FD6D0"];

/** A new client starts with a caption style of its own, so the first video looks like something. */
export async function createClient(ws: string, name: string, color: string): Promise<string> {
  const { id } = await must(supabase.from("clients").insert({ workspace_id: ws, name: name.trim(), color }).select("id").single());
  await createStyle({ workspace_id: ws, id }, `${name.trim()} bold`, DEFAULT_STYLE, true);
  await invalidate("clients", "styles");
  return id;
}
export async function updateClient(id: string, patch: { name?: string; color?: string; default_style_id?: string | null }) {
  await must(supabase.from("clients").update(patch).eq("id", id));
  await invalidate("clients", "videos");
}

/** Rows and files go together, so deleting runs on the server. */
export async function remove(ws: string, what: "video" | "client" | "media" | "export", id: string) {
  await api("storage", { workspaceId: ws, action: "delete", what, id });
  await invalidate("clients", "videos", "versions", "media", "exports", "usage", "styles");
}

export const useGlossary = (clientId: string) =>
  useQuery({ queryKey: ["glossary", clientId], queryFn: () => must(supabase.from("glossary_terms").select("id, term").eq("client_id", clientId).order("term")) });
export const loadGlossary = async (clientId: string) => (await must(supabase.from("glossary_terms").select("term").eq("client_id", clientId))).map((t) => t.term);

/** Adds terms, one per entry; ones that are already there are skipped. */
export async function addTerms(client: Pick<Client, "id" | "workspace_id">, terms: readonly string[]) {
  const known = new Map((await loadGlossary(client.id)).map((t) => [t.toLowerCase(), t]));
  const wanted = new Map<string, string>();
  for (const t of terms.map((t) => t.trim().slice(0, 49).trim())) if (t && !wanted.has(t.toLowerCase())) wanted.set(t.toLowerCase(), t);
  const fresh = [...wanted].filter(([key]) => !known.has(key)).map(([, term]) => term);
  // The list is there for the spelling, so "AdBlue" replaces "adblue".
  const respelled = [...wanted].filter(([key, term]) => known.has(key) && known.get(key) !== term);
  if (fresh.length) await must(supabase.from("glossary_terms").insert(fresh.map((term) => ({ workspace_id: client.workspace_id, client_id: client.id, term }))));
  for (const [key, term] of respelled) await must(supabase.from("glossary_terms").update({ term }).eq("client_id", client.id).eq("term", known.get(key)!));
  await invalidate("glossary");
  return fresh.length + respelled.length;
}

/* ---------------------------------------------------------------- caption styles */

export type Style = Omit<StyleRow, "config"> & { config: CaptionStyle };
export const parseStyle = (config: Json): CaptionStyle => captionStyleSchema.safeParse(config).data ?? DEFAULT_STYLE;
const toStyle = (row: StyleRow): Style => ({ ...row, config: parseStyle(row.config) });

export const loadStyles = async (clientId: string) => (await must(supabase.from("caption_styles").select("*").eq("client_id", clientId).order("created_at"))).map(toStyle);
export const useStyles = (clientId: string | undefined) => useQuery({ queryKey: ["styles", clientId], queryFn: () => loadStyles(clientId!), enabled: !!clientId });

export async function createStyle(client: Pick<Client, "id" | "workspace_id">, name: string, config: CaptionStyle, makeDefault = false): Promise<Style> {
  const row = await must(supabase.from("caption_styles").insert({ workspace_id: client.workspace_id, client_id: client.id, name, config }).select().single());
  if (makeDefault) await updateClient(client.id, { default_style_id: row.id });
  await invalidate("styles");
  return toStyle(row);
}
export async function updateStyle(id: string, patch: { name?: string; config?: CaptionStyle }) {
  await must(supabase.from("caption_styles").update(patch).eq("id", id));
  await invalidate("styles");
}
export async function deleteStyle(id: string) {
  await must(supabase.from("caption_styles").delete().eq("id", id));
  await invalidate("styles", "clients");
}

/* ---------------------------------------------------------------- videos and versions */

export type VersionInfo = { id: string; name: string; format: Format; position: number; duration: number; updated_at: string };
export type VideoWithVersions = Video & { versions: VersionInfo[] };
const VERSION_INFO = "id, name, format, position, duration, updated_at";
const lastUsed = (versions: VersionInfo[]) => [...versions].sort((a, b) => b.updated_at.localeCompare(a.updated_at));

export const useVideos = (clientId: string) =>
  useQuery({
    queryKey: ["videos", clientId],
    queryFn: async () => {
      const rows = await must(supabase.from("videos").select(`*, versions(${VERSION_INFO})`).eq("client_id", clientId).order("created_at", { ascending: false }));
      return rows.map((v) => ({ ...v, versions: lastUsed(v.versions as VersionInfo[]) })) as VideoWithVersions[];
    },
    // Something a colleague uploads moves on without this browser knowing.
    refetchInterval: (query) => (query.state.data?.some((v) => v.status !== "ready" && v.status !== "error") ? 4000 : false),
  });

export type Recent = VersionInfo & { video: Pick<Video, "id" | "title" | "thumb_key" | "duration" | "status">; client: Pick<Client, "id" | "name" | "color"> };
/** The versions last worked on, one per video. */
export const useRecent = (ws: string) =>
  useQuery({
    queryKey: ["videos", "recent", ws],
    queryFn: async () => {
      const rows = await must(
        supabase
          .from("versions")
          .select(`${VERSION_INFO}, video:videos!inner(id, title, thumb_key, duration, status, client:clients!inner(id, name, color))`)
          .eq("workspace_id", ws)
          .eq("video.status", "ready")
          .order("updated_at", { ascending: false })
          .limit(40),
      );
      const seen = new Set<string>();
      return rows.flatMap(({ video: { client, ...video }, ...version }): Recent[] => (seen.has(video.id) ? [] : (seen.add(video.id), [{ ...(version as VersionInfo), video, client }]))).slice(0, 10);
    },
  });

export const useUnfinished = (ws: string) =>
  useQuery({
    queryKey: ["videos", "unfinished", ws],
    queryFn: () => must(supabase.from("videos").select("*, client:clients!inner(name)").eq("workspace_id", ws).neq("status", "ready").order("created_at", { ascending: false }).limit(20)),
    refetchInterval: (query) => (query.state.data?.length ? 4000 : false),
  });

export async function renameVideo(id: string, title: string) {
  await must(supabase.from("videos").update({ title: title.trim() }).eq("id", id));
  await invalidate("videos");
}

export async function createVersion(row: TablesInsert<"versions">): Promise<string> {
  const { id } = await must(supabase.from("versions").insert(row).select("id").single());
  await invalidate("videos", "versions");
  return id;
}

/* ---------------------------------------------------------------- media, exports, search */

export const useMedia = (clientId: string) =>
  useQuery({ queryKey: ["media", clientId], queryFn: () => must(supabase.from("media_items").select("*").eq("client_id", clientId).order("created_at", { ascending: false })) });

export type ExportInfo = ExportRow & { by: { name: string } | null; version: { video_id: string; video: { thumb_key: string | null; client: { name: string } } } };
export const useExports = (ws: string) =>
  useQuery({
    queryKey: ["exports", ws],
    queryFn: async () =>
      (await must(
        supabase
          .from("exports")
          .select("*, by:profiles(name), version:versions!inner(video_id, video:videos!inner(thumb_key, client:clients!inner(name)))")
          .eq("workspace_id", ws)
          .order("created_at", { ascending: false })
          .limit(100),
      )) as ExportInfo[],
  });

export type SearchHit = { kind: "client" | "video" | "spoken"; id: string; title: string; subtitle: string | null; snippet: string | null; version_id: string | null; color: string; thumb_key: string | null };
export const useSearch = (ws: string, query: string) =>
  useQuery({
    queryKey: ["search", ws, query],
    queryFn: async () => (await must(supabase.rpc("search_workspace", { ws, query }))) as SearchHit[],
    enabled: query.trim().length > 0,
    placeholderData: (previous) => previous,
  });

/* ---------------------------------------------------------------- people and plan */

export const useMembers = (ws: string) =>
  useQuery({
    queryKey: ["members", ws],
    queryFn: async () => {
      const [members, invites] = await Promise.all([
        must(supabase.from("members").select("user_id, role, created_at, profile:profiles!inner(name, email)").eq("workspace_id", ws).order("created_at")),
        must(supabase.from("invites").select("id, email, role, expires_at").eq("workspace_id", ws).order("created_at")),
      ]);
      return { members, invites };
    },
  });
export const usePlans = () => useQuery({ queryKey: ["plans"], queryFn: () => must(supabase.from("plans").select("*").order("position")), staleTime: Infinity });
