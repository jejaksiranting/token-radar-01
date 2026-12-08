/**
 * A deterministic quality gate for the token radar's generated board.
 *
 * The scorer checks the output shape. This audit checks the decisions that
 * produced that shape: snapshot eligibility, complete watchlist coverage,
 * stable ranking, reproducible value estimates, and usable farm plans.
 */

export interface AuditProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface AuditSnapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: AuditProtocol[];
  watchlist: string[];
}

export interface AuditModel {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export interface AuditRow extends AuditProtocol {
  rank: number;
  token_status: string;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number | null;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number;
  };
  farm_steps: string[];
}

export interface AuditRadar {
  as_of: string;
  source: string;
  floor_usd: number;
  model: AuditModel;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: AuditRow[];
  live: AuditRow[];
}

export interface AuditIssue {
  code: string;
  message: string;
  slug?: string;
}

export interface AuditReport {
  ok: boolean;
  issues: AuditIssue[];
  metrics: {
    snapshot_protocols: number;
    ranked_protocols: number;
    watchlist_protocols: number;
    watchlist_covered: number;
    live_protocols: number;
    categories: number;
    chains: number;
    plans_with_cost_and_time: number;
    minimum_plan_steps: number;
    maximum_plan_steps: number;
    board_fingerprint: string;
    top_value_usd: number;
    median_value_usd: number;
  };
}

const FORBIDDEN_CATEGORIES = new Set([
  'bridge',
  'canonical bridge',
  'liquid staking',
  'liquid restaking',
  'restaked btc',
  'cex',
]);

const EXCHANGE_PREFIXES = [
  'binance',
  'coinbase',
  'bybit',
  'kraken',
  'bitget',
  'okx',
  'bitfinex',
  'gemini',
];

const VERSION_SUFFIX = /\s(?:v\d+(?:\.\d+)?|\d+\.\d+)$/i;
const WRAPPED_OR_STAKED = /\b(?:wrapped|staked|staking)\b/i;
const CLAIM_PROMISE = /\b(?:guaranteed\s+airdrop|airdrop\s+is\s+guaranteed|will\s+receive\s+tokens)\b/i;

function issue(
  issues: AuditIssue[],
  code: string,
  message: string,
  slug?: string,
): void {
  issues.push(slug === undefined ? { code, message } : { code, message, slug });
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function cleanText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isExchangeProduct(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return EXCHANGE_PREFIXES.some((exchange) => lower.startsWith(exchange));
}

function isVersioned(name: string): boolean {
  return VERSION_SUFFIX.test(name.trim());
}

function isWrappedOrStaked(name: string): boolean {
  return WRAPPED_OR_STAKED.test(name);
}

function hasForbiddenCategory(category: string | null): boolean {
  return category !== null && FORBIDDEN_CATEGORIES.has(category.trim().toLowerCase());
}

function hasNoRecordedToken(protocol: AuditProtocol): boolean {
  return protocol.gecko_id === null && protocol.symbol === null;
}

function isEligible(protocol: AuditProtocol): boolean {
  return (
    finitePositive(protocol.tvl_usd) &&
    hasNoRecordedToken(protocol) &&
    !isVersioned(protocol.name) &&
    !isWrappedOrStaked(protocol.name) &&
    !isExchangeProduct(protocol.name) &&
    !hasForbiddenCategory(protocol.category)
  );
}

function snapshotIndex(snapshot: AuditSnapshot): Map<string, AuditProtocol> {
  const index = new Map<string, AuditProtocol>();
  for (const protocol of snapshot.protocols) {
    if (!index.has(protocol.slug)) index.set(protocol.slug, protocol);
  }
  return index;
}

function validateSnapshot(snapshot: AuditSnapshot, issues: AuditIssue[]): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(snapshot.as_of)) {
    issue(issues, 'snapshot_date', 'The snapshot date must be an ISO calendar day.');
  }

  const day = Date.parse(snapshot.as_of + 'T00:00:00.000Z');
  if (!Number.isFinite(day)) {
    issue(issues, 'snapshot_date', 'The snapshot date does not parse as UTC.');
  }

  if (!cleanText(snapshot.source)) {
    issue(issues, 'snapshot_source', 'The snapshot must name its source.');
  }

  if (!finitePositive(snapshot.floor_usd)) {
    issue(issues, 'snapshot_floor', 'The watchlist floor must be a positive USD amount.');
  }

  if (snapshot.protocols.length === 0) {
    issue(issues, 'snapshot_empty', 'The protocol snapshot is empty.');
  }

  const seen = new Set<string>();
  for (const protocol of snapshot.protocols) {
    if (!cleanText(protocol.slug)) {
      issue(issues, 'snapshot_slug', 'A snapshot row has no stable slug.');
      continue;
    }

    if (seen.has(protocol.slug)) {
      issue(issues, 'snapshot_duplicate', 'The snapshot repeats a protocol slug.', protocol.slug);
    }
    seen.add(protocol.slug);

    if (!cleanText(protocol.name)) {
      issue(issues, 'snapshot_name', 'A snapshot protocol has no display name.', protocol.slug);
    }

    if (!Array.isArray(protocol.chains)) {
      issue(issues, 'snapshot_chains', 'A protocol chain list must be an array.', protocol.slug);
    }

    if (!finitePositive(protocol.tvl_usd)) {
      issue(issues, 'snapshot_tvl', 'A protocol TVL must be a positive finite number.', protocol.slug);
    }

    if (protocol.change_7d !== null && !Number.isFinite(protocol.change_7d)) {
      issue(issues, 'snapshot_growth', 'Seven-day growth must be finite or null.', protocol.slug);
    }
  }

  const watchlistSeen = new Set<string>();
  for (const slug of snapshot.watchlist) {
    if (watchlistSeen.has(slug)) {
      issue(issues, 'watchlist_duplicate', 'The watchlist repeats a protocol slug.', slug);
    }
    watchlistSeen.add(slug);
    if (!seen.has(slug)) {
      issue(issues, 'watchlist_missing_source', 'A watchlist slug is absent from the snapshot.', slug);
    }
  }
}

