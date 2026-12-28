/**
 * build-types.ts — Shared types for the build pipeline.
 *
 * Extracted from build.ts so checks.ts and diff.ts can reference the
 * ModelEntry shape without creating an import cycle.
 */

export interface AlpacaLcEntry {
  winrate: number;
  lc_winrate: number;
  n: number;
}

export interface RouterAIModelEntry {
  id: string;
  name?: string;
  description?: string;
  context_length?: number;
  input_rub_per_token: number;
  output_rub_per_token: number;
  input_usd_per_1m: number;
  output_usd_per_1m: number;
  supports_vision: boolean;
  supports_tools: boolean;
  supports_structured_output: boolean;
  reasoning: boolean;
}

interface ArenaVariant {
  model_name: string;
  effort: string | null;
  rank: number;
  date: string;
}
interface AgentValue {
  score: number;
  cost_per_task_usd: number | null;
  output_tokens_per_task: number | null;
}
export interface AgentRating extends AgentValue, Omit<ArenaVariant, "model_name"> {
  of: number;
  source_url: string;
  variants: (ArenaVariant & AgentValue & { score_ci_lower: number; score_ci_upper: number; session_count: number })[];
}

export interface ModelEntry {
  canonical_id: string;
  display_name?: string;
  vendor?: string;
  /** Base metadata copied from models.dev, kept separate from supplements. */
  models_dev?: {
    provider_id: string;
    provider_name?: string;
    provider_api?: string;
    provider_doc?: string;
    model: Record<string, unknown>;
  };
  arena_agent?: AgentRating;
  arena_webdev?: ModelEntry["arena"];
  arena?: {
    effort?: string | null;
    variants?: (ArenaVariant & { leaderboard: string; elo: number; rating_lower: number; rating_upper: number; votes: number; license: string })[];
    elo: number;
    score: number;
    rank: number;
    leaderboard: string;
    ci: number;
    votes: number;
    confidence: string;
    license: string;
    sources: string[];
    last_updated?: string;
    fetched_at?: string;
  };
  alpaca_lc?: AlpacaLcEntry;
  routerai?: RouterAIModelEntry;
  hle?: {
    score: number;
    raw_score: number;
    date?: string;
    calibration_error?: number | null;
    provider?: string;
  };
  swebench_pro?: { score: number; raw_score: number; date?: string };
  swe_bench_verified?: { score: number; raw_score: number; date?: string };
  swe_bench_lite?: { score: number; raw_score: number; date?: string };
  swe_bench_multilingual?: { score: number; raw_score: number; date?: string };
  aider_polyglot?: {
    score: number; raw_score: number; pass_rate_1?: number; test_cases?: number;
    edit_format?: string; command?: string; date?: string; source_url: string;
    variants: Array<Record<string, unknown>>; aggregation: "max_pass_rate_2";
  };
  livebench?: {
    score: number; raw_score: number; coding_score: number; long_agentic_score?: number;
    scores: Record<string, number>; release: string; source_url: string; categories_url: string;
  };
  terminal_bench?: {
    score: number; raw_score: number; dataset: string; dataset_version: string;
    agent: string; reasoning_effort: string; rows: Array<Record<string, unknown>>;
    aggregation: "max_accuracy"; release: string; source_url: string;
  };
  benchmark_sources: string[];
}

/** One model's primary coding benchmark result for coding-benchmarks.json. */
interface BenchmarkSelection {
  /** Stable machine-readable source key (for example, swebench_pro). */
  source: string;
  /** Human-readable benchmark name (for example, SWE-bench Pro). */
  benchmark: string;
  /** Alias retained for consumers that use an explicit *_name field. */
  benchmark_name: string;
  /** Score normalized to the [0, 1] scale used by supplement.json. */
  normalized_score: number;
  /** Short alias for consumers that expect a generic score field. */
  score: number;
  /** Original score as published by the benchmark source (usually percent). */
  raw_score: number;
  source_url: string;
  date?: string;
}

export type CodingBenchmarkEntry = (BenchmarkSelection | { agent: AgentRating }) & {
  agent?: AgentRating;
  canonical_id: string;
  display_name: string;
  /** Every coding benchmark this model has, each on its own scale (never mixed). */
  benchmarks: Record<string, { score: number; raw_score: number; date?: string }>;
  /** Cross-benchmark standing; absent when no benchmark with enough models covers the model. */
  coding?: CodingStanding;
}

export interface CodingStanding {
  /** Mean of per-benchmark percentiles (0-100, one decimal) among models having that benchmark. */
  score: number;
  /** Benchmarks that went into `score`. */
  basis: string[];
  /** 1 = best; ties share a rank. */
  rank: number;
  /** Number of models ranked. */
  of: number;
}

export interface CodingCoverageRow {
  /** The model exists in supplement.json. */
  present: boolean;
  /** It has at least one coding benchmark score. */
  rated: boolean;
  scored: boolean;
  /** Id as spelled in supplement.json (when different from the key). */
  id?: string;
  /** Coding benchmarks it has. */
  benchmarks?: string[];
}

/** Agent scaffold row (not a model): listed apart, never ranked. */
export interface CodingScaffoldRow {
  canonical_id: string;
  display_name: string;
  benchmarks: Record<string, { score: number; raw_score: number; date?: string }>;
}

/** Compact manifest consumed by coding-model classifiers. */
export interface CodingBenchmarkManifest {
  schema_version: "1.2";
  generated_at: string;
  /** The artifact from which all records were derived. */
  source: "supplement.json";
  /** Preferred benchmark metric for classifiers and thresholding. */
  metric: "swebench_pro";
  /** Benchmarks that went into `coding.score`, in priority order. */
  metrics: string[];
  models: Record<string, CodingBenchmarkEntry>;
  /** Agent scaffolds mapped to a model name by the leaderboards; not ranked. */
  scaffolds: CodingScaffoldRow[];
  /** Current flagships: scored true|false, so a missing score reads as a data gap. */
  coverage: Record<string, CodingCoverageRow>;
  sources: Record<string, string>;
  provenance: {
    source_artifact: "supplement.json";
    source_sha256: string;
    source_generated_at?: string;
    source_git?: { commit: string | null; dirty: boolean; branch: string | null };
    source_fetches: Array<Record<string, unknown>>;
  };
}

export interface Unmatched {
  hle: Array<{ display_name: string; reason: string }>;
  swebench_pro: Array<{ display_name: string; reason: string }>;
  swe_bench_verified: Array<{ display_name: string; reason: string }>;
  swe_bench_lite: Array<{ display_name: string; reason: string }>;
  swe_bench_multilingual: Array<{ display_name: string; reason: string }>;
}
