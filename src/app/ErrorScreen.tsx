import { TriangleAlert } from "lucide-react";
import { toMessage } from "../data/db";
import { Button, Empty } from "../ui/kit";

export function ErrorScreen({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="flex h-full items-center justify-center">
      <Empty icon={<TriangleAlert />} title="Dit ging niet goed" action={<Button onClick={retry ?? (() => location.reload())}>Opnieuw proberen</Button>}>
        {toMessage(error)}
      </Empty>
    </div>
  );
}
