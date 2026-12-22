import { useEffect } from "react";

/** Names the browser tab, so several open videos can be told apart. */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · Flitscript` : "Flitscript";
    return () => void (document.title = "Flitscript");
  }, [title]);
}
