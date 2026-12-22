import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { BookA, FileAudio, FileVideo, Film, Image as ImageIcon, MoreHorizontal, Pencil, Plus, Trash2, Type, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { ClientDialog } from "../app/ClientDialog";
import { bytes, plural } from "../app/format";
import { useSession, useWorkspaceOf } from "../app/session";
import { useTitle } from "../app/title";
import { Page } from "../app/Shell";
import { AppError, must, supabase, type MediaItem } from "../data/db";
import { downloadFile, putFile, uploadLarge, useFileUrl } from "../data/files";
import { addTerms, invalidate, remove, useClients, useGlossary, useMedia, useStyles, useVideos, type ClientWithCount } from "../data/queries";
import { useUpload } from "../upload/UploadProvider";
import { Badge, Button, Empty, FormDialog, IconButton, Input, Menu, Skeleton } from "../ui/kit";
import { toast } from "../ui/toast";
import { VideoCard } from "./VideoCard";
import { StyleGallery } from "./StyleGallery";

export const CLIENT_TABS = ["videos", "stijlen", "woordenlijst", "media"] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];
const LABEL: Record<ClientTab, string> = { videos: "Video's", stijlen: "Caption styles", woordenlijst: "Woordenlijst", media: "Media" };

export function ClientPage() {
  const { workspace } = useSession();
  const { clientId } = useParams({ from: "/shell/klant/$clientId" });
  const { tab } = useSearch({ from: "/shell/klant/$clientId" });
  const clients = useClients(workspace.id);
  const client = clients.data?.find((c) => c.id === clientId);
  useTitle(client?.name);
  const elsewhere = useQuery({
    queryKey: ["client-workspace", clientId],
    queryFn: async () => (await supabase.from("clients").select("workspace_id").eq("id", clientId).maybeSingle()).data?.workspace_id ?? null,
    enabled: clients.isSuccess && !client,
    gcTime: 0,
  });
  useWorkspaceOf(elsewhere.data ?? undefined);
  const upload = useUpload();
  const navigate = useNavigate();
  const styles = useStyles(clientId);
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);

  if (clients.error) return <Empty title="De klant kon niet worden geladen" action={<Button onClick={() => void clients.refetch()}>Opnieuw proberen</Button>} />;
  if (!client)
    return clients.isPending || elsewhere.isPending || (elsewhere.data && elsewhere.data !== workspace.id) ? (
      <Page>
        <Skeleton className="h-[52px] w-72" />
      </Page>
    ) : (
      <Empty title="Deze klant bestaat niet (meer)" action={<Button onClick={() => void navigate({ to: "/" })}>Naar het overzicht</Button>} />
    );
  const standard = styles.data?.find((s) => s.id === client.default_style_id);

  return (
    <Page key={client.id} className="min-h-full gap-[26px]">
      <header className="flex items-center gap-4">
        <Badge name={client.name} color={client.color} size={52} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className="truncate text-[26px] leading-tight font-semibold tracking-[-0.02em]">{client.name}</h1>
          <span className="text-[13px] text-muted">
            {plural(client.count, "video", "video's")}
            {standard && ` · standaardstijl ${standard.name}`}
          </span>
        </div>
        <Menu
          trigger={
            <IconButton label="Meer" className="size-10 rounded-full">
              <MoreHorizontal />
            </IconButton>
          }
          items={[{ label: "Naam en kleur", icon: <Pencil />, onSelect: () => setDialog("edit") }, "-", { label: "Klant verwijderen", icon: <Trash2 />, danger: true, onSelect: () => setDialog("delete") }]}
        />
        <Button variant="primary" size="lg" onClick={() => upload.open(client)}>
          <Upload strokeWidth={2.2} /> Video uploaden
        </Button>
      </header>

      <nav aria-label="Klantonderdelen" className="flex gap-1 self-start rounded-xl border border-line bg-ground p-1 font-medium">
        {CLIENT_TABS.map((t) => (
          <Link key={t} to="/klant/$clientId" params={{ clientId }} search={{ tab: t }} replace aria-current={t === tab ? "page" : undefined} className="press flex h-8 items-center rounded-lg px-3.5 text-muted hover:text-ink aria-[current=page]:bg-active aria-[current=page]:text-ink">
            {LABEL[t]}
          </Link>
        ))}
      </nav>

      {tab === "videos" && <Videos client={client} />}
      {tab === "stijlen" && <StyleGallery client={client} />}
      {tab === "woordenlijst" && <Glossary client={client} />}
      {tab === "media" && <Media client={client} />}

      <ClientDialog open={dialog === "edit"} onClose={() => setDialog(null)} client={client} />
      <FormDialog
        open={dialog === "delete"}
        onClose={() => setDialog(null)}
        title={`${client.name} verwijderen?`}
        description={`Alles van deze klant gaat mee: ${plural(client.count, "video", "video's")}, stijlen, woordenlijst, media en exports. Dit kun je niet terugdraaien.`}
        submit="Definitief verwijderen"
        danger
        onSubmit={async () => {
          await remove(workspace.id, "client", client.id);
          toast.success(`${client.name} is verwijderd`);
          void navigate({ to: "/" });
        }}
      />
    </Page>
  );
}