function validateRadarHeader(
  snapshot: AuditSnapshot,
  radar: AuditRadar,
  issues: AuditIssue[],
): void {
  if (radar.as_of !== snapshot.as_of) {
    issue(issues, 'radar_date', 'The dashboard payload date differs from its input snapshot.');
  }

  if (radar.source !== snapshot.source) {
    issue(issues, 'radar_source', 'The dashboard payload source differs from its input snapshot.');
  }

  if (radar.floor_usd !== snapshot.floor_usd) {
    issue(issues, 'radar_floor', 'The dashboard payload floor differs from its input snapshot.');
  }

  if (radar.watchlist_size !== snapshot.watchlist.length) {
    issue(issues, 'watchlist_count', 'The dashboard watchlist count is stale.');
  }

  if (radar.board_size !== radar.rows.length) {
    issue(issues, 'board_count', 'The board size does not match the ranked row count.');
  }

  if (radar.live_size !== radar.live.length) {
    issue(issues, 'live_count', 'The live-token count does not match its row count.');
  }

  if (radar.early_size + radar.watchlist_size !== radar.board_size) {
    issue(
      issues,
      'partition_count',
      'Watchlist and below-floor counts do not account for the entire pre-token board.',
    );
  }

  if (radar.model_version !== 'radar-1') {
    issue(issues, 'model_version', 'The dashboard must name its implied-value model version.');
  }

  const model = radar.model;
  const modelFields: Array<[keyof AuditModel, number]> = [
    ['base_multiple', model.base_multiple],
    ['growth_weight', model.growth_weight],
    ['growth_floor', model.growth_floor],
    ['growth_cap', model.growth_cap],
    ['maturity_floor', model.maturity_floor],
    ['maturity_range', model.maturity_range],
    ['maturity_days', model.maturity_days],
    ['unknown_age_days', model.unknown_age_days],
  ];

  for (const [name, value] of modelFields) {
    if (!Number.isFinite(value)) {
      issue(issues, 'model_parameter', 'Model parameter ' + name + ' is not finite.');
    }
  }

  if (model.base_multiple <= 0 || model.base_multiple > 1) {
    issue(issues, 'model_base', 'The base implied-value multiple must sit between 0 and 1.');
  }

  if (model.growth_floor > model.growth_cap) {
    issue(issues, 'model_growth_bounds', 'The growth clamp floor exceeds its cap.');
  }

  if (model.maturity_days <= 0) {
    issue(issues, 'model_maturity_period', 'The maturity period must be greater than zero.');
  }

  if (model.maturity_floor < 0 || model.maturity_range < 0) {
    issue(issues, 'model_maturity_scale', 'Maturity multipliers cannot be negative.');
  }
}

