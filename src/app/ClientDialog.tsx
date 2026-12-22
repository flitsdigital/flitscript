import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { CLIENT_COLORS, createClient, updateClient, useClients } from "../data/queries";
import type { Client } from "../data/db";
import { Badge, Field, FormDialog, Input } from "../ui/kit";
import { useSession } from "./session";

export function ClientDialog({ open, onClose, client, onCreated }: { open: boolean; onClose: () => void; client?: Client; onCreated?: (id: string) => void }) {
  const { workspace } = useSession();
  const { data: clients } = useClients(workspace.id);
  const [name, setName] = useState("");
  const [color, setColor] = useState(CLIENT_COLORS[0]!);
  useEffect(() => {
    if (!open) return;
    setName(client?.name ?? "");
    // A new client gets a colour nobody has yet.
    setColor(client?.color ?? CLIENT_COLORS.find((c) => !clients?.some((x) => x.color === c)) ?? CLIENT_COLORS[0]!);
    // Only when it opens: a background refresh must not reset what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={client ? "Klant bewerken" : "Nieuwe klant"}
      submit={client ? "Opslaan" : "Klant toevoegen"}
      disabled={!name.trim()}
      onSubmit={async () => {
        if (client) await updateClient(client.id, { name: name.trim(), color });
        else onCreated?.(await createClient(workspace.id, name, color));
      }}
    >
      <div className="flex items-end gap-3">
        <Badge name={name} color={color} size={36} className="transition-colors duration-150" />
        <Field label="Naam" className="flex-1">
          <Input autoFocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
      <div role="radiogroup" aria-label="Kleur" className="flex gap-2.5 py-1">
        {CLIENT_COLORS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={c} onClick={() => setColor(c)} className="press flex size-7 items-center justify-center rounded-full text-ground" style={{ background: c }}>
            {c === color && <Check className="size-4" strokeWidth={3} />}
          </button>
        ))}
      </div>
    </FormDialog>
  );
}
