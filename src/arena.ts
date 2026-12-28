import { canonicalId } from "./canonical";
import type { ModelEntry } from "./build-types";
import { sha256, type FetchStat } from "./provenance";
import type { AlpacaLcEntry } from "./build-types";
import { firstError, type SourceResult } from "./source";

const ALPACA_LC_URL =
  "https://raw.githubusercontent.com/tatsu-lab/alpaca_eval/main/" +
  "src/alpaca_eval/leaderboards/data_AlpacaEval_2/" +
  "weighted_alpaca_eval_gpt4_turbo_leaderboard.csv";

const dataset = "lmarena-ai/leaderboard-dataset";
export const ARENA_URL = `https://huggingface.co/datasets/${dataset}`;
const boards = ["text", "code", "webdev", "agent"] as const;
type Board = typeof boards[number];
type Row = {
  model_name: string; organization: string; license: string; rank: number; leaderboard_publish_date: string;
} & ({ rating: number; rating_lower: number; rating_upper: number; vote_count: number }
  | { score: number; score_ci_lower: number; score_ci_upper: number; session_count: number;
      cost_per_task_p50: number | null; output_tokens_per_task_p50: number | null });
export type ArenaEntry = Pick<ModelEntry, "arena" | "arena_webdev" | "arena_agent">;

export function parseArenaLeaderboard(board: Board, rows: Row[], fetched_at?: string): Record<string, ArenaEntry> {
  const result: Record<string, ArenaEntry> = {};
  const ratings = rows.flatMap(r => "rating" in r && r.rating > 0 ? [r.rating] : []);
  const min = Math.min(...ratings);
  const range = Math.max(...ratings) - min || 1;
  for (const r of rows) {
    const suffix = r.model_name.match(/\s*\((minimal|low|medium|high|xhigh|max|none)\)$/i);
    const name = r.model_name.slice(0, suffix?.index);
    const id = canonicalId(null, name) ?? canonicalId(r.organization, name);
    if (!id || !Number.isFinite(r.rank)) continue;
    const common = { model_name: r.model_name, effort: suffix?.[1] ?? null, rank: r.rank, date: r.leaderboard_publish_date };
    if (board === "agent") {
      if (!("score" in r) || !Number.isFinite(r.score) || !(r.session_count > 0)) continue;
      const variant = { ...common, score: r.score, score_ci_lower: r.score_ci_lower, score_ci_upper: r.score_ci_upper,
        session_count: r.session_count, cost_per_task_usd: r.cost_per_task_p50, output_tokens_per_task: r.output_tokens_per_task_p50 };
      const entry = result[id] ??= {};
      const variants = [...(entry.arena_agent?.variants ?? []), variant].sort((a,b) => b.score - a.score || a.rank - b.rank);
      const { score, rank, effort, cost_per_task_usd, output_tokens_per_task, date } = variants[0];
      entry.arena_agent = { score, rank, of: rows.length, effort, cost_per_task_usd, output_tokens_per_task, variants, date, source_url: ARENA_URL };
    } else {
      if (!("rating" in r) || !(r.rating > 0)) continue;
      const variant = { ...common, leaderboard: board, elo: r.rating, rating_lower: r.rating_lower, rating_upper: r.rating_upper,
        votes: r.vote_count, license: r.license };
      const entry = result[id] ??= {};
      const field = board === "webdev" ? "arena_webdev" : "arena";
      const variants = [...(entry[field]?.variants ?? []), variant].sort((a,b) => b.elo - a.elo || a.rank - b.rank);
      const best = variants[0];
      entry[field] = { ...best, variants, ci: (best.rating_upper - best.rating_lower) / 2,
        score: Math.round((0.4 + 0.58 * ((best.elo - min) / range)) * 10000) / 10000,
        confidence: best.votes >= 5000 ? "high" : best.votes >= 1000 ? "medium" : "low",
        sources: ["arena"], last_updated: best.date, fetched_at };
    }
  }
  return result;
}

// Preserve code precedence for the legacy field and retain both sets of variants.
export function mergeArena(parts: Record<string, ArenaEntry>[]) {
  const records: Record<string, ArenaEntry> = {};
  for (const part of parts) for (const [id, entry] of Object.entries(part)) {
    const prev = records[id];
    records[id] = { ...prev, ...entry };
    if (prev?.arena && entry.arena) records[id].arena = { ...entry.arena,
      variants: [...(entry.arena.variants ?? []), ...(prev.arena.variants ?? [])] };
  }
  return records;
}