function validateCandidate(
  row: AuditRow,
  source: AuditProtocol | undefined,
  issues: AuditIssue[],
): void {
  if (!source) {
    issue(issues, 'unknown_candidate', 'A ranked protocol is absent from the snapshot.', row.slug);
    return;
  }

  if (!isEligible(source)) {
    issue(
      issues,
      'ineligible_candidate',
      'A ranked protocol has a token, version suffix, exchange, bridge, wrapper, or staking marker.',
      row.slug,
    );
  }

  if (row.name !== source.name) {
    issue(issues, 'name_mismatch', 'The board changed the protocol display name.', row.slug);
  }

  if (row.tvl_usd !== source.tvl_usd) {
    issue(issues, 'tvl_mismatch', 'The board TVL differs from the sealed snapshot.', row.slug);
  }

  if (row.category !== source.category) {
    issue(issues, 'category_mismatch', 'The board category differs from the sealed snapshot.', row.slug);
  }

  if (JSON.stringify(row.chains) !== JSON.stringify(source.chains)) {
    issue(issues, 'chains_mismatch', 'The board chain list differs from the sealed snapshot.', row.slug);
  }

  if (row.change_7d !== source.change_7d) {
    issue(issues, 'growth_mismatch', 'Seven-day growth differs from the sealed snapshot.', row.slug);
  }

  if (row.gecko_id !== source.gecko_id || row.symbol !== source.symbol) {
    issue(issues, 'token_mismatch', 'Token evidence differs from the sealed snapshot.', row.slug);
  }

  if (row.token_status !== 'pre-token') {
    issue(issues, 'token_label', 'A ranked row is not labelled pre-token.', row.slug);
  }

  if (!finitePositive(row.implied_value_usd)) {
    issue(issues, 'invalid_value', 'The implied value must be a positive finite number.', row.slug);
  }

  if (!Number.isInteger(row.rank) || row.rank < 1) {
    issue(issues, 'invalid_rank', 'A board rank must be a positive integer.', row.slug);
  }

  if (row.age_days !== null && (!Number.isInteger(row.age_days) || row.age_days < 0)) {
    issue(issues, 'invalid_age', 'Protocol age must be a non-negative whole day count.', row.slug);
  }
}

function daysBetween(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(listedAt + 'T00:00:00.000Z');
  const end = Date.parse(asOf + 'T00:00:00.000Z');
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - start) / 86_400_000));
}

function expectedMultipliers(
  row: AuditRow,
  model: AuditModel,
): { growth: number; maturity: number } {
  const rawGrowth = row.change_7d ?? 0;
  const clippedGrowth = Math.max(model.growth_floor, Math.min(model.growth_cap, rawGrowth));
  const growth = 1 + (clippedGrowth / 100) * model.growth_weight;
  const boundedAge = Math.min(row.age_days ?? model.unknown_age_days, model.maturity_days);
  const maturity = model.maturity_floor + (boundedAge / model.maturity_days) * model.maturity_range;
  return {
    growth: Math.round(growth * 10_000) / 10_000,
    maturity: Math.round(maturity * 10_000) / 10_000,
  };
}

