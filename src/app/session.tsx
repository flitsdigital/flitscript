import type { User } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { queryClient, supabase } from "../data/db";
import { loadWorkspaces, type Workspace } from "../data/queries";
import { Spinner } from "../ui/kit";
import { ErrorScreen } from "./ErrorScreen";
import { Login } from "./Login";
import { Onboarding } from "./Onboarding";

type Session = { user: User; name: string; workspace: Workspace; workspaces: Workspace[]; setWorkspace: (id: string) => void };
const SessionContext = createContext<Session | null>(null);

/** Who is signed in and which workspace is open. Everything below the shell can count on both. */
export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error("useSession buiten SessionGate");
  return session;
}

/** Follows a shared link to another workspace of yours. Only once per link, so choosing a workspace by hand always wins. */
export function useWorkspaceOf(id: string | undefined) {
  const { workspace, workspaces, setWorkspace } = useSession();
  useEffect(() => {
    if (id && id !== workspace.id && workspaces.some((w) => w.id === id)) setWorkspace(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
}

const LAST = "flitscript.workspace";
export const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner className="size-5" />
  </div>
);

/** Shows login, then onboarding, then the app. */
export function SessionGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      // A refreshed token gives a new object for the same person; keep the old one so nothing re-renders.
      const next = session?.user ?? null;
      setUser((old) => (old && next && old.id === next.id && old.email === next.email ? old : next));
      if (!session) queryClient.clear();
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (user === undefined) return <Loading />;
  if (!user) return <Login />;
  return (
    <SignedIn key={user.id} user={user}>
      {children}
    </SignedIn>
  );
}

function SignedIn({ user, children }: { user: User; children: ReactNode }) {
  const [chosen, setChosen] = useState(() => localStorage.getItem(LAST));
  // Without a workspace: look again on focus, it may have been made in another tab.
  const workspaces = useQuery({ queryKey: ["workspaces", user.id], queryFn: () => loadWorkspaces(user.id), staleTime: (q) => (q.state.data?.length ? 60_000 : 0) });
  const profile = useQuery({
    queryKey: ["profile", user.id],
    queryFn: async () => (await supabase.from("profiles").select("name").eq("id", user.id).maybeSingle()).data?.name ?? "",
    staleTime: Infinity,
  });
  if (workspaces.error) return <ErrorScreen error={workspaces.error} retry={() => void workspaces.refetch()} />;
  if (!workspaces.data || profile.isPending) return <Loading />;

  const setWorkspace = (id: string) => {
    localStorage.setItem(LAST, id);
    setChosen(id);
  };
  const workspace = workspaces.data.find((w) => w.id === chosen) ?? workspaces.data[0];
  if (!workspace) return <Onboarding email={user.email ?? ""} onDone={setWorkspace} />;
  const name = profile.data || (user.email ?? "").split("@")[0]!;
  return <SessionContext value={{ user, name, workspace, workspaces: workspaces.data, setWorkspace }}>{children}</SessionContext>;
}
