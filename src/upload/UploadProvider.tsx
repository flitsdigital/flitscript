import { useNavigate } from "@tanstack/react-router";
import { Upload } from "lucide-react";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSession } from "../app/session";
import { useClients, type ClientWithCount } from "../data/queries";
import { Badge, Button, Dialog } from "../ui/kit";
import { toast } from "../ui/toast";
import { ClientDialog } from "../app/ClientDialog";
import { startUpload } from "./jobs";
import { droppedVideos, pickVideos, type Picked } from "./resume";

type Upload = {
  /** Opens the file picker, or first asks for a client. Call from a click. */
  open: (client?: ClientWithCount) => void;
};
const UploadContext = createContext<Upload>({ open: () => {} });
export const useUpload = () => use(UploadContext);

/** Uploading works from anywhere: the button, or dropping files on any page. */
export function UploadProvider({ clientId, children }: { clientId: string | undefined; children: ReactNode }) {
  const { workspace } = useSession();
  const clients = useClients(workspace.id);
  const navigate = useNavigate();
  const [choosing, setChoosing] = useState<{ files: Picked[] | null } | null>(null);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const current = clients.data?.find((c) => c.id === clientId);

  const start = useCallback(
    async (client: ClientWithCount, files: Picked[]) => {
      setChoosing(null);
      void navigate({ to: "/klant/$clientId", params: { clientId: client.id }, search: { tab: "videos" } });
      for (const file of files) await startUpload(client, file).catch(toast.error);
    },
    [navigate],
  );
  const open = useCallback(
    (client?: ClientWithCount) => {
      if (!client) return setChoosing({ files: null });
      pickVideos().then((files) => (files?.length ? start(client, files) : undefined), toast.error);
    },
    [start],
  );

  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files") && !e.defaultPrevented;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current++;
      setDragging(true);
    };
    const leave = () => {
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      depth.current = 0;
      setDragging(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      void droppedVideos(e.dataTransfer!).then((files) => {
        if (!files.length) return toast.error("Dit is geen video. Gebruik MP4, MOV of WebM.");
        if (current) void start(current, files);
        else setChoosing({ files });
      });
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [current, start]);

  const choose = (client: ClientWithCount) => (choosing?.files ? void start(client, choosing.files) : open(client));
  return (
    <UploadContext value={{ open }}>
      {children}
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-[60] flex animate-fade-in items-center justify-center bg-ground/80 p-4">
          <div className="flex size-full flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-accent bg-accent-bg/40">
            <Upload className="size-8 text-accent-ink" />
            <p className="text-lg font-semibold">{current ? `Laat los om te uploaden naar ${current.name}` : "Laat los om te uploaden"}</p>
          </div>
        </div>
      )}
      <Dialog open={!!choosing && !adding} onClose={() => setChoosing(null)} title="Voor welke klant?" description={choosing?.files ? `${choosing.files.length === 1 ? "1 video" : `${choosing.files.length} video's`} klaar om te uploaden.` : "De video krijgt de standaardstijl en woordenlijst van deze klant."}>
        <div className="-mx-2 flex flex-col">
          {clients.data?.map((c) => (
            <button key={c.id} className="press flex h-11 items-center gap-3 rounded-lg px-2 text-left hover:bg-active" onClick={() => choose(c)}>
              <Badge name={c.name} color={c.color} size={26} />
              <span className="flex-1 truncate font-medium">{c.name}</span>
              <span className="text-xs text-faint">{c.count}</span>
            </button>
          ))}
          {!clients.data?.length && <p className="px-2 pb-2 text-muted">Je hebt nog geen klanten. Maak er eerst een aan.</p>}
        </div>
        <Button className="self-start" onClick={() => setAdding(true)}>
          Nieuwe klant
        </Button>
      </Dialog>
      <ClientDialog open={adding} onClose={() => setAdding(false)} />
    </UploadContext>
  );
}
