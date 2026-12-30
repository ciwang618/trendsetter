import { Suspense, lazy } from "react";
import { App } from "./App";

// /admin is its own chunk: players never download it.
const Admin = lazy(() => import("./admin/Admin"));
const isAdmin = location.pathname === "/admin" || location.pathname.startsWith("/admin/");

export function Root() {
  return isAdmin ? (
    <Suspense>
      <Admin />
    </Suspense>
  ) : (
    <App />
  );
}
