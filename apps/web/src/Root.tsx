import { Suspense, lazy } from "react";
import { App } from "./App";

// /admin and the archive list are their own chunks: a player loading today's game downloads neither.
const Admin = lazy(() => import("./admin/Admin"));
const Archive = lazy(() => import("./archive/Archive"));
const path = location.pathname.replace(/\/$/, "");
const isAdmin = path === "/admin" || path.startsWith("/admin/");

export function Root() {
  if (isAdmin || path === "/archive") {
    return <Suspense>{isAdmin ? <Admin /> : <Archive />}</Suspense>;
  }
  return <App />;
}
