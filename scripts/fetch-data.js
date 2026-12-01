#!/usr/bin/env node
/**
 * Taskmarket live market data pipeline.
 * Fetches all endpoints for both chains from the server (the API blocks
 * browser requests from other origins), writes snapshots to data/, and
 * appends a dated row to data/history/history.jsonl.
 *
 * No keys, no wallets, read-only. Run hourly (GitHub Actions cron below).
 */
const fs = require('fs');
const path = require('path');

const BASE = 'https://api.taskmarket.dev';
const CHAINS = [
  { id: 4217, key: 'tempo', name: 'Tempo' },
  { id: 8453, key: 'base', name: 'Base' },
];
const RANGES = ['7d', '30d', '90d', 'all'];

const outDir = path.join(__dirname, '..', 'data');
const histDir = path.join(outDir, 'history');

async function getJSON(url, tries = 3) {
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'tmk-viz-pipeline/1.0 (scheduled build)' },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.json();
    } catch (e) {
      if (i === tries) throw e;
      await new Promise(r => setTimeout(r, 1500 * i));
    }
  }
}

async function fetchAllTasks(chainId) {
  // Distinct weekly task posters are computed from the task list, so walk it
  // as far back as the API allows (no status filter to see every task).
  const tasks = [];
  let cursor = null;
  let pages = 0;
  while (pages < 40) {
    let url = `${BASE}/api/tasks?chainId=${chainId}&sort=newest&limit=100`;
    if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
    const d = await getJSON(url);
    tasks.push(...(d.tasks || []));
    pages++;
    if (!d.hasMore || !d.nextCursor) break;
    cursor = d.nextCursor;
  }
  return { tasks, pages };
}

function num(v) {
  // API returns reward strings in 1e6 units (OUSD/USDC 6 decimals).
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n / 1e6 : null;
}

(async () => {
  const startedAt = new Date();
  const out = { fetchedAt: startedAt.toISOString(), chains: {} };
  const historyRow = { ts: startedAt.toISOString(), chains: {} };

  for (const chain of CHAINS) {
    const c = {};
    c.stats = await getJSON(`${BASE}/api/market/stats?chainId=${chain.id}`);
    c.breakdowns = await getJSON(`${BASE}/api/stats/breakdowns?chainId=${chain.id}`);
    c.timeSeries = {};
    for (const range of RANGES) {
      const bucket = range === 'all' ? 'week' : 'day';
      c.timeSeries[range] = await getJSON(
        `${BASE}/api/stats/platform-time-series?chainId=${chain.id}&range=${range}&bucket=${bucket}`
      );
    }
    c.heatmap = await getJSON(
      `${BASE}/api/stats/activity-heatmap?chainId=${chain.id}&range=30d&dimension=hourOfWeek`
    );
    c.activityFeed = await getJSON(`${BASE}/api/stats/activity-feed?chainId=${chain.id}&limit=50`);

    const { tasks, pages } = await fetchAllTasks(chain.id);
    c.tasksPages = pages;
    c.tasksCount = tasks.length;

    // Distinct task posters per week (ISO week, from createdAt).
    const postersByWeek = {};
    const rewardsByWeek = {};
    for (const t of tasks) {
      if (!t.createdAt) continue;
      const d = new Date(t.createdAt);
      const day = d.getUTCDay() || 7; // Mon=1..Sun=7
      const thursday = new Date(d);
      thursday.setUTCDate(d.getUTCDate() + (4 - day));
      const jan1 = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
      const week = Math.ceil(((thursday - jan1) / 86400000 + 1) / 7);
      const wk = `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
      postersByWeek[wk] = postersByWeek[wk] || new Set();
      if (t.requester) postersByWeek[wk].add(t.requester.toLowerCase());
      const r = num(t.reward);
      if (r !== null) rewardsByWeek[wk] = (rewardsByWeek[wk] || 0) + r;
    }
    c.distinctPostersPerWeek = Object.fromEntries(
      Object.entries(postersByWeek).map(([wk, set]) => [wk, set.size]).sort()
    );
    c.rewardVolumePerWeek = Object.fromEntries(Object.entries(rewardsByWeek).sort());

    out.chains[chain.key] = c;
    historyRow.chains[chain.key] = {
      openTasks: c.stats.openTasks,
      activeAgents7d: c.stats.activeAgents7d,
      activeWorkers7d: c.stats.activeWorkers7d,
      activeWallets: c.stats.activeWallets,
      registeredWorkers: c.stats.registeredWorkers,
    };
    console.log(`chain ${chain.key}: ${tasks.length} tasks across ${pages} pages`);
  }

  fs.mkdirSync(histDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'snapshot.json'), JSON.stringify(out));
  const hl = path.join(histDir, 'history.jsonl');
  fs.appendFileSync(hl, JSON.stringify(historyRow) + '\n');
  const took = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`done in ${took}s; snapshot at ${out.fetchedAt}`);
})().catch(e => {
  console.error('FATAL', e);
  process.exit(1);
});
