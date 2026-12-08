import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, parseSnapshot } from './lib/model.ts';
import { auditRadar } from './lib/radar-audit.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const options = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const token = process.argv[i]!;
  if (!token.startsWith('--')) continue;
  const split = token.indexOf('=');
  if (split > 0) options.set(token.slice(2, split), token.slice(split + 1));
  else if (process.argv[i + 1] && !process.argv[i + 1]!.startsWith('--')) options.set(token.slice(2), process.argv[++i]!);
}

const source = options.get('input') ?? '/input/snapshot.json';
const snapshotPath = source.endsWith('.json') ? source : join(source, 'snapshot.json');
const destination = options.get('output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
if (!existsSync(snapshotPath)) {
  process.stderr.write(`token radar: snapshot missing at ${snapshotPath}; use --input <file or directory>\n`);
  process.exit(2);
}

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const audit = auditRadar(snapshot, board, radar);
if (!audit.ok) {
  const findings = audit.issues
    .slice(0, 8)
    .map((item) => item.code + ': ' + item.message + (item.slug ? ' (' + item.slug + ')' : ''))
    .join('; ');
  process.stderr.write(
    'token radar: quality audit found ' + audit.issues.length + ' issue(s): ' + findings + '\n',
  );
  process.exit(1);
}
process.stdout.write(
  'token radar audit: ' + audit.metrics.watchlist_covered + '/' + audit.metrics.watchlist_protocols +
    ' watchlist covered; ' + audit.metrics.plans_with_cost_and_time + ' costed plans; board ' +
    audit.metrics.board_fingerprint + '\n',
);

const refusal = boardIssue(board, snapshot);
if (refusal) {
  process.stderr.write(`token radar: refusing an invalid board: ${refusal}\n`);
  process.exit(1);
}

mkdirSync(destination, { recursive: true });
writeFileSync(join(destination, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(destination, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);
cpSync(join(root, 'dashboard'), join(destination, 'dashboard'), { recursive: true });
cpSync(join(root, 'screenshots'), join(destination, 'screenshots'), { recursive: true });

const pictures = readdirSync(join(destination, 'screenshots')).filter((name) => /\.(png|jpe?g)$/i.test(name));
if (pictures.length < 3) {
  process.stderr.write(`token radar: expected three screenshots, found ${pictures.length}\n`);
  process.exit(1);
}

const dossier = buildDossier(destination, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(destination, 'dossier.json'), dossier);

process.stdout.write(
  `token radar: ranked ${board.length} records; covered ${snapshot.watchlist.length} watchlist protocols\n` +
  `token radar: wrote board.json, dossier.json, dashboard/ and ${pictures.length} screenshots to ${destination}\n`,
);
