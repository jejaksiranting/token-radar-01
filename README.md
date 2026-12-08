# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/jejaksiranting/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/jejaksiranting/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A deterministic Node 22 radar that ranks protocols whose DefiLlama records show no token, estimates an implied value from TVL, seven-day growth and age, and gives each a costed, timed farm plan. The included dashboard works offline and has search, category and token-status filters, sortable columns, and a detail view for every row.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
```

Open `out/dashboard/index.html` in a browser. The output contains `board.json`, `dossier.json`, the dashboard, and the three screenshots used for the entry.

The implied values are the radar's estimate from the supplied snapshot, not a token-price prediction or a promise of a future airdrop. Confirm costs and eligibility with each protocol before acting.

Built for [make.fun's token-radar-01 competition](https://make.fun/bounty/token-radar-01).
