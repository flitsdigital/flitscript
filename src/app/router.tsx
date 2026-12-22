import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet } from "@tanstack/react-router";
import { ClientPage, CLIENT_TABS, type ClientTab } from "../screens/ClientPage";
import { Overview } from "../screens/Overview";
import { SETTINGS_TABS, Settings, type SettingsTab } from "../screens/Settings";
import { Button, Empty } from "../ui/kit";
import { ErrorScreen } from "./ErrorScreen";
import { SearchProvider } from "./Search";
import { Loading } from "./session";
import { Shell } from "./Shell";

const oneOf = <T extends string>(options: readonly T[], value: unknown): T => (options.includes(value as T) ? (value as T) : options[0]!);
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

const root = createRootRoute({
  component: () => (
    <SearchProvider>
      <Outlet />
    </SearchProvider>
  ),
  notFoundComponent: () => (
    <div className="flex h-full items-center justify-center">
      <Empty title="Deze pagina bestaat niet" action={<Button onClick={() => location.assign("/")}>Naar het overzicht</Button>} />
    </div>
  ),
});
const shell = createRoute({ getParentRoute: () => root, id: "shell", component: Shell });

const routeTree = root.addChildren([
  shell.addChildren([
    createRoute({ getParentRoute: () => shell, path: "/", component: Overview }),
    createRoute({ getParentRoute: () => shell, path: "/klant/$clientId", component: ClientPage, validateSearch: (s): { tab: ClientTab; stijl?: string; terug?: string } => ({ tab: oneOf(CLIENT_TABS, s.tab), stijl: text(s.stijl), terug: text(s.terug) }) }),
    createRoute({ getParentRoute: () => shell, path: "/exports", component: lazyRouteComponent(() => import("../screens/Exports"), "Exports") }),
    createRoute({ getParentRoute: () => shell, path: "/instellingen", component: Settings, validateSearch: (s): { tab: SettingsTab; betaald?: string } => ({ tab: oneOf(SETTINGS_TABS, s.tab), betaald: text(s.betaald) }) }),
  ]),
  createRoute({
    getParentRoute: () => root,
    path: "/video/$videoId",
    component: lazyRouteComponent(() => import("../editor/EditorPage"), "EditorPage"),
    validateSearch: (s): { versie?: string; zoek?: string } => ({ versie: text(s.versie), zoek: text(s.zoek) }),
  }),
]);

export const router = createRouter({
  routeTree,
  defaultPendingComponent: Loading,
  defaultErrorComponent: ({ error, reset }) => <ErrorScreen error={error} retry={reset} />,
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
