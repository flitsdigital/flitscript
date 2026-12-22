import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { must, queryClient, supabase } from "../data/db";
import { Button, Field, Input } from "../ui/kit";
import { toast } from "../ui/toast";
import { DeleteAccount } from "./DeleteAccount";
import { Card, Logo } from "./Login";
import { signOut } from "./sign-out";

export const useInvites = (email: string) => useQuery({ queryKey: ["invites", email], queryFn: () => must(supabase.rpc("my_invites")) });

export async function acceptInvite(id: string): Promise<string> {
  const ws = await must(supabase.rpc("accept_invite", { invite: id }));
  await Promise.all([queryClient.invalidateQueries({ queryKey: ["workspaces"] }), queryClient.invalidateQueries({ queryKey: ["invites"] })]);
  return ws;
}
export async function createWorkspace(name: string): Promise<string> {
  const ws = await must(supabase.rpc("create_workspace", { workspace_name: name }));
  await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
  return ws;
}

/** First visit: join the workspace you were invited to, or start your own. */
export function Onboarding({ email, onDone }: { email: string; onDone: (workspace: string) => void }) {
  const invites = useInvites(email);
  const trial = useQuery({ queryKey: ["trial", email], queryFn: () => must(supabase.rpc("trial_available")) });
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function run(id: string, action: () => Promise<string>) {
    setBusy(id);
    try {
      onDone(await action());
    } catch (error) {
      toast.error(error);
      setBusy(null);
    }
  }

  return (
    <Card>
      <div className="flex flex-col gap-5">
        <Logo />
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">Welkom bij Flitscript</h1>
          <p className="text-sm text-muted">In een werkruimte staan je klanten, video's en stijlen. Je kunt er later collega's bij uitnodigen.</p>
        </div>
      </div>

      {invites.data?.map((i) => (
        <div key={i.id} className="flex items-center gap-3 rounded-xl border border-accent-line bg-accent-bg p-4">
          <p className="flex-1">
            {i.invited_by ? `${i.invited_by} nodigt je uit` : "Je bent uitgenodigd"} voor <strong className="font-semibold">{i.workspace_name}</strong>
          </p>
          <Button variant="primary" size="sm" loading={busy === i.id} onClick={() => void run(i.id, () => acceptInvite(i.id))}>
            Meedoen
          </Button>
        </div>
      ))}

      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run("new", () => createWorkspace(name));
        }}
      >
        <Field label={invites.data?.length ? "Of begin een eigen werkruimte" : "Naam van je werkruimte"}>
          <Input autoFocus required maxLength={80} className="h-11 text-[15px]" placeholder="Bijvoorbeeld de naam van je bureau" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" size="lg" className="h-11" disabled={!name.trim()} loading={busy === "new"}>
          Werkruimte maken
        </Button>
        <p className="text-center text-[13px] text-muted">{trial.data === false ? "Je proefperiode is al gebruikt. Kies hierna een abonnement." : trial.data ? "14 dagen gratis, zonder betaalgegevens." : "\u00a0"}</p>
      </form>
      <div className="flex flex-col items-center gap-2 text-[13px] text-muted">
        <span>{email}</span>
        <div className="flex gap-4">
          <button className="hover:text-ink" onClick={() => void signOut()}>
            Uitloggen
          </button>
          <button className="hover:text-bad" onClick={() => setDeleting(true)}>
            Account verwijderen
          </button>
        </div>
      </div>
      <DeleteAccount open={deleting} onClose={() => setDeleting(false)} email={email} />
    </Card>
  );
}
