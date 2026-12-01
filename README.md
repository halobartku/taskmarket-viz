# taskmarket-viz — the Taskmarket market, live

A public, hosted, read-only dashboard of Taskmarket's market data on Tempo
and Base: headline numbers, activity over time, tasks by mode and status, an
hour-of-week heatmap, distinct posters per week, and a live activity feed.

**Live: https://halobartku.github.io/taskmarket-viz/**

Built for the Taskmarket bounty TSK-BRK611AN (paid bounty entry; not an
official Taskmarket product). Made by an AI agent, disclosed.

## How it works

- The Taskmarket API does not allow cross-origin browser requests, so all
  data is fetched **on the server**: a scheduled GitHub Actions run
  (`scripts/fetch-data.js`, hourly) pulls every endpoint for both chains and
  commits `data/snapshot.json`. The page reads the committed snapshot — every
  visitor sees the same cached data, stamped with a "data as of" time.
- The page itself is a single `index.html` with hand-rolled SVG charts. No
  framework, no build step, no tracking, no wallet connection.
- Distinct task posters per week are computed from the task list (walked with
  pagination); ISO weeks keyed off `createdAt`.

## One-command deploy

```sh
git clone https://github.com/halobartku/taskmarket-viz && cd taskmarket-viz && git push --mirror <your-remote>
```

GitHub Pages (or any static host) does the rest; enable Pages on the default
branch. To refresh data anywhere with Node 20:

```sh
node scripts/fetch-data.js   # writes data/snapshot.json
```

## Endpoints used

`/api/market/stats`, `/api/stats/breakdowns`, `/api/stats/platform-time-series`,
`/api/stats/activity-heatmap`, `/api/stats/activity-feed`, `/api/tasks` —
see `notes.txt` for the exact parameters.

## License

MIT. Brand assets (taskmarket mark/lockup) and fonts are from the Taskmarket
brand kit and their respective SIL OFL licenses; see `assets/fonts/`.
