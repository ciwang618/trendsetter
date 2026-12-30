import type { AdminPage, AdminPuzzle, AdminPuzzleRequest, IsoDate } from "@trendsetter/core";

/** A refused admin request, with the Worker's reason when it gave one. */
export class AdminError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The lookalike pool: `curves` holds `titles.length` rows of `months` values (see poolEncode). */
export interface Pool {
  slots: Int32Array;
  titles: string[];
  curves: Uint16Array;
  months: number;
  /** slot → row */
  rowOf: Map<number, number>;
}

export interface AdminClient {
  puzzles(from: IsoDate, to: IsoDate): Promise<AdminPuzzle[]>;
  page(query: { q: string } | { slot: number }): Promise<AdminPage>;
  save(date: IsoDate, request: AdminPuzzleRequest): Promise<AdminPuzzle>;
  remove(date: IsoDate): Promise<void>;
  pool(): Promise<Pool>;
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

async function failure(response: Response): Promise<AdminError> {
  if (response.status === 403) return new AdminError(403, "Not signed in through Cloudflare Access.");
  let reason = `Request failed (${response.status}).`;
  try {
    const body = (await response.json()) as { reason?: unknown };
    if (typeof body.reason === "string") reason = body.reason;
  } catch {
    // Not JSON: keep the generic message.
  }
  return new AdminError(response.status, reason);
}

/** Pool bytes are little-endian; every browser runs little-endian, but swap if one doesn't. */
function uint16le(buffer: ArrayBuffer): Uint16Array {
  const values = new Uint16Array(buffer);
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] === 1) return values;
  const view = new DataView(buffer);
  for (let i = 0; i < values.length; i++) values[i] = view.getUint16(i * 2, true);
  return values;
}

export function parsePool(titlesJson: unknown, bytes: ArrayBuffer): Pool {
  if (!Array.isArray(titlesJson)) throw new AdminError(500, "The lookalike pool's titles are malformed.");
  const n = titlesJson.length;
  const slots = new Int32Array(n);
  const titles: string[] = new Array<string>(n);
  const rowOf = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const entry: unknown = titlesJson[i];
    if (!Array.isArray(entry) || typeof entry[0] !== "number" || typeof entry[1] !== "string") {
      throw new AdminError(500, "The lookalike pool's titles are malformed.");
    }
    slots[i] = entry[0];
    titles[i] = entry[1];
    rowOf.set(entry[0], i);
  }
  const curves = uint16le(bytes);
  const months = n > 0 ? curves.length / n : 0;
  if (!Number.isInteger(months)) throw new AdminError(500, "The lookalike pool's curves don't match its titles.");
  return { slots, titles, curves, months, rowOf };
}

export function createAdminClient(fetcher: Fetcher = (input, init) => fetch(input, init)): AdminClient {
  const call = async (path: string, init?: RequestInit): Promise<Response> => {
    const response = await fetcher(path, { credentials: "same-origin", ...init });
    if (!response.ok) throw await failure(response);
    return response;
  };
  let pool: Promise<Pool> | undefined;
  return {
    puzzles: async (from, to) =>
      (await (await call(`/api/admin/puzzles?from=${from}&to=${to}`)).json()) as AdminPuzzle[],
    page: async (query) => {
      const params = "q" in query ? `q=${encodeURIComponent(query.q)}` : `slot=${query.slot}`;
      return (await (await call(`/api/admin/page?${params}`)).json()) as AdminPage;
    },
    save: async (date, request) =>
      (await (
        await call(`/api/admin/puzzles/${date}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
        })
      ).json()) as AdminPuzzle,
    remove: async (date) => {
      await call(`/api/admin/puzzles/${date}`, { method: "DELETE" });
    },
    // About 13 MB: loaded once per visit (and kept a day by the browser), shared by every candidate.
    pool: () => {
      pool ??= Promise.all([
        call("/api/admin/pool/titles.json").then((r) => r.json() as Promise<unknown>),
        call("/api/admin/pool/curves.bin").then((r) => r.arrayBuffer()),
      ]).then(([titles, bytes]) => parsePool(titles, bytes));
      pool.catch(() => {
        pool = undefined; // let a later attempt retry
      });
      return pool;
    },
  };
}
