export interface Protocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

interface Multipliers {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export interface BoardRecord {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

interface RadarRecord {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
}

interface MarketRecord {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

interface RadarPayload {
  as_of: string;
  source: string;
  floor_usd: number;
  model: Multipliers;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRecord[];
  live: MarketRecord[];
}

const parameters: Multipliers = {
  base_multiple: 0.25,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

const versionTail = /\s(?:v?\d+(?:\.\d+)?)$/i;
const exchangeStart = /^(?:binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)(?:\s|$)/i;
const productName = /\b(?:wrapped|staked|staking)\b/i;
const rejectedCategories = new Set(['cex', 'bridge', 'canonical bridge', 'liquid staking', 'liquid restaking', 'restaked btc']);
const maximumEarlyRecords = 160;
const marketPreviewSize = 24;
const day = 86_400_000;

export class SnapshotProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotProblem';
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function readProtocol(value: unknown, index: number): Protocol {
  if (!object(value)) throw new SnapshotProblem(`protocol ${index} is not an object`);
  if (typeof value.slug !== 'string' || !value.slug || typeof value.name !== 'string' || !value.name) {
    throw new SnapshotProblem(`protocol ${index} is missing its name or slug`);
  }
  if (typeof value.tvl_usd !== 'number' || !Number.isFinite(value.tvl_usd)) {
    throw new SnapshotProblem(`protocol ${value.slug} has no finite TVL`);
  }
  const chains = Array.isArray(value.chains) ? value.chains.filter((entry): entry is string => typeof entry === 'string') : [];
  return {
    slug: value.slug,
    name: value.name,
    category: optionalText(value.category),
    chains,
    tvl_usd: value.tvl_usd,
    change_7d: optionalNumber(value.change_7d),
    mcap_usd: optionalNumber(value.mcap_usd),
    listed_at: optionalText(value.listed_at),
    gecko_id: optionalText(value.gecko_id),
    symbol: optionalText(value.symbol),
  };
}

export function parseSnapshot(text: string): Snapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SnapshotProblem('snapshot is not valid JSON');
  }
  if (!object(parsed)) throw new SnapshotProblem('snapshot root must be an object');
  if (typeof parsed.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(parsed.as_of)) {
    throw new SnapshotProblem('snapshot as_of must be a UTC date');
  }
  if (typeof parsed.source !== 'string') throw new SnapshotProblem('snapshot source is missing');
  if (typeof parsed.floor_usd !== 'number' || !Number.isSafeInteger(parsed.floor_usd) || parsed.floor_usd < 1) {
    throw new SnapshotProblem('snapshot floor_usd must be a positive whole number');
  }
  if (!Array.isArray(parsed.protocols)) throw new SnapshotProblem('snapshot protocols must be an array');
  if (!Array.isArray(parsed.watchlist) || parsed.watchlist.some((slug) => typeof slug !== 'string')) {
    throw new SnapshotProblem('snapshot watchlist must contain protocol slugs');
  }
  return {
    as_of: parsed.as_of,
    source: parsed.source,
    floor_usd: parsed.floor_usd,
    protocols: parsed.protocols.map(readProtocol),
    watchlist: parsed.watchlist as string[],
  };
}

function hasNoToken(record: Protocol): boolean {
  return record.mcap_usd === null && record.gecko_id === null && record.symbol === null;
}

function canRankEarly(record: Protocol): boolean {
  const category = (record.category ?? '').toLowerCase();
  return hasNoToken(record)
    && !rejectedCategories.has(category)
    && !versionTail.test(record.name)
    && !exchangeStart.test(record.name)
    && !productName.test(record.name);
}

export function ageInDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - start) / day));
}

function estimate(record: Protocol, asOf: string) {
  const age = ageInDays(asOf, record.listed_at);
  const growth = Math.min(parameters.growth_cap, Math.max(parameters.growth_floor, record.change_7d ?? 0));
  const ageValue = age ?? parameters.unknown_age_days;
  const growthMultiplier = 1 + growth / 100 * parameters.growth_weight;
  const maturityMultiplier = parameters.maturity_floor
    + Math.min(Math.max(ageValue, 0), parameters.maturity_days) / parameters.maturity_days * parameters.maturity_range;
  const dollars = Math.max(1, Math.round(record.tvl_usd * parameters.base_multiple * growthMultiplier * maturityMultiplier));
  return { age, growth, growthMultiplier, maturityMultiplier, dollars };
}

