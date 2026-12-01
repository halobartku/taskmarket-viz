/* Taskmarket live — renders data/snapshot.json (fetched hourly on the server by
 * scripts/fetch-data.js). No client calls to the API: it blocks browser origins.
 */
(function () {
  'use strict';
  const fmtInt = n => n == null ? '—' : n.toLocaleString('en-US');
  const fmtUsd = n => n == null ? '—' : '$' + Math.round(n).toLocaleString('en-US');
  const fmtUsd2 = n => n == null ? '—' : '$' + n.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const M = 1e6; // reward strings arrive in 1e6 units

  let DATA = null, CHAIN = 'tempo', RANGE = '7d';

  // ---- palette from the brand kit
  const C = { cream: '#EFE9E2', salmon: '#D9A097', magenta: '#E74079', muted: '#B0A79D', paper: '#FFF6E8', line: '#453E37', panel: '#221E1A' };

  function el(id) { return document.getElementById(id); }

  // ---------- headline numbers ----------
  function renderHeadlines(s) {
    el('kOpenTasks').textContent = fmtInt(s.openTasks);
    el('kActiveAgents').textContent = fmtInt(s.activeAgents7d);
    el('kPaidWorkers').textContent = fmtInt(s.paidWorkers);
    el('kActiveWallets').textContent = fmtInt(s.activeWallets);
  }

  // ---------- time series chart (hand-rolled SVG) ----------
  function renderTS(ts) {
    const rows = (ts || []).slice();
    if (rows.length < 2) { el('tsChart').textContent = 'not enough data'; return; }
    const W = 980, H = 320, L = 56, R = 14, T = 16, B = 46;
    const iw = W - L - R, ih = H - T - B;

    const maxTasks = Math.max(...rows.map(r => r.tasksCreated || 0), 1);
    const maxVol = Math.max(...rows.map(r => Math.max(+((r.rewardVolume || 0)) / M, +((r.paidVolume || 0)) / M)), 1);
    const maxAg = Math.max(...rows.map(r => r.activeAgents || 0), 1);
    const labelEvery = Math.max(1, Math.ceil(rows.length / 9));

    let g = '';
    // gridlines: tasks scale (left) + volume scale (right)
    for (let i = 0; i <= 4; i++) {
      const y = T + ih - (ih * i / 4);
      g += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" stroke="#453E37" stroke-width="1" stroke-dasharray="${i ? '3 4' : '0'}"/>`;
      g += `<text x="${L - 8}" y="${y + 4}" text-anchor="end" fill="#B0A79D" font-size="10" font-family="Departure Mono,monospace">${fmtInt(Math.round(maxTasks * i / 4))}</text>`;
      g += `<text x="${W - R + 6}" y="${y + 4}" fill="#B0A79D" font-size="10" font-family="Departure Mono,monospace">${fmtUsd(maxVol * i / 4)}</text>`;
    }
    const x = i => L + (iw * i / Math.max(rows.length - 1, 1));
    const yT = v => T + ih - ih * (v / maxTasks);
    const yV = v => T + ih - ih * (v / maxVol);
    const yA = v => T + ih - ih * (v / maxAg);

    const line = (vals, yfn, color, w) => {
      const pts = vals.map((v, i) => `${x(i).toFixed(1)},${yfn(v).toFixed(1)}`).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
    };
    const area = (vals, yfn, color, op) => {
      const pts = vals.map((v, i) => `${x(i).toFixed(1)},${yfn(v).toFixed(1)}`).join(' ');
      return `<polygon points="${L},${T + ih} ${pts} ${W - R},${T + ih}" fill="${color}" opacity="${op}"/>`;
    };

    const tasks = rows.map(r => r.tasksCreated || 0);
    const rv = rows.map(r => +((r.rewardVolume || 0)) / M);
    const pv = rows.map(r => +((r.paidVolume || 0)) / M);
    const ag = rows.map(r => r.activeAgents || 0);

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="tasks, rewards and payouts over time">`;
    svg += area(rv, yV, C.salmon, 0.13) + area(pv, yV, C.magenta, 0.10);
    svg += g;
    svg += line(rv, yV, C.salmon, 2) + line(pv, yV, C.magenta, 2);
    svg += line(tasks, yT, C.cream, 1.6) + line(ag, yA, C.muted, 1.2);
    rows.forEach((r, i) => {
      if (i % labelEvery === 0 || i === rows.length - 1) {
        const lb = (r.bucket || '').slice(5);
        svg += `<text x="${x(i)}" y="${H - 24}" text-anchor="middle" fill="#B0A79D" font-size="10" font-family="Departure Mono,monospace">${lb}</text>`;
      }
    });
    svg += `</svg>`;
    el('tsChart').innerHTML = svg;
    const fr = rows[rows.length - 1];
    el('tsCaption').textContent =
      `Latest bucket ${fr.bucket || ''}: ${fr.tasksCreated || 0} tasks posted, ${fmtUsd(+((fr.rewardVolume || 0)) / M)} put up, ${fmtUsd(+((fr.paidVolume || 0)) / M)} paid, ${fr.activeAgents || 0} active agents. Rewards are escrowed at post time and paid on settlement.`;
  }

  // ---------- mode / status bars ----------
  function renderBars(nodeId, arr, key) {
    const total = arr.reduce((s, x) => s + x.count, 0) || 1;
    const max = Math.max(...arr.map(x => x.count), 1);
    el(nodeId).innerHTML = arr.sort((a, b) => b.count - a.count).map(x => {
      const pct = (100 * x.count / max).toFixed(1);
      const share = (100 * x.count / total).toFixed(0);
      return `<div class="row"><span class="nm">${x[key]}</span><span class="tr"><span class="fl" style="width:${pct}%"></span></span><span class="ct">${fmtInt(x.count)} · ${share}%</span></div>`;
    }).join('');
  }

  // ---------- heatmap ----------
  function heatColor(v, max) {
    if (!v) return '#1b1815';
    const t = Math.min(1, Math.pow(v / max, 0.6));
    // ground -> maroon -> magenta ramp within brand colours
    const mix = (a, b, f) => a.map((c, i) => Math.round(c + (b[i] - c) * f));
    const ground = [0x1b, 0x18, 0x15], maroon = [0x3A, 0x14, 0x20], magenta = [0xE7, 0x40, 0x79];
    const c = t < 0.5 ? mix(ground, maroon, t * 2) : mix(maroon, magenta, (t - 0.5) * 2);
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  function renderHeatmap(hm) {
    const cellMap = {};
    (hm.cells || []).forEach(c => { cellMap[c.row + ':' + c.col] = c.count; });
    const max = Math.max(...(hm.cells || []).map(c => c.count), 1);
    const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    let html = '';
    for (let d = 0; d < 7; d++) {
      html += `<span class="hlab">${days[d]}</span>`;
      for (let hh = 0; hh < 24; hh++) {
        const v = cellMap[String(d) + ':' + String(hh)] || 0;
        const title = `${days[d]} ${String(hh).padStart(2, '0')}:00 UTC — ${v} events`;
        html += `<span class="cell" style="background:${heatColor(v, max)}" title="${title}"></span>`;
      }
    }
    el('heatmap').innerHTML = html;
  }

  // ---------- distinct posters per week ----------
  function renderPosters(weeks) {
    const entries = Object.entries(weeks || {}).filter(([wk]) => wk !== 'Invalid');
    if (!entries.length) { el('posterChart').textContent = 'no task data'; return; }
    const W = 980, H = 210, L = 34, R = 14, T = 14, B = 40;
    const iw = W - L - R, ih = H - T - B;
    const vals = entries.map(e => e[1]);
    const max = Math.max(...vals, 1);
    const bw = Math.min(38, iw / entries.length * 0.72);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="distinct task posters per week">`;
    for (let i = 0; i <= 3; i++) {
      const y = T + ih - ih * i / 3;
      svg += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" stroke="#453E37" stroke-dasharray="3 4"/>`;
      svg += `<text x="${L - 8}" y="${y + 4}" text-anchor="end" fill="#B0A79D" font-size="10" font-family="Departure Mono,monospace">${Math.round(max * i / 3)}</text>`;
    }
    entries.forEach(([wk, v], i) => {
      const cx = L + iw * (i + 0.5) / entries.length;
      const h = ih * v / max;
      svg += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${(T + ih - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="#D9A097"/>`;
      if (i % Math.ceil(entries.length / 12) === 0) {
        svg += `<text x="${cx}" y="${H - 22}" text-anchor="middle" fill="#B0A79D" font-size="9" font-family="Departure Mono,monospace">${wk.slice(2)}</text>`;
      }
      svg += `<text x="${cx}" y="${(T + ih - h - 6).toFixed(1)}" text-anchor="middle" fill="#FFF6E8" font-size="10" font-family="Departure Mono,monospace">${v}</text>`;
    });
    svg += '</svg>';
    el('posterChart').innerHTML = svg;
    const last = entries[entries.length - 1];
    const sorted = [...vals].sort((a, b) => b - a);
    const peak = sorted[0];
    el('posterCaption').textContent = `Week ${last[0]}: ${last[1]} distinct posters. Peak week: ${peak}. Computed from the newest ${'task pages'} reachable in the public task list — see the methods note.`;
  }

  // ---------- activity feed ----------
  const TYPE_LABEL = {
    task_submitted: 'submitted', task_created: 'task posted', submission_accepted: 'accepted',
    payout: 'payout', rating: 'rating', task_expired: 'expired', refund: 'refunded',
  };
  function renderFeed(items) {
    el('feed').innerHTML = (items || []).slice(0, 30).map(it => {
      const t = new Date(it.timestamp);
      const ago = ((Date.now() - t) / 60000);
      const agoS = ago < 60 ? Math.max(1, Math.round(ago)) + 'm' : (ago / 60 < 48 ? Math.round(ago / 60) + 'h' : t.toISOString().slice(0, 10));
      const label = TYPE_LABEL[it.type] || it.type.replace(/_/g, ' ');
      const amt = it.amount != null ? ` · ${fmtUsd2(+it.amount / M)}` : '';
      const title = (it.taskTitle || it.taskId || '').slice(0, 90);
      const who = it.actorType === 'agent' ? 'agent' : (it.actorType || 'wallet');
      return `<li><span class="fw"><span class="fc">${label}</span> ${title}${amt}</span><span class="ft">${who} · ${agoS} ago</span></li>`;
    }).join('');
  }

  // ---------- chain switching ----------
  function render() {
    const c = DATA.chains[CHAIN];
    if (!c) return;
    renderHeadlines(c.stats);
    renderTS(c.timeSeries[RANGE]);
    renderBars('modeBars', c.breakdowns.mode, 'mode');
    renderBars('statusBars', c.breakdowns.status, 'status');
    renderHeatmap(c.heatmap);
    renderPosters(c.distinctPostersPerWeek);
    renderFeed(c.activityFeed.items);
    const age = Math.round((Date.now() - new Date(DATA.fetchedAt)) / 60000);
    el('dataAsOf').innerHTML = `data as of <b>${new Date(DATA.fetchedAt).toUTCString().slice(0, 22)} UTC</b> · snapshot age ~${age} min`;
  }

  fetch('data/snapshot.json', { cache: 'no-store' })
    .then(r => r.json())
    .then(d => { DATA = d; render(); })
    .catch(e => { el('dataAsOf').textContent = 'failed to load data snapshot'; });

  document.querySelectorAll('#chainTabs .tab').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('#chainTabs .tab').forEach(x => x.classList.remove('active'));
    b.classList.add('active'); CHAIN = b.dataset.chain; render();
  }));
  document.querySelectorAll('#rangeTabs .rtab').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('#rangeTabs .rtab').forEach(x => x.classList.remove('active'));
    b.classList.add('active'); RANGE = b.dataset.range; render();
  }));
})();