function validateModelMath(row: AuditRow, radar: AuditRadar, issues: AuditIssue[]): void {
  const model = radar.model;
  const expectedAge = daysBetween(radar.as_of, row.listed_at);
  if (expectedAge !== null && row.age_days !== expectedAge) {
    issue(issues, 'age_math', 'Age in days does not match the snapshot date.', row.slug);
  }

  if (expectedAge === null && row.age_days !== null) {
    issue(issues, 'unknown_age', 'An unknown listing date must remain unknown in the row.', row.slug);
  }

  const multipliers = expectedMultipliers(row, model);
  if (Math.abs(row.model.growth_multiplier - multipliers.growth) > 0.00011) {
    issue(issues, 'growth_multiplier', 'The displayed growth multiplier cannot be reproduced.', row.slug);
  }

  if (Math.abs(row.model.maturity_multiplier - multipliers.maturity) > 0.00011) {
    issue(issues, 'maturity_multiplier', 'The displayed maturity multiplier cannot be reproduced.', row.slug);
  }

  const expectedValue = Math.round(
    row.tvl_usd * model.base_multiple * multipliers.growth * multipliers.maturity,
  );
  const roundingAllowance = Math.max(2, Math.ceil(row.tvl_usd * 0.00002));
  if (Math.abs(row.implied_value_usd - expectedValue) > roundingAllowance) {
    issue(issues, 'value_math', 'Implied value does not match the published formula.', row.slug);
  }

  if (row.model.base_multiple !== model.base_multiple) {
    issue(issues, 'row_base_multiple', 'The row base multiple differs from the model panel.', row.slug);
  }

  const displayedGrowth = Math.max(
    model.growth_floor,
    Math.min(model.growth_cap, row.change_7d ?? 0),
  );
  if (row.model.growth_pct !== displayedGrowth) {
    issue(issues, 'row_growth_input', 'The row model does not show its source growth input.', row.slug);
  }

  if (row.model.age_days !== row.age_days) {
    issue(issues, 'row_age_input', 'The row model does not show its source age input.', row.slug);
  }
}

function validateFarmPlan(row: AuditRow, issues: AuditIssue[]): boolean {
  if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 5) {
    issue(issues, 'farm_steps', 'A farm plan needs at least five practical steps.', row.slug);
    return false;
  }

  let complete = true;
  for (let i = 0; i < row.farm_steps.length; i++) {
    const step = row.farm_steps[i]!;
    const label = 'Farm step ' + (i + 1);

    if (!cleanText(step)) {
      issue(issues, 'farm_step_empty', label + ' is empty.', row.slug);
      complete = false;
      continue;
    }

    if (!/\bCost:\s*\S/i.test(step)) {
      issue(issues, 'farm_cost', label + ' must make its cost explicit.', row.slug);
      complete = false;
    }

    if (!/\bTime:\s*\S/i.test(step)) {
      issue(issues, 'farm_time', label + ' must make its time commitment explicit.', row.slug);
      complete = false;
    }

    if (CLAIM_PROMISE.test(step)) {
      issue(issues, 'farm_promise', label + ' must not promise a future token or airdrop.', row.slug);
    }

    if (/\b(?:send|share|enter)\s+(?:your\s+)?(?:seed phrase|recovery phrase|private key)\b/i.test(step)) {
      issue(issues, 'farm_secret', label + ' must never ask for wallet secrets.', row.slug);
    }

    if (
      /\bpay\s+(?:a\s+)?claim fee\b/i.test(step) &&
      !/\bnever pay\s+(?:a\s+)?claim fee\b/i.test(step)
    ) {
      issue(issues, 'farm_claim_fee', label + ' must not tell a reader to pay a claim fee.', row.slug);
    }

    if (step.length > 360) {
      issue(issues, 'farm_step_length', label + ' is too long to scan quickly.', row.slug);
    }
  }

  return complete;
}

function validateBoardOrder(rows: AuditRow[], issues: AuditIssue[]): void {
  const slugs = new Set<string>();
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!;
    if (row.rank !== index + 1) {
      issue(issues, 'rank_sequence', 'Board ranks must be contiguous and one-based.', row.slug);
    }

    if (slugs.has(row.slug)) {
      issue(issues, 'rank_duplicate', 'The ranked board repeats a protocol.', row.slug);
    }
    slugs.add(row.slug);

    const next = rows[index + 1];
    if (next && row.implied_value_usd < next.implied_value_usd) {
      issue(issues, 'rank_order', 'The board is not sorted by implied value from high to low.', row.slug);
    }
  }
}

function validateLivePartition(
  rows: AuditRow[],
  live: AuditRow[],
  index: Map<string, AuditProtocol>,
  issues: AuditIssue[],
): void {
  const ranked = new Set(rows.map((row) => row.slug));
  const liveSlugs = new Set<string>();

  for (const row of live) {
    if (liveSlugs.has(row.slug)) {
      issue(issues, 'live_duplicate', 'The live-token panel repeats a protocol.', row.slug);
    }
    liveSlugs.add(row.slug);

    if (ranked.has(row.slug)) {
      issue(issues, 'partition_overlap', 'A protocol appears in both pre-token and live panels.', row.slug);
    }

    const source = index.get(row.slug);
    if (!source) {
      issue(issues, 'unknown_live', 'A live-token row is absent from the snapshot.', row.slug);
      continue;
    }

    if (hasNoRecordedToken(source)) {
      issue(issues, 'live_without_token', 'A live-token row has no token recorded in the snapshot.', row.slug);
    }

  }
}

