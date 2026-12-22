import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import { router } from "./app/router";
import { SessionGate } from "./app/session";
import { queryClient } from "./data/db";
import { TipProvider } from "./ui/kit";
import { Toaster } from "./ui/toast";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TipProvider>
        <SessionGate>
          <RouterProvider router={router} />
        </SessionGate>
        <Toaster />
      </TipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
