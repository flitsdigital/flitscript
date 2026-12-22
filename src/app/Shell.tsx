import { Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { ChevronsUpDown, Download, House, LogOut, Plus, Search, SlidersHorizontal, UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { supabase } from "../data/db";
import { useClients, useUsage } from "../data/queries";
import { useActiveExports } from "../export/queue";
import { hasJobs } from "../upload/jobs";
import { UploadProvider } from "../upload/UploadProvider";
import { cn } from "../ui/cn";
import { Avatar, Badge, Field, FormDialog, IconButton, Input, Kbd, Menu, Skeleton } from "../ui/kit";
import { toast } from "../ui/toast";
import { ClientDialog } from "./ClientDialog";
import { acceptInvite, createWorkspace, useInvites } from "./Onboarding";
import { useSearchDialog } from "./Search";
import { useSession } from "./session";

const ITEM = "press flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 font-medium text-dim hover:bg-raised hover:text-ink aria-[current=page]:bg-active aria-[current=page]:text-ink [&_svg]:size-4 [&_svg]:shrink-0";

export function Shell() {
  const { clientId } = useParams({ strict: false });
  return (
    <UploadProvider clientId={clientId}>
      <div className="flex h-full">
        <Sidebar />
        <main className="scroll my-2 mr-2 flex-1 rounded-[14px] border border-line bg-panel">
          <TrialNotice />
          <Outlet />
        </main>
      </div>
    </UploadProvider>
  );
}

function Sidebar() {
  const { user, name, workspace, workspaces, setWorkspace } = useSession();
  const clients = useClients(workspace.id);
  const exporting = useActiveExports();
  const invites = useInvites(user.email ?? "");
  const search = useSearchDialog();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [newWorkspace, setNewWorkspace] = useState<string | null>(null);

  const openWorkspace = (id: string) => {
    setWorkspace(id);
    void navigate({ to: "/" });
  };
  const signOut = () => {
    if ((hasJobs() || exporting > 0) && !confirm("Er loopt nog een upload of export. Die stopt als je uitlogt. Toch uitloggen?")) return;
    void supabase.auth.signOut();
  };

  return (
    <nav aria-label="Hoofdmenu" className="flex w-60 shrink-0 flex-col gap-4 px-2.5 py-3.5">
      <Menu
        align="start"
        className="w-[220px]"
        trigger={
          <button className="press flex h-10 items-center gap-2.5 rounded-[10px] px-2 text-left text-sm font-semibold hover:bg-raised data-[state=open]:bg-raised">
            <Badge name={workspace.name} color="#F4F4F5" size={26} />
            <span className="flex-1 truncate">{workspace.name}</span>
            <ChevronsUpDown className="size-3.5 text-muted" />
          </button>
        }
        items={[
          { heading: "Werkruimtes" },
          ...workspaces.map((w) => ({ label: w.name, checked: w.id === workspace.id, onSelect: () => openWorkspace(w.id) })),
          ...(invites.data?.map((i) => ({ label: `Meedoen met ${i.workspace_name}`, icon: <UserPlus />, onSelect: () => void acceptInvite(i.id).then(openWorkspace, toast.error) })) ?? []),
          "-",
          ...(workspace.role === "owner" ? [{ label: "Leden uitnodigen", icon: <UserPlus />, onSelect: () => void navigate({ to: "/instellingen", search: { tab: "leden" } }) }] : []),
          { label: "Nieuwe werkruimte", icon: <Plus />, onSelect: () => setNewWorkspace("") },
        ]}
      />
      <FormDialog
        open={newWorkspace !== null}
        onClose={() => setNewWorkspace(null)}
        title="Nieuwe werkruimte"
        description="Met eigen klanten, leden en een eigen abonnement."
        submit="Werkruimte maken"
        disabled={!newWorkspace?.trim()}
        onSubmit={async () => openWorkspace(await createWorkspace(newWorkspace ?? ""))}
      >
        <Field label="Naam">
          <Input autoFocus required maxLength={80} value={newWorkspace ?? ""} onChange={(e) => setNewWorkspace(e.target.value)} />
        </Field>
      </FormDialog>

      <button onClick={search.open} className="press flex h-9 items-center gap-2.5 rounded-[10px] border border-active bg-surface px-2.5 text-left text-muted hover:border-line2 hover:text-dim">
        <Search className="size-[15px]" />
        <span className="flex-1">Zoeken</span>
        <Kbd>⌘K</Kbd>
      </button>

      <div className="flex flex-col gap-0.5">
        <Link to="/" activeOptions={{ exact: true }} className={ITEM}>
          <House /> Overzicht
        </Link>
        <Link to="/exports" className={ITEM}>
          <Download />
          <span className="flex-1">Exports</span>
          {exporting > 0 && (
            <span className="flex items-center gap-1.5 text-[11.5px] text-accent-ink">
              <span className="size-1.5 animate-shimmer rounded-full bg-accent" />
              {exporting} bezig
            </span>
          )}
        </Link>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-0.5">
        <div className="flex h-6 items-center justify-between pr-1 pb-1 pl-2.5">
          <span className="text-xs font-medium text-faint">Klanten</span>
          <IconButton label="Klant toevoegen" className="size-[22px] rounded-md" onClick={() => setAdding(true)}>
            <Plus />
          </IconButton>
        </div>
        <div className="scroll -mr-1.5 flex min-h-0 flex-col gap-0.5 pr-1.5">
          {clients.isPending && [0, 1, 2].map((i) => <Skeleton key={i} className="mx-2.5 my-[7px] h-5 shrink-0" />)}
          {clients.data?.map((c) => (
            <Link key={c.id} to="/klant/$clientId" params={{ clientId: c.id }} search={{ tab: "videos" }} activeOptions={{ includeSearch: false }} className={cn(ITEM, "shrink-0")}>
              <Badge name={c.name} color={c.color} />
              <span className="flex-1 truncate">{c.name}</span>
              <span className="text-xs font-normal text-faint">{c.count}</span>
            </Link>
          ))}
          {clients.data?.length === 0 && (
            <button onClick={() => setAdding(true)} className="press mx-0.5 rounded-lg border border-dashed border-line2 px-2.5 py-3 text-left text-[13px] text-muted hover:text-ink">
              Voeg je eerste klant toe
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-0.5">
        <Link to="/instellingen" search={{ tab: "werkruimte" }} activeOptions={{ includeSearch: false }} className={ITEM}>
          <SlidersHorizontal /> Instellingen
        </Link>
        <Menu
          side="top"
          align="start"
          className="w-[220px]"
          trigger={
            <button className="press mt-1.5 flex h-[46px] items-center gap-2.5 rounded-[10px] border border-line bg-surface px-2 text-left hover:border-line2">
              <Avatar name={name} />
              <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
                <span className="truncate text-[13px] font-semibold">{name}</span>
                <span className="text-[11.5px] text-muted">{workspace.role === "owner" ? "Eigenaar" : "Editor"}</span>
              </span>
            </button>
          }
          items={[
            { heading: user.email ?? "" },
            { label: "Profiel", icon: <SlidersHorizontal />, onSelect: () => void navigate({ to: "/instellingen", search: { tab: "profiel" } }) },
            { label: "Uitloggen", icon: <LogOut />, onSelect: signOut },
          ]}
        />
      </div>
      <ClientDialog open={adding} onClose={() => setAdding(false)} onCreated={(clientId) => void navigate({ to: "/klant/$clientId", params: { clientId }, search: { tab: "videos" } })} />
    </nav>
  );
}

/** Only when there is something to do: the last days of a trial, or a plan that stopped. */
function TrialNotice() {
  const { workspace } = useSession();
  const { data: usage } = useUsage(workspace.id);
  if (!usage) return null;
  const days = Math.ceil((Date.parse(usage.trialEndsAt) - Date.now()) / 86_400_000);
  let text: ReactNode = null;
  if (usage.plan === "trial") {
    if (!usage.active) text = "Je proefperiode is afgelopen. Je video's blijven staan; uploaden kan weer met een abonnement.";
    else if (days <= 5) text = `Je proefperiode loopt nog ${days === 1 ? "1 dag" : `${days} dagen`}.`;
  } else if (!usage.active) text = "Je abonnement is niet actief.";
  else if (usage.status === "past_due") text = "De laatste betaling is mislukt. Controleer je betaalgegevens.";
  if (!text) return null;
  return (
    <div className="sticky top-0 z-10 flex items-center justify-center gap-3 border-b border-accent-line bg-accent-bg px-6 py-2.5 text-[13px] text-accent-ink">
      {text}
      <Link to="/instellingen" search={{ tab: "abonnement" }} className="font-semibold text-ink underline-offset-4 hover:underline">
        {usage.active && usage.status === "past_due" ? "Betaling bijwerken" : "Bekijk abonnementen"}
      </Link>
    </div>
  );
}

export const Page = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn("enter mx-auto flex w-full flex-col gap-6 px-11 py-9", className)}>{children}</div>;