function collectDistribution(rows: AuditRow[]): {
  categories: Set<string>;
  chains: Set<string>;
  values: number[];
} {
  const categories = new Set<string>();
  const chains = new Set<string>();
  const values: number[] = [];

  for (const row of rows) {
    categories.add(row.category ?? 'Other');
    for (const chain of row.chains) {
      if (cleanText(chain)) chains.add(chain);
    }
    if (Number.isFinite(row.implied_value_usd)) values.push(row.implied_value_usd);
  }

  return { categories, chains, values };
}

function median(numbers: number[]): number {
  if (numbers.length === 0) return 0;
  const ordered = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  if (ordered.length % 2 === 1) return ordered[middle]!;
  return Math.round((ordered[middle - 1]! + ordered[middle]!) / 2);
}

function fingerprint(rows: AuditRow[]): string {
  let hash = 0x811c9dc5;
  const canonical = rows
    .map((row) => row.rank + '|' + row.slug + '|' + row.implied_value_usd + '|' + row.farm_steps.join('|'))
    .join('\n');

  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}

function validateCoverage(
  snapshot: AuditSnapshot,
  rows: AuditRow[],
  issues: AuditIssue[],
): number {
  const ranked = new Set(rows.map((row) => row.slug));
  let covered = 0;

  for (const slug of snapshot.watchlist) {
    if (!ranked.has(slug)) {
      issue(issues, 'watchlist_uncovered', 'A required watchlist protocol is not ranked.', slug);
    } else {
      covered++;
    }
  }

  if (rows.length < 100) {
    issue(issues, 'board_too_small', 'The board needs at least 100 ranked pre-token protocols.');
  }

  if (rows.length === 0) {
    issue(issues, 'board_empty', 'The ranked board has no rows.');
  }

  return covered;
}

function validateRecommendations(rows: AuditRow[], issues: AuditIssue[]): number {
  let completePlans = 0;

  for (const row of rows) {
    if (validateFarmPlan(row, issues)) completePlans++;
  }

  return completePlans;
}

/**
 * Verify the generated radar against the sealed input before any files are
 * written. Issues are stable and carry a slug where a reader can inspect one.
 */
export function auditRadar(
  snapshot: AuditSnapshot,
  board: AuditRow[],
  radar: AuditRadar,
): AuditReport {
  const issues: AuditIssue[] = [];
  const index = snapshotIndex(snapshot);

  validateSnapshot(snapshot, issues);
  validateRadarHeader(snapshot, radar, issues);
  validateBoardOrder(board, issues);

  for (const row of board) {
    validateCandidate(row, index.get(row.slug), issues);
    validateModelMath(row, radar, issues);
  }

  validateLivePartition(board, radar.live, index, issues);
  const watchlistCovered = validateCoverage(snapshot, board, issues);
  const completePlans = validateRecommendations(board, issues);
  const distribution = collectDistribution(board);

  if (distribution.categories.size < 3) {
    issue(issues, 'category_diversity', 'The board should cover at least three protocol categories.');
  }

  if (distribution.chains.size < 3) {
    issue(issues, 'chain_diversity', 'The board should cover at least three supported chains.');
  }

  return {
    ok: issues.length === 0,
    issues,
    metrics: {
      snapshot_protocols: snapshot.protocols.length,
      ranked_protocols: board.length,
      watchlist_protocols: snapshot.watchlist.length,
      watchlist_covered: watchlistCovered,
      live_protocols: radar.live.length,
      categories: distribution.categories.size,
      chains: distribution.chains.size,
      plans_with_cost_and_time: completePlans,
      minimum_plan_steps: board.length === 0 ? 0 : Math.min(...board.map((row) => row.farm_steps.length)),
      maximum_plan_steps: board.length === 0 ? 0 : Math.max(...board.map((row) => row.farm_steps.length)),
      board_fingerprint: fingerprint(board),
      top_value_usd: board[0]?.implied_value_usd ?? 0,
      median_value_usd: median(distribution.values),
    },
  };
}
