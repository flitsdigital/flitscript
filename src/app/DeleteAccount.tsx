import { useEffect, useState } from "react";
import { api } from "../data/db";
import { Field, FormDialog, Input } from "../ui/kit";
import { signOut } from "./sign-out";

/** For what cannot be undone and takes a lot with it: the button works only after typing the name. */
export function ConfirmByName({ name, onConfirm, ...dialog }: { open: boolean; onClose: () => void; name: string; title: string; description: string; onConfirm: () => Promise<unknown> }) {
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

export const DeleteAccount = ({ email, ...dialog }: { open: boolean; onClose: () => void; email: string }) => (
  <ConfirmByName
    {...dialog}
    name={email}
    title="Account verwijderen?"
    description="Je kunt daarna niet meer inloggen met dit account. Dit kun je niet terugdraaien."
    onConfirm={async () => {
      await api("remove", { what: "account" });
      await signOut();
    }}
  />
);
