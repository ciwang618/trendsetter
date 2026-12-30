// Variables not in wrangler.jsonc: set only in a local .dev.vars (gitignored), never deployed.
interface Env {
  /** "true" lets /api/admin skip the Access check, and only for requests to localhost. */
  ADMIN_DEV_BYPASS?: string;
}
