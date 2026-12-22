import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Mail, MoreHorizontal, UserPlus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { bytes, plural } from "../app/format";
import { useSession } from "../app/session";
import { useTitle } from "../app/title";
import { Page } from "../app/Shell";
import { api, must, queryClient, supabase } from "../data/db";
import { invalidate, useMembers, usePlans, useUsage } from "../data/queries";
import { Avatar, Button, Field, FormDialog, IconButton, Input, Menu, Progress, Skeleton } from "../ui/kit";
import { cn } from "../ui/cn";
import { toast } from "../ui/toast";
import { signOut } from "../app/sign-out";

export const SETTINGS_TABS = ["werkruimte", "leden", "abonnement", "profiel"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];
const LABEL: Record<SettingsTab, string> = { werkruimte: "Werkruimte", leden: "Leden", abonnement: "Abonnement", profiel: "Profiel" };

export function Settings() {
  useTitle("Instellingen");
  const { tab } = useSearch({ from: "/shell/instellingen" });
  return (
    <Page className="max-w-[920px] gap-7">
      <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">Instellingen</h1>
      <nav aria-label="Instellingen" className="flex gap-1 self-start rounded-xl border border-line bg-ground p-1 font-medium">
        {SETTINGS_TABS.map((t) => (
          <Link key={t} to="/instellingen" search={{ tab: t }} replace aria-current={t === tab ? "page" : undefined} className="press flex h-8 items-center rounded-lg px-3.5 text-muted hover:text-ink aria-[current=page]:bg-active aria-[current=page]:text-ink">
            {LABEL[t]}
          </Link>
        ))}
      </nav>
      {tab === "werkruimte" && <WorkspaceTab />}
      {tab === "leden" && <Members />}
      {tab === "abonnement" && <Billing />}
      {tab === "profiel" && <Profile />}
    </Page>
  );
}

const Panel = ({ title, description, children, action }: { title: string; description?: string; children?: ReactNode; action?: ReactNode }) => (
  <section className="flex flex-col gap-5 rounded-xl border border-line bg-well p-6">
    <div className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {description && <p className="text-[13px] text-muted">{description}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

function NameForm({ label, initial, save, disabled }: { label: string; initial: string; save: (name: string) => Promise<unknown>; disabled?: boolean }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex max-w-md items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        save(name.trim())
          .then(() => toast.success("Opgeslagen"), toast.error)
          .finally(() => setBusy(false));
      }}
    >
      <Field label={label} className="flex-1">
        <Input maxLength={80} value={name} disabled={disabled} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Button type="submit" loading={busy} disabled={disabled || !name.trim() || name.trim() === initial}>
        Opslaan
      </Button>
    </form>
  );
}

function WorkspaceTab() {
  const { workspace, user, workspaces, setWorkspace } = useSession();
  const owner = workspace.role === "owner";
  const [dialog, setDialog] = useState<"leave" | "delete" | null>(null);
  async function gone() {
    const next = workspaces.find((w) => w.id !== workspace.id);
    if (next) setWorkspace(next.id);
    await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
  }
  return (
    <>
      <Panel title="Naam" description={owner ? undefined : "Alleen een eigenaar kan de naam wijzigen."}>
        <NameForm
          key={workspace.id}
          label="Naam van de werkruimte"
          initial={workspace.name}
          disabled={!owner}
          save={async (name) => {
            await must(supabase.from("workspaces").update({ name }).eq("id", workspace.id));
            await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
          }}
        />
      </Panel>
      <UsagePanel />
      <Panel
        title="Werkruimte verlaten"
        description="Je kunt dan niet meer bij de klanten en video's. Een eigenaar kan je opnieuw uitnodigen."
        action={
          <Button variant="danger" onClick={() => setDialog("leave")}>
            Verlaten
          </Button>
        }
      />
      {owner && (
        <Panel
          title="Werkruimte verwijderen"
          description="Verwijdert alle klanten, video's, stijlen en exports voor iedereen, en stopt het abonnement."
          action={
            <Button variant="danger" onClick={() => setDialog("delete")}>
              Verwijderen
            </Button>
          }
        />
      )}
      <FormDialog
        open={dialog === "leave"}
        onClose={() => setDialog(null)}
        title={`${workspace.name} verlaten?`}
        submit="Verlaten"
        danger
        onSubmit={async () => {
          await must(supabase.from("members").delete().eq("workspace_id", workspace.id).eq("user_id", user.id));
          await gone();
        }}
      />
      <ConfirmByName
        open={dialog === "delete"}
        onClose={() => setDialog(null)}
        name={workspace.name}
        title="Werkruimte verwijderen?"
        description="Alles in deze werkruimte wordt meteen gewist en het abonnement stopt direct. Een nieuwe werkruimte krijgt geen nieuwe proefperiode. Dit kun je niet terugdraaien."
        onConfirm={async () => {
          await api("remove", { what: "workspace", workspaceId: workspace.id });
          toast.success(`${workspace.name} is verwijderd`);
          await gone();
        }}
      />
    </>
  );
}

