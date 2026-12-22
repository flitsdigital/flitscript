import { Check, X } from "lucide-react";
import { toast as sonner, Toaster as Sonner } from "sonner";
import { toMessage } from "../data/db";

export const toast = {
  success: (message: string, action?: { label: string; onClick: () => void }) => sonner.success(message, { action }),
  info: (message: string) => sonner(message),
  /** Takes anything thrown and shows it in plain Dutch. */
  error: (error: unknown) => {
    if (error instanceof DOMException && error.name === "AbortError") return;
    sonner.error(typeof error === "string" ? error : toMessage(error), { duration: 7000 });
  },
};

/** Stays until it is dealt with: people come back to it after doing something else. */
export const exportReady = ({ title, detail, onDownload }: { title: string; detail: string; onDownload: () => void }) =>
  sonner.custom(
    (id) => (
      <div role="status" className="flex w-[356px] items-center gap-3 rounded-[14px] border border-line2 bg-raised py-3 pr-2 pl-3.5 text-[13.5px] shadow-float">
        <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-good/15 text-good">
          <Check className="size-[15px]" strokeWidth={2.4} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold">{title}</span>
          <span className="truncate text-xs text-muted">{detail}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            onDownload();
            sonner.dismiss(id);
          }}
          className="press h-[34px] shrink-0 rounded-full bg-paper px-3.5 text-[13px] font-semibold text-ground hover:bg-white"
        >
          Download
        </button>
        <button type="button" aria-label="Sluiten" onClick={() => sonner.dismiss(id)} className="press flex size-7 shrink-0 items-center justify-center rounded-lg text-muted hover:text-ink">
          <X className="size-3.5" />
        </button>
      </div>
    ),
    { duration: Infinity },
  );

export const Toaster = () => (
  <Sonner
    theme="dark"
    position="bottom-right"
    offset={20}
    expand
    visibleToasts={4}
    // Above dialogs, below menus.
    style={{ zIndex: 65 }}
    toastOptions={{
      style: { background: "#1a1a1d", border: "1px solid #2a2a2f", color: "#ededef", borderRadius: 12, fontFamily: "inherit", fontSize: 13.5, boxShadow: "0 16px 48px rgb(0 0 0 / .55)" },
      actionButtonStyle: { background: "#f4f4f5", color: "#0b0b0c", borderRadius: 999, padding: "0 12px", height: 26, fontWeight: 600 },
    }}
  />
);