function Videos({ client }: { client: ClientWithCount }) {
  const videos = useVideos(client.id);
  const upload = useUpload();
  if (videos.data?.length === 0)
    return (
      <button onClick={() => upload.open(client)} className="press group flex min-h-[380px] flex-1 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-line2 bg-well hover:border-accent-line hover:bg-accent-bg/20">
        <span className="flex size-14 items-center justify-center rounded-2xl border border-line2 bg-raised text-muted transition-colors group-hover:text-accent-ink">
          <Upload className="size-6" />
        </span>
        <span className="text-[17px] font-semibold">Sleep hier de eerste video van {client.name} heen</span>
        <span className="text-muted">Of klik om te kiezen. MP4, MOV of WebM, tot 4K en 30 minuten.</span>
      </button>
    );
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-4 gap-y-[22px]">
      {videos.isPending && [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[290px]" />)}
      {videos.data?.map((v) => <VideoCard key={v.id} video={v} client={client.name} />)}
    </div>
  );
}

function Glossary({ client }: { client: ClientWithCount }) {
  const terms = useGlossary(client.id);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function add() {
    setBusy(true);
    try {
      const count = await addTerms(client, text.split(/[\n,;]+/));
      setText("");
      if (!count) toast.info("Die staan er al in.");
    } catch (error) {
      toast.error(error);
    }
    setBusy(false);
  }
  async function drop(id: string, term: string) {
    try {
      await must(supabase.from("glossary_terms").delete().eq("id", id));
      await invalidate("glossary");
      toast.success(`“${term}” verwijderd`, { label: "Terugzetten", onClick: () => void addTerms(client, [term]).catch(toast.error) });
    } catch (error) {
      toast.error(error);
    }
  }
  return (
    <section className="flex max-w-2xl flex-col gap-5">
      <p className="text-muted">Namen, merken en vaktermen. De transcriptie let hierop en de controleronde schrijft ze precies zoals jij ze hier zet.</p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void add();
        }}
      >
        <Input aria-label="Nieuwe term" className="h-10" placeholder="Bijvoorbeeld AdBlue, Van Dijk Bouw" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" size="lg" disabled={!text.trim()} loading={busy}>
          {!busy && <Plus />} Toevoegen
        </Button>
      </form>
      {terms.data?.length === 0 ? (
        <Empty icon={<BookA />} title="Nog geen woorden">
          Begin met de naam van de klant en woorden die vaak verkeerd worden verstaan. Meerdere tegelijk kan, met komma's ertussen.
        </Empty>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {terms.data?.map((t) => (
            <li key={t.id} className="flex h-8 items-center gap-1 rounded-full border border-line2 bg-raised pr-1 pl-3.5">
              {t.term}
              <button aria-label={`${t.term} verwijderen`} onClick={() => void drop(t.id, t.term)} className="press flex size-6 items-center justify-center rounded-full text-faint hover:bg-press hover:text-ink">
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const KIND: { type: string; match: RegExp }[] = [
  { type: "font", match: /\.(ttf|otf|woff2?)$/i },
  { type: "image", match: /\.(png|jpe?g|webp|gif|svg|avif)$/i },
  { type: "video", match: /\.(mp4|mov|m4v|webm)$/i },
  { type: "audio", match: /\.(mp3|wav|m4a|aac|ogg|flac)$/i },
];

export async function addMedia(client: Pick<ClientWithCount, "id" | "workspace_id">, file: File): Promise<MediaItem> {
  const type = KIND.find((k) => k.match.test(file.name))?.type;
  if (!type) throw new AppError(`“${file.name}” is geen beeld, video, geluid of font.`);
  const id = crypto.randomUUID();
  const key = `${client.workspace_id}/m/${id}/bestand.${file.name.split(".").pop()!.toLowerCase()}`;
  if (file.size > 32e6) await uploadLarge({ key, file, onUploadId: () => {}, onProgress: () => {}, signal: new AbortController().signal });
  else await putFile(key, file);
  const row = await must(supabase.from("media_items").insert({ id, workspace_id: client.workspace_id, client_id: client.id, type, name: file.name.slice(0, 200), r2_key: key, size: file.size }).select().single());
  await invalidate("media", "usage");
  return row;
}

function Media({ client }: { client: ClientWithCount }) {
  const media = useMedia(client.id);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const fonts = media.data?.filter((m) => m.type === "font") ?? [];
  const rest = media.data?.filter((m) => m.type !== "font") ?? [];

  async function add(files: FileList | null) {
    const list = [...(files ?? [])];
    setBusy(list.length);
    for (const file of list) {
      await addMedia(client, file).catch(toast.error);
      setBusy((n) => n - 1);
    }
    if (input.current) input.current.value = "";
  }
  return (
    <section className="flex flex-1 flex-col gap-7">
      <div className="flex items-center justify-between gap-4">
        <p className="text-muted">Logo's, fonts, b-roll en muziek van {client.name}. Fonts kun je meteen kiezen in een caption style.</p>
        <input ref={input} type="file" multiple hidden accept="image/*,video/*,audio/*,.ttf,.otf,.woff,.woff2" onChange={(e) => void add(e.target.files)} />
        <Button loading={busy > 0} onClick={() => input.current?.click()}>
          {!busy && <Plus />} {busy > 1 ? `Nog ${busy} bestanden` : "Bestand toevoegen"}
        </Button>
      </div>
      {media.data?.length === 0 && (
        <Empty icon={<Film />} title="Nog geen media">
          Upload het logo en het huisstijlfont van deze klant.
        </Empty>
      )}
      {fonts.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-[15px] font-semibold">Fonts</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
            {fonts.map((m) => (
              <MediaCard key={m.id} item={m} />
            ))}
          </div>
        </div>
      )}
      {rest.length > 0 && (
        <div className="flex flex-col gap-3">
          {fonts.length > 0 && <h2 className="text-[15px] font-semibold">Beeld en geluid</h2>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-4">
            {rest.map((m) => (
              <MediaCard key={m.id} item={m} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

const ICON = { font: <Type />, image: <ImageIcon />, video: <FileVideo />, audio: <FileAudio /> };
function MediaCard({ item }: { item: MediaItem }) {
  const { workspace } = useSession();
  const [deleting, setDeleting] = useState(false);
  const url = useFileUrl(item.type === "image" ? item.r2_key : null);
  const icon = ICON[item.type as keyof typeof ICON];
  const menu = (
    <Menu
      trigger={
        <IconButton label="Meer" className="size-7">
          <MoreHorizontal />
        </IconButton>
      }
      items={[
        { label: "Downloaden", onSelect: () => void downloadFile(item.r2_key, item.name).catch(toast.error) },
        "-",
        { label: "Verwijderen", danger: true, onSelect: () => setDeleting(true) },
      ]}
    />
  );
  return (
    <div className="flex flex-col gap-2.5">
      {item.type !== "font" && (
        <div className="flex h-[130px] items-center justify-center overflow-hidden rounded-xl border border-line bg-well p-4 text-faint [&_svg]:size-7">{url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : icon}</div>
      )}
      <div className={item.type === "font" ? "flex items-center gap-3 rounded-xl border border-line bg-well p-3 [&>svg]:size-5 [&>svg]:text-muted" : "flex items-center gap-1"}>
        {item.type === "font" && icon}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium" title={item.name}>
            {item.name}
          </span>
          <span className="text-xs text-muted">{bytes(item.size)}</span>
        </span>
        {menu}
      </div>
      <FormDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`“${item.name}” verwijderen?`}
        description={item.type === "font" ? "Stijlen die dit font gebruiken, vallen terug op een standaardfont." : "Dit kun je niet terugdraaien."}
        submit="Verwijderen"
        danger
        onSubmit={() => remove(workspace.id, "media", item.id)}
      />
    </div>
  );
}
