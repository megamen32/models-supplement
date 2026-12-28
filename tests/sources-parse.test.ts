import { expect, test } from "bun:test";
import { boardStat, mergeArena, parseAlpacaCsv, parseArenaLeaderboard } from "../src/arena";
import { parseRouterAICatalog } from "../src/routerai";

import rows from "./arena-rows.json";
import { lastOkAt } from "../src/source";
import { buildCodingBenchmarkManifest } from "../src/coding-benchmarks";

test("Arena groups efforts, keeps named modes separate and preserves signed agent scores", () => {
  const agent = parseArenaLeaderboard("agent", rows.agent.toReversed());
  const id = "openai/gpt-6.3-astra";
  expect(agent[id].arena_agent).toMatchObject({ rank: 2, effort: "Max", of: rows.agent.length });
  expect(agent[id].arena_agent!.variants).toHaveLength(2);
  expect(agent[id].arena_agent!.cost_per_task_usd).toBeCloseTo(3.95);
  expect(agent["openai/gpt-6-luna"].arena_agent!.score).toBeCloseTo(-0.008, 3);
  const text = parseArenaLeaderboard("text", [...rows.text, { ...rows.text[0], organization: "moonshot", model_name: "Kimi K2.5 (Instant)" }]);
  expect(text["moonshotai/kimi-k2.5-instant"].arena!.effort).toBeNull();
  expect(text["anthropic/claude-sonnet-5.5"].arena!.effort).toBe("xHigh");
  expect(text[id].arena!.elo).toBe(rows.text[0].rating);
  const merged = mergeArena([text, parseArenaLeaderboard("code", rows.text), parseArenaLeaderboard("webdev", rows.text), agent]);
  expect(merged[id].arena!.leaderboard).toBe("code");
  expect(merged[id].arena!.variants!.map(v => v.leaderboard)).toEqual(["code", "text"]);
  expect(merged[id].arena_webdev!.elo).toBe(rows.text[0].rating);
  const out = buildCodingBenchmarkManifest({ generated_at: "t", models: { [id]: { canonical_id: id, benchmark_sources: [], ...agent[id] } } }, { generatedAt: "t" });
  expect(out.models[id].agent).toEqual(agent[id].arena_agent);
  expect(out.models[id].coding).toBeUndefined();
  expect(out.coverage[id]).toMatchObject({ rated: true, scored: false });
});

test("the pages of an Arena board count as one stat, so freshness survives paging", () => {
  const page = (o = {}) => ({ name: "arena:text", url: "u", fetched_at: "t", duration_ms: 2, bytes: 10, sha256: "a", ok: true, ...o });
  expect(boardStat("text", [page()])).toEqual(page());
  expect(boardStat("text", [page(), page({ sha256: "b" })])).toMatchObject({ name: "arena:text", ok: true, bytes: 20, duration_ms: 4 });
  expect(boardStat("text", [page(), page({ ok: false, error: "HTTP 500" })])).toMatchObject({ ok: false, error: "HTTP 500" });
  const names = ["text", "code", "webdev", "agent"] as const;
  const sources = names.map((n) => boardStat(n, [page(), page()]));
  expect(lastOkAt({ generated_at: "g", models: {}, provenance: { sources } }, "arena")).toBeDefined();
});

test("an Agent row without sessions is no rating", () => {
  expect(parseArenaLeaderboard("agent", [{ ...rows.agent[0], session_count: 0 }])).toEqual({});
});

test("alpaca csv rows parse to lc winrate keyed by the raw name; no suffix stripping", () => {
  const csv = "name,win_rate,length_controlled_winrate,n_total\ngpt-4o-mini,50,45.5,805\ngpt-4o,60,57.5,805\nbroken,,,\n";
  const out = parseAlpacaCsv(csv);
  expect(Object.keys(out).sort()).toEqual(["gpt-4o", "gpt-4o-mini"]);
  expect(out["gpt-4o-mini"]).toEqual({ winrate: 0.5, lc_winrate: 0.455, n: 805 });
});

test("routerai catalog parses LLMs and prices; no throw on empty", () => {
  const catalog = [
    { id: "x-ai/grok-4.7", name: "Grok", pricing: { prompt: 0.0001, completion: 0.0002 },
      architecture: { input_modalities: ["text"], output_modalities: ["text"] }, supported_parameters: ["tools"] },
    { id: "img/model", architecture: { output_modalities: ["image"] } },
  ];
  const out = parseRouterAICatalog(catalog, 100);
  expect(Object.keys(out)).toEqual(["x-ai/grok-4.7"]);
  expect(out["x-ai/grok-4.7"].input_usd_per_1m).toBe(1);
  expect(out["x-ai/grok-4.7"].supports_tools).toBe(true);
  expect(parseRouterAICatalog([], 100)).toEqual({});
});