/** For what cannot be undone and takes a lot with it: the button works only after typing the name. */
function ConfirmByName({ name, onConfirm, ...dialog }: { open: boolean; onClose: () => void; name: string; title: string; description: string; onConfirm: () => Promise<unknown> }) {
  const [typed, setTyped] = useState("");
  useEffect(() => setTyped(""), [dialog.open]);
  return (
    <FormDialog {...dialog} submit="Definitief verwijderen" danger disabled={typed.trim() !== name} onSubmit={onConfirm}>
      <Field label={`Typ “${name}” om te bevestigen`}>
        <Input autoFocus autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function UsagePanel() {
  const { workspace } = useSession();
  const { data: u } = useUsage(workspace.id);
  if (!u) return <Skeleton className="h-44" />;
  const rows = [
    { label: "Transcriptie deze maand", used: u.secondsUsed, limit: u.secondsLimit, text: `${Math.ceil(u.secondsUsed / 60).toLocaleString("nl-NL")} van ${Math.round(u.secondsLimit / 60).toLocaleString("nl-NL")} minuten` },
    { label: "Opslag", used: u.bytesUsed, limit: u.bytesLimit, text: `${u.bytesUsed ? bytes(u.bytesUsed) : "0 GB"} van ${bytes(u.bytesLimit)}` },
    { label: "Leden", used: u.seatsUsed, limit: u.seats, text: `${u.seatsUsed} van ${u.seats}` },
  ];
  return (
    <Panel title="Gebruik">
      <div className="flex flex-col gap-4">
        {rows.map((r) => (
          <div key={r.label} className="flex flex-col gap-2">
            <span className="flex justify-between text-[13px]">
              <span>{r.label}</span>
              <span className="text-muted">{r.text}</span>
            </span>
            <Progress value={r.used / r.limit} label={r.label} />
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Members() {
  const { workspace, user } = useSession();
  const { data } = useMembers(workspace.id);
  const { data: usage } = useUsage(workspace.id);
  const owner = workspace.role === "owner";
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const act = (action: PromiseLike<{ data: unknown; error: unknown }>, done: string) =>
    must(action)
      .then(() => invalidate("members", "usage"))
      .then(() => toast.success(done), toast.error);

  async function invite() {
    setBusy(true);
    try {
      await must(supabase.rpc("invite_member", { ws: workspace.id, invite_email: email }));
      await invalidate("members", "usage");
      toast.success(`${email.trim()} kan nu meedoen`);
      setEmail("");
    } catch (error) {
      toast.error(error);
    }
    setBusy(false);
  }
  return (
    <>
      {owner && (
        <Panel title="Iemand uitnodigen" description="Zodra diegene met dit adres inlogt, staat de uitnodiging klaar. Stuur zelf even een berichtje met de link naar Flitscript.">
          <form
            className="flex max-w-md gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void invite();
            }}
          >
            <Input type="email" required aria-label="E-mailadres" placeholder="collega@bedrijf.nl" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button type="submit" loading={busy} disabled={!email.trim()}>
              {!busy && <UserPlus />} Uitnodigen
            </Button>
          </form>
        </Panel>
      )}
      <Panel title="Leden" description={usage && `${usage.seatsUsed} van ${plural(usage.seats, "plek", "plekken")} in gebruik`}>
        <ul className="-my-2 divide-y divide-line">
          {data?.members.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3 py-3">
              <Avatar name={m.profile.name || m.profile.email} size={32} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">
                  {m.profile.name || m.profile.email} {m.user_id === user.id && <span className="font-normal text-faint">(jij)</span>}
                </span>
                <span className="truncate text-[12.5px] text-muted">{m.profile.email}</span>
              </span>
              <span className="text-[13px] text-muted">{m.role === "owner" ? "Eigenaar" : "Editor"}</span>
              {owner && m.user_id !== user.id && (
                <Menu
                  trigger={
                    <IconButton label="Meer">
                      <MoreHorizontal />
                    </IconButton>
                  }
                  items={[
                    {
                      label: m.role === "owner" ? "Editor maken" : "Eigenaar maken",
                      onSelect: () => void act(supabase.from("members").update({ role: m.role === "owner" ? "editor" : "owner" }).eq("workspace_id", workspace.id).eq("user_id", m.user_id), "Rol gewijzigd"),
                    },
                    "-",
                    { label: "Uit de werkruimte halen", danger: true, onSelect: () => void act(supabase.from("members").delete().eq("workspace_id", workspace.id).eq("user_id", m.user_id), "Lid verwijderd") },
                  ]}
                />
              )}
            </li>
          ))}
          {data?.invites.map((i) => (
            <li key={i.id} className="flex items-center gap-3 py-3">
              <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-line2 text-muted">
                <Mail className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1 truncate text-dim">{i.email}</span>
              <span className="text-[13px] text-muted">{Date.parse(i.expires_at) < Date.now() ? "Verlopen" : "Uitgenodigd"}</span>
              {owner && (
                <Button size="sm" variant="ghost" onClick={() => void act(supabase.from("invites").delete().eq("id", i.id), "Uitnodiging ingetrokken")}>
                  Intrekken
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

const euro = (cents: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", minimumFractionDigits: 0 }).format(cents / 100);

function Billing() {
  const { workspace } = useSession();
  const { data: plans } = usePlans();
  const { data: usage } = useUsage(workspace.id);
  const [busy, setBusy] = useState<string | null>(null);
  const owner = workspace.role === "owner";
  const { betaald } = useSearch({ from: "/shell/instellingen" });
  const navigate = useNavigate();
  // Back from paying: Stripe tells our server, usually within seconds. Look until it has.
  const arrived = !!betaald && !!usage?.active && usage.plan === betaald;
  useEffect(() => {
    if (!betaald) return;
    const done = () => void navigate({ to: "/instellingen", search: { tab: "abonnement" }, replace: true });
    if (arrived) {
      toast.success("Gelukt. Je abonnement is actief.");
      return done();
    }
    const poll = setInterval(() => void invalidate("usage"), 2000);
    const stop = setTimeout(done, 30_000);
    return () => {
      clearInterval(poll);
      clearTimeout(stop);
    };
  }, [betaald, arrived, navigate]);
  if (!plans || !usage) return <Skeleton className="h-80" />;

  async function go(plan: string | null) {
    setBusy(plan ?? "portal");
    try {
      const { url } = await api<{ url: string }>("billing", { workspaceId: workspace.id, plan });
      location.assign(url);
    } catch (error) {
      toast.error(error);
      setBusy(null);
    }
  }
  const trialDays = Math.max(0, Math.ceil((Date.parse(usage.trialEndsAt) - Date.now()) / 86_400_000));
  const paying = usage.plan !== "trial" && usage.active;
  const title = betaald
    ? "We verwerken je betaling…"
    : usage.plan === "trial"
      ? usage.active
        ? `Proefperiode: nog ${plural(trialDays, "dag", "dagen")}`
        : "Je proefperiode is afgelopen"
      : paying
        ? `Je hebt ${plans.find((p) => p.id === usage.plan)?.name ?? usage.plan}`
        : "Je abonnement is gestopt";
  return (
    <>
      <Panel
        title={title}
        description={!owner ? "Alleen een eigenaar kan het abonnement wijzigen." : usage.status === "past_due" ? "De laatste betaling is niet gelukt. Controleer je betaalgegevens, anders stopt het abonnement." : paying ? "Facturen, betaalgegevens en opzeggen regel je op de betaalpagina." : "Kies een abonnement om door te gaan. Je kunt elke maand opzeggen."}
        action={
          owner &&
          usage.status && (
            <Button loading={busy === "portal"} onClick={() => void go(null)}>
              Betaling beheren
            </Button>
          )
        }
      />
      <div className="grid grid-cols-3 gap-4">
        {plans
          .filter((p) => p.price_cents > 0)
          .map((p) => {
            const current = paying && p.id === usage.plan;
            return (
              <section key={p.id} className={cn("flex flex-col gap-5 rounded-xl border bg-well p-5", current ? "border-accent-line" : "border-line")}>
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold">{p.name}</h3>
                  <p>
                    <span className="text-[26px] font-semibold tracking-[-0.02em]">{euro(p.price_cents)}</span> <span className="text-[13px] text-muted">per maand, excl. btw</span>
                  </p>
                </div>
                <ul className="flex flex-1 flex-col gap-1.5 text-[13px] text-dim">
                  <li>{plural(p.seats, "lid", "leden")}</li>
                  <li>{p.minutes.toLocaleString("nl-NL")} minuten transcriptie per maand</li>
                  <li>{bytes(p.storage_gb * 1e9)} opslag</li>
                  <li>Onbeperkt klanten, versies en exports</li>
                </ul>
                {(owner || current) && (
                  <Button variant={current ? "secondary" : "primary"} disabled={current} loading={busy === p.id} onClick={() => void go(p.id)}>
                    {current ? "Huidig abonnement" : `Kies ${p.name}`}
                  </Button>
                )}
              </section>
            );
          })}
      </div>
      <UsagePanel />
    </>
  );
}

function Profile() {
  const { user, name } = useSession();
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <Panel title="Profiel" description={user.email}>
        <NameForm
          label="Je naam"
          initial={name}
          save={async (next) => {
            await must(supabase.from("profiles").update({ name: next }).eq("id", user.id));
            await queryClient.invalidateQueries({ queryKey: ["profile"] });
            await invalidate("members");
          }}
        />
      </Panel>
      <Panel
        title="Account verwijderen"
        description="Verwijdert je naam, e-mailadres en toegang. Werkruimtes met een andere eigenaar blijven bestaan."
        action={
          <Button variant="danger" onClick={() => setDeleting(true)}>
            Verwijderen
          </Button>
        }
      />
      <ConfirmByName
        open={deleting}
        onClose={() => setDeleting(false)}
        name={user.email ?? ""}
        title="Account verwijderen?"
        description="Je kunt daarna niet meer inloggen met dit account. Dit kun je niet terugdraaien."
        onConfirm={async () => {
          await api("remove", { what: "account" });
          await signOut();
        }}
      />
    </>
  );
}