function chooseChain(record: Protocol): string {
  return record.chains[0] ?? 'its main chain';
}

function compareSlugs(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function budgetFor(record: Protocol): number {
  if (record.tvl_usd >= 5_000_000_000) return 250;
  if (record.tvl_usd >= 1_000_000_000) return 150;
  if (record.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function durationFor(age: number | null): number {
  if (age === null || age >= 365) return 30;
  if (age >= 180) return 45;
  return 60;
}

function suggestedAction(record: Protocol, dollars: number): string {
  const category = (record.category ?? '').toLowerCase();
  const chain = chooseChain(record);
  const label = record.name;
  if (category.includes('lend') || category.includes('cdp') || category.includes('collateral')) {
    return `Supply $${dollars} of USDC to ${label} on ${chain}, then keep the position open.`;
  }
  if (category.includes('dex') || category.includes('yield')) {
    return `Add $${dollars} of liquidity to a main ${label} pool on ${chain} and retain the LP position.`;
  }
  if (category.includes('bridge')) {
    return `Bridge $${dollars} of USDC through ${label} to ${chain}, then use it in the destination app.`;
  }
  if (category.includes('perpetual') || category.includes('derivative')) {
    return `Deposit $${dollars} of USDC as ${label} margin on ${chain} and open a small hedge.`;
  }
  if (category.includes('prediction')) {
    return `Fund ${label} with $${dollars} on ${chain} and take one small position in a live market.`;
  }
  if (category.includes('curator') || category.includes('allocator')) {
    return `Deposit $${dollars} into a ${label} vault on ${chain} and keep the vault shares.`;
  }
  if (category.includes('stable')) {
    return `Mint or deposit $${dollars} of the stable asset through ${label} on ${chain}.`;
  }
  if (category.includes('rwa')) {
    return `Acquire $${dollars} of ${label}'s yield asset on ${chain} and retain the position.`;
  }
  if (category.includes('insurance')) {
    return `Buy $${dollars} of cover through ${label} on ${chain} and keep the policy active.`;
  }
  return `Deposit $${dollars} of USDC into ${label} on ${chain} and keep the position open.`;
}

function farmPlan(record: Protocol, age: number | null): string[] {
  const dollars = budgetFor(record);
  const days = durationFor(age);
  const setupFee = dollars >= 150 ? 8 : 4;
  const actions = [
    {
      action: 'Use a fresh wallet with only the funds you intend to farm; keep its recovery phrase offline.',
      cost: 'under $3 of network fees',
      time: '5 minutes',
    },
    {
      action: suggestedAction(record, dollars),
      cost: `$${dollars} of capital plus about $${setupFee} in network fees`,
      time: '15 minutes to set up',
    },
    {
      action: `Return once a week to make one useful ${record.name} action, such as a deposit, swap or vote.`,
      cost: 'about $2 of fees each week',
      time: '10 minutes each week',
    },
    {
      action: `Keep the position open for ${days} days and check the protocol's official activity page weekly.`,
      cost: `the $${dollars} position remains at risk`,
      time: `${days} days`,
    },
    {
      action: 'Check the protocol website for points or rewards; use only a claim link published by the protocol.',
      cost: 'no charge to check; never pay a claim fee',
      time: '10 minutes',
    },
    {
      action: 'Log the wallet, dates and transactions, then unwind only after checking withdrawal and bridge fees.',
      cost: 'record keeping only, then exit fees if any',
      time: '5 minutes plus settlement time',
    },
  ];
  return actions.map((step) => `${step.action} Cost: ${step.cost}. Time: ${step.time}.`);
}

function boardRow(record: Protocol, rank: number, asOf: string): BoardRecord {
  const score = estimate(record, asOf);
  return {
    rank,
    slug: record.slug,
    name: record.name,
    category: record.category,
    chains: record.chains,
    tvl_usd: record.tvl_usd,
    change_7d: record.change_7d,
    mcap_usd: record.mcap_usd,
    listed_at: record.listed_at,
    gecko_id: record.gecko_id,
    symbol: record.symbol,
    token_status: 'pre-token',
    age_days: score.age,
    implied_value_usd: score.dollars,
    model: {
      base_multiple: parameters.base_multiple,
      growth_pct: score.growth,
      growth_multiplier: Math.round(score.growthMultiplier * 10_000) / 10_000,
      maturity_multiplier: Math.round(score.maturityMultiplier * 10_000) / 10_000,
      age_days: score.age,
    },
    farm_steps: farmPlan(record, score.age),
  };
}

function marketRecords(records: Protocol[]): MarketRecord[] {
  return records
    .filter((record) => !hasNoToken(record) && record.category !== 'CEX')
    .sort((left, right) => (right.mcap_usd ?? 0) - (left.mcap_usd ?? 0) || right.tvl_usd - left.tvl_usd)
    .slice(0, marketPreviewSize)
    .map((record) => ({
      slug: record.slug,
      name: record.name,
      category: record.category,
      chains: record.chains,
      tvl_usd: record.tvl_usd,
      mcap_usd: record.mcap_usd,
      change_7d: record.change_7d,
    }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRecord[]; radar: RadarPayload } {
  const records = new Map(snapshot.protocols.map((record) => [record.slug, record]));
  const selected = new Map<string, Protocol>();
  for (const slug of snapshot.watchlist) {
    const record = records.get(slug);
    if (record) selected.set(slug, record);
  }

  const early = snapshot.protocols
    .filter((record) => !selected.has(record.slug) && record.tvl_usd < snapshot.floor_usd && canRankEarly(record))
    .sort((left, right) => right.tvl_usd - left.tvl_usd || compareSlugs(left.slug, right.slug))
    .slice(0, maximumEarlyRecords);
  for (const record of early) selected.set(record.slug, record);

  const sorted = [...selected.values()]
    .map((record) => ({ record, score: estimate(record, snapshot.as_of) }))
    .sort((left, right) => right.score.dollars - left.score.dollars || compareSlugs(left.record.slug, right.record.slug))
    .map((entry, index) => boardRow(entry.record, index + 1, snapshot.as_of));
  const earlyCount = sorted.filter((record) => !snapshot.watchlist.includes(record.slug)).length;
  const live = marketRecords(snapshot.protocols);
  const radarRows: RadarRecord[] = sorted.map((record) => ({
    rank: record.rank,
    slug: record.slug,
    name: record.name,
    category: record.category,
    chains: record.chains,
    tvl_usd: record.tvl_usd,
    change_7d: record.change_7d,
    mcap_usd: record.mcap_usd,
    listed_at: record.listed_at,
    age_days: record.age_days,
    implied_value_usd: record.implied_value_usd,
    growth_multiplier: record.model.growth_multiplier,
    maturity_multiplier: record.model.maturity_multiplier,
    farm_steps: record.farm_steps,
  }));
  return {
    board: sorted,
    radar: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      model: parameters,
      model_version: 'radar-1',
      watchlist_size: snapshot.watchlist.length,
      board_size: sorted.length,
      early_size: earlyCount,
      live_size: live.length,
      rows: radarRows,
      live,
    },
  };
}

export function boardIssue(board: BoardRecord[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4_000) return `board has ${board.length} rows; it needs 100 to 4,000`;
  const identifiers = new Set(board.map((row) => row.slug));
  const absent = snapshot.watchlist.filter((slug) => !identifiers.has(slug));
  if (absent.length) return `board misses watchlist rows: ${absent.slice(0, 5).join(', ')}`;
  const ranks = new Set(board.map((row) => row.rank));
  if (ranks.size !== board.length || board.some((row, index) => row.rank !== index + 1)) return 'board ranks are not a unique sequence starting at one';
  if (new Set(board.map((row) => row.slug)).size !== board.length) return 'board repeats a protocol slug';
  for (let index = 1; index < board.length; index++) {
    if (board[index]!.implied_value_usd > board[index - 1]!.implied_value_usd) return `rank ${index + 1} has a higher value than rank ${index}`;
  }
  for (const row of board) {
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > 100_000_000_000_000) {
      return `${row.slug} has an invalid implied value`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug} has an invalid farm plan length`;
    if (row.farm_steps.some((step) => step.trim().length < 20 || step.trim().length > 600)) return `${row.slug} has an invalid farm plan step`;
  }
  return null;
}
