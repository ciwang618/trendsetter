import { parseArgs } from "node:util";
import { pack } from "./pack.ts";

const { values } = parseArgs({ options: { in: { type: "string" }, out: { type: "string" } } });
if (!values.in || !values.out) throw new Error("usage: cli.ts --in <dir with pages.parquet, meta.json> --out <dir>");
console.log(await pack(values.in, values.out));
