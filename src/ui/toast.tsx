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

export const Toaster = () => (
  <Sonner
    theme="dark"
    position="bottom-right"
    offset={20}
    toastOptions={{
      style: { background: "#1a1a1d", border: "1px solid #2a2a2f", color: "#ededef", borderRadius: 12, fontFamily: "inherit", fontSize: 13.5, boxShadow: "0 16px 48px rgb(0 0 0 / .55)" },
      actionButtonStyle: { background: "#f4f4f5", color: "#0b0b0c", borderRadius: 999, padding: "0 12px", height: 26, fontWeight: 600 },
    }}
  />
);
