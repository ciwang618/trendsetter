// Variables set only for the admin Worker (wrangler.jsonc env.admin) or in a local .dev.vars (gitignored).
// The players' Worker has none of them, so /api/admin is refused there.
interface Env {
  /** "true" only on the admin Worker: without it every /api/admin request is refused. */
  ADMIN_API?: string;
  /** Cloudflare Access: "https://<team>.cloudflareaccess.com" and the application's AUD tag. */
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** Local development only: "true" skips the Access check for requests to localhost. */
  ADMIN_DEV_BYPASS?: string;
}