/** Pure: the pages of one board as one stat, as SOURCE_STAT_NAMES counts one per board. */
export function boardStat(board: Board, pages: FetchStat[]): FetchStat {
  const error = pages.find((p) => p.error)?.error;
  return { ...pages[0], name: `arena:${board}`, ok: pages.every((p) => p.ok),
    bytes: pages.reduce((sum, p) => sum + p.bytes, 0),
    duration_ms: pages.reduce((sum, p) => sum + p.duration_ms, 0),
    sha256: pages.length === 1 ? pages[0].sha256 : sha256(pages.map((p) => p.sha256).join("\n")),
    ...(error ? { error } : {}) };
}

async function fetchBoard(board: Board) {
  const stats: FetchStat[] = [];
  const rows: Row[] = [];
  let total = Infinity;
  while (rows.length < total) {
    const params = new URLSearchParams({ dataset, config: board === "code" ? "text" : board, split: "latest",
      where: `"category"='${board === "code" ? "coding" : "overall"}'`, offset: String(rows.length), length: "100" });
    const url = `https://datasets-server.huggingface.co/filter?${params}`;
    const start = performance.now();
    const stat: FetchStat = { name: `arena:${board}`, url, fetched_at: new Date().toISOString(), duration_ms: 0, bytes: 0, sha256: "", ok: false };
    stats.push(stat);
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      stat.bytes = Buffer.byteLength(text);
      stat.sha256 = sha256(text);
      const page = JSON.parse(text) as { num_rows_total: number; rows: { row: Row }[] };
      if (!Number.isInteger(page.num_rows_total) || (!page.rows.length && page.num_rows_total !== 0)) throw new Error("invalid Arena page");
      total = page.num_rows_total;
      rows.push(...page.rows.map(x => x.row));
      stat.ok = true;
    } catch (e) {
      stat.error = String(e);
      break;
    } finally {
      stat.duration_ms = Math.round(performance.now() - start);
    }
  }
  console.log(`[arena] ${board}: ${rows.length} rows`);
  return { stats: [boardStat(board, stats)], records: parseArenaLeaderboard(board, rows, stats[0].fetched_at) };
}

export async function fetchArena(): Promise<SourceResult<Record<string, ArenaEntry>>> {
  const parts = await Promise.all(boards.map(fetchBoard));
  const stats = parts.flatMap(p => p.stats);
  const ok = stats.every(s => s.ok);
  return { ok, stats, records: ok ? mergeArena(parts.map(p => p.records)) : {}, error: ok ? undefined : firstError(stats) };
}

/** Pure: AlpacaEval CSV -> length-controlled winrates keyed by the raw model name (lower-case). */
export function parseAlpacaCsv(text: string): Record<string, AlpacaLcEntry> {
  const out: Record<string, AlpacaLcEntry> = {};
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return out;
  const header = lines[0].split(",").map((c) => c.trim());
  const lcCol = header.indexOf("length_controlled_winrate");
  const winrateCol = header.indexOf("win_rate");
  const nTotalCol = header.indexOf("n_total");
  if (lcCol < 0) return out;
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const rawKey = (cols[0] ?? "").trim().toLowerCase();
    if (!rawKey || cols.length <= lcCol) continue;
    const lc = Number(cols[lcCol]?.trim());
    if (!Number.isFinite(lc) || lc <= 0) continue;
    const wr = winrateCol >= 0 ? Number(cols[winrateCol]) / 100 : lc / 100;
    const n = nTotalCol >= 0 ? Number(cols[nTotalCol]) || 0 : 0;
    out[rawKey] = {
      winrate: Math.round(wr * 10000) / 10000,
      lc_winrate: Math.round((lc / 100) * 10000) / 10000,
      n,
    };
  }
  return out;
}

export async function fetchAlpaca(): Promise<SourceResult<Record<string, AlpacaLcEntry>>> {
  const t0 = performance.now();
  const stat = (o: Partial<FetchStat> = {}): FetchStat => ({
    name: "alpaca_lc", url: ALPACA_LC_URL, fetched_at: new Date().toISOString(),
    duration_ms: Math.round(performance.now() - t0), bytes: 0, sha256: "", ok: false, ...o,
  });
  try {
    const res = await fetch(ALPACA_LC_URL, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) { const s = stat({ error: `HTTP ${res.status}` }); return { ok: false, records: {}, error: firstError([s]), stats: [s] }; }
    const text = await res.text();
    const records = parseAlpacaCsv(text);
    const ok = Object.keys(records).length > 0;
    const s = stat({ bytes: text.length, sha256: sha256(text), ok, ...(ok ? {} : { error: "no rows" }) });
    return { ok, records, error: ok ? undefined : "alpaca_lc: no rows", stats: [s] };
  } catch (e) {
    const s = stat({ error: String(e) });
    return { ok: false, records: {}, error: firstError([s]), stats: [s] };
  }
}
