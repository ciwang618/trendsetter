import { playerApi } from "../../../src/index.ts";

/** The Pages project's bindings: the database only (pages/wrangler.jsonc). */
interface PagesEnv {
  DB: D1Database;
}

/** Every /api/* request on the Pages address runs the Worker's own players' API: one implementation. */
export const onRequest: PagesFunction<PagesEnv> = ({ request, env }) => playerApi(request, env.DB, Date.now());
