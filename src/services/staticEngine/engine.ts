/**
 * The static build's query engine: DuckDB-wasm over the exported data (public/data/*.parquet, written by the
 * portfolio's build-data script). Loaded on first use, and only by the static build (runDax imports it
 * dynamically behind STATIC_DATA, so live builds never include it).
 *
 * The DuckDB files are served from the site itself (no CDN). Only the "eh" bundle (WebAssembly exceptions) ships:
 * every current browser supports it.
 */
import * as duckdb from '@duckdb/duckdb-wasm';
import worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import wasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';

import type { DaxRow } from '@/services/financials/runDax';

import type { StaticRequest } from './requests';
import { answer, type Row } from './sql';

/** The exported tables (one Parquet file each). */
const TABLES = ['ledger', 'company', 'profit_center', 'gl_is', 'gl_bs', 'is_struct', 'period', 'meta', 'sales_summary'];
/** Tables only the drill-through reads (a few MB): fetched the first time a query names them. */
const LAZY_TABLES = ['documents', 'gl_master'];

let ready: Promise<duckdb.AsyncDuckDBConnection> | null = null;

async function open(): Promise<duckdb.AsyncDuckDBConnection> {
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(worker));
  database = db;
  await db.instantiate(wasm);
  const conn = await db.connect();
  // Whole files into memory (a few MB): faster than ranged reads for the many small queries a page fires.
  await Promise.all(TABLES.map((t) => load(db, conn, t)));
  return conn;
}

async function load(db: duckdb.AsyncDuckDB, conn: duckdb.AsyncDuckDBConnection, t: string): Promise<void> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${t}.parquet`);
  if (!res.ok) throw new Error(`Static data ${t}.parquet: HTTP ${res.status}`);
  await db.registerFileBuffer(`${t}.parquet`, new Uint8Array(await res.arrayBuffer()));
  await conn.query(`CREATE TABLE ${t} AS SELECT * FROM read_parquet('${t}.parquet')`);
}

let database: duckdb.AsyncDuckDB | null = null;
const lazy = new Map<string, Promise<void>>();
/** Loads the lazy tables `sql` names, once each. */
function lazyFor(sql: string, conn: duckdb.AsyncDuckDBConnection): Promise<unknown> {
  const wanted = LAZY_TABLES.filter((t) => new RegExp(`\\b${t}\\b`).test(sql));
  return Promise.all(
    wanted.map((t) => {
      if (!lazy.has(t)) lazy.set(t, load(database!, conn, t).catch((e) => (lazy.delete(t), Promise.reject(e))));
      return lazy.get(t)!;
    })
  );
}

/** Plain JS values: BigInt → number, so results look like the model's JSON. */
const plain = (v: unknown): unknown => (typeof v === 'bigint' ? Number(v) : v);

async function exec(sql: string): Promise<Row[]> {
  ready ??= open().catch((e) => {
    ready = null; // let the next query try again
    throw e;
  });
  const conn = await ready;
  await lazyFor(sql, conn);
  const table = await conn.query(sql);
  const names = table.schema.fields.map((f) => f.name);
  return table.toArray().map((r: { toJSON(): Record<string, unknown> }) => {
    const o = r.toJSON();
    const out: Row = {};
    for (const n of names) out[n] = plain(o[n]) ?? null;
    return out;
  });
}

/** Answers a tagged query from the static data. */
export const runStatic = (request: StaticRequest): Promise<DaxRow[]> => answer(request, exec);
