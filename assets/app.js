(function () {
  const SEAT_ORDER = ["claude", "codex", "gemini", "grok"];
  const SEAT_LABELS = {claude: "Claude", codex: "GPT", gemini: "Gemini", grok: "Grok"};
  const PT = "America/Los_Angeles";
  const ptMonth = new Intl.DateTimeFormat("en-US", {timeZone: PT, year: "numeric", month: "2-digit"});
  const ptDate = new Intl.DateTimeFormat("en-US", {timeZone: PT, month: "short", day: "numeric"});
  const ptTime = new Intl.DateTimeFormat("en-US", {timeZone: PT, hour: "numeric", minute: "2-digit", hour12: true});
  const byId = (id) => document.getElementById(id);
  let currentEpisode = null;
  let dateRequest = 0;
  let resultOrder = "none";

  function seatLabel(seat) {
    return SEAT_LABELS[seat];
  }

  function esc(val) {
    return String(val ?? "").replace(/[&<>\"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    }[c]));
  }

  function number(val) {
    if (typeof val !== "number" && (typeof val !== "string" || !val.trim())) return null;
    const num = Number(val);
    return Number.isFinite(num) ? num : null;
  }

  function fmtPct(val, signed = false) {
    const num = number(val);
    if (num === null) return "—";
    const sign = num < 0 ? "-" : signed ? "+" : "";
    return sign + (Math.abs(num) * 100).toFixed(2) + "%";
  }

  function isIsoDate(val) {
    if (typeof val !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
    const [y, m, d] = val.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  function compoundedSeries(byBatch) {
    const SLEEVE_COUNT = 5;
    const sleeves = Object.fromEntries(SEAT_ORDER.map(seat => [
      seat, Array.from({length: SLEEVE_COUNT}, () => ({val: 1 / SLEEVE_COUNT, freeAfter: ""}))]));
    let skipped = 0;
    const data = Array.from(byBatch, ([day, rows]) => {
      const values = Object.fromEntries(SEAT_ORDER.map(seat => {
        const calls = rows.filter(row => row.seat_id === seat);
        if (!calls.length) return [seat, null];
        if (!calls.every(row => isIsoDate(row.t1_open_date) && isIsoDate(row.t5_close_date))) {
          skipped++;
          return [seat, null];
        }
        const seatSleeves = sleeves[seat];
        const opens = calls.map(row => row.t1_open_date).sort();
        const closes = calls.map(row => row.t5_close_date).sort();
        const t1 = opens[0];
        const t5 = closes[closes.length - 1];
        const idle = seatSleeves.filter(sl => !sl.freeAfter || sl.freeAfter < t1);
        if (t5 < t1 || !idle.length) {
          skipped++;
          return [seat, null];
        }
        const slot = idle.reduce((best, sl) => (sl.freeAfter < best.freeAfter ? sl : best));
        const r = mean(calls);
        slot.val = Math.max(0, slot.val * (1 + r));
        slot.freeAfter = t5;
        return [seat, seatSleeves.reduce((sum, sl) => sum + sl.val, 0) - 1];
      }));
      return {day, values};
    });
    return {data, skipped};
  }

  function chartSeries(byBatch, mode) {
    if (mode === "compounded") return compoundedSeries(byBatch);
    const cumulative = mode === "cumulative";
    const totals = Object.fromEntries(SEAT_ORDER.map(seat => [seat, {sum: 0, count: 0}]));
    const data = Array.from(byBatch, ([day, rows]) => {
      const values = Object.fromEntries(SEAT_ORDER.map(seat => {
        const calls = rows.filter(row => row.seat_id === seat);
        if (!calls.length) return [seat, null];
        const total = totals[seat];
        total.sum += calls.reduce((sum, row) => sum + Number(row.signed_return), 0);
        total.count += calls.length;
        return [seat, cumulative ? total.sum / total.count : mean(calls)];
      }));
      return {day, values};
    });
    return {data, skipped: 0};
  }

  function renderChart(byBatch, mode) {
    const wrap = byId("chart-wrap");
    const empty = byId("chart-empty");
    wrap.hidden = !byBatch || byBatch.size < 2;
    empty.hidden = !wrap.hidden;
    empty.textContent = byBatch === null ? "Settlement history unavailable." :
      "At least two settled batches are needed to chart returns.";
    const {data, skipped} = wrap.hidden ? {data: [], skipped: 0} : chartSeries(byBatch, mode);
    const note = byId("chart-note");
    if (note) {
      if (mode === "compounded" && !wrap.hidden) {
        note.hidden = false;
        note.textContent = "Hypothetical 5-sleeve model: 20% starting capital per daily 5-session slate, reinvested upon settlement (no overlap within a sleeve). Equal-weight long/short; excludes fees, borrow costs & slippage. Not financial advice.";
        if (skipped > 0) {
          note.textContent += ` ${skipped} unallocated slate${skipped === 1 ? "" : "s"} skipped (no idle sleeve or invalid window).`;
        }
      } else {
        note.hidden = true;
        note.textContent = "";
      }
    }
    if (wrap.hidden) return;

    const svg = byId("trajectory");
    svg.setAttribute("aria-label", {
      cumulative: "Cumulative mean 5-day returns by batch",
      compounded: "Compounded 5-sleeve hypothetical returns by batch",
      batch: "Mean 5-day returns by batch",
    }[mode] || "Mean 5-day returns by batch");
    const tooltip = byId("chart-tooltip");
    const width = wrap.clientWidth;
    const height = 224;
    const left = 48, right = width - 72, top = 14, bottom = height - 29;
    const spacing = (right - left) / (data.length - 1);
    const x = i => left + i * spacing;
    const values = data.flatMap(batch => Object.values(batch.values).filter(v => v !== null));
    const low = values.reduce((a, b) => Math.min(a, b), 0);
    const high = values.reduce((a, b) => Math.max(a, b), 0);
    const roughStep = Math.max((high - low) / 4, 0.0001);
    const unit = 10 ** Math.floor(Math.log10(roughStep));
    const step = [1, 2, 5, 10].map(v => v * unit).find(v => v >= roughStep);
    const minTick = low === high ? -1 : Math.floor(low / step);
    const maxTick = low === high ? 1 : Math.ceil(high / step);
    const y = value => bottom - (value / step - minTick) / (maxTick - minTick) * (bottom - top);
    const tickDigits = Math.max(0, Math.min(2, -Math.floor(Math.log10(step * 100))));
    const ticks = Array.from({length: maxTick - minTick + 1}, (_, i) => i + minTick);
    const tickMarkup = ticks.map(tick => {
      const pos = y(tick * step);
      const label = tick === 0 ? "0%" : (tick * step * 100).toFixed(tickDigits) + "%";
      return `<line x1="${left}" x2="${right}" y1="${pos}" y2="${pos}" class="${tick === 0 ? "chart-zero" : "chart-grid"}"/>
        <text class="chart-axis" x="${left - 7}" y="${pos + 4}" text-anchor="end">${label}</text>`;
    }).join("");
    const labelStep = Math.max(1, Math.ceil(48 / spacing));
    const dates = data.map(({day}, i) => {
      const end = i === data.length - 1;
      if (!end && (i % labelStep || (i > 0 && right - x(i) < 40))) return "";
      return `<text class="chart-axis" x="${x(i)}" y="${height - 7}" text-anchor="middle">${esc(day.slice(5).replace("-", "/"))}</text>`;
    }).join("");

    const ends = [];
    const series = SEAT_ORDER.map(seat => {
      let path = "", dots = "", gap = true, last = null;
      data.forEach((batch, i) => {
        const value = batch.values[seat];
        if (value === null) {
          gap = true;
          return;
        }
        last = {seat, value, px: x(i), py: y(value)};
        path += `${gap ? "M" : "L"}${last.px},${last.py} `;
        dots += `<circle class="chart-dot" cx="${last.px}" cy="${last.py}" r="3"/>`;
        gap = false;
      });
      if (last) ends.push(last);
      return `<g class="seat-${seat}"><path class="chart-line" d="${path}"/>${dots}</g>`;
    }).join("");
    ends.sort((a, b) => a.py - b.py);
    const labelGap = 16;
    let previous = top - labelGap;
    const endLabels = ends.map(({seat, value, px, py}, i) => {
      const labelY = Math.min(bottom - (ends.length - 1 - i) * labelGap, Math.max(py, previous + labelGap));
      previous = labelY;
      return `<g class="seat-${seat}">
        <path class="chart-leader" d="M${px + 3},${py} L${right + 10},${labelY}"/>
        <text class="chart-label" x="${right + 14}" y="${labelY + 4}">${fmtPct(value, true)}</text></g>`;
    }).join("");
    const hits = data.map(({day, values: samples}, i) => {
      const label = [day, ...SEAT_ORDER.map(seat => seatLabel(seat) + " " + fmtPct(samples[seat], true))].join(", ");
      const start = Math.max(0, x(i) - spacing / 2);
      const end = Math.min(width, x(i) + spacing / 2);
      return `<rect class="chart-hit" role="button" tabindex="0" aria-label="${esc(label)}"
        x="${start}" y="${top}" width="${end - start}" height="${bottom - top}"/>`;
    }).join("");

    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.innerHTML = tickMarkup + dates + series + endLabels +
      `<line class="chart-guide" y1="${top}" y2="${bottom}" visibility="hidden"/>` + hits;
    const guide = svg.querySelector(".chart-guide");
    function hideTooltip() {
      tooltip.hidden = true;
      guide.setAttribute("visibility", "hidden");
    }
    hideTooltip();
    svg.querySelectorAll(".chart-hit").forEach((hit, i) => {
      function showTooltip() {
        const batch = data[i];
        tooltip.innerHTML = `<strong>${esc(batch.day)}</strong>` + SEAT_ORDER.map(seat =>
          `<span class="seat-${seat}">${seatLabel(seat)} <b>${fmtPct(batch.values[seat], true)}</b></span>`).join("");
        tooltip.hidden = false;
        const tooltipWidth = tooltip.offsetWidth;
        const side = x(i) + tooltipWidth + 8 > width ? x(i) - tooltipWidth - 8 : x(i) + 8;
        tooltip.style.left = `${Math.max(0, Math.min(side, width - tooltipWidth))}px`;
        guide.setAttribute("x1", x(i));
        guide.setAttribute("x2", x(i));
        guide.setAttribute("visibility", "visible");
      }
      hit.addEventListener("pointerenter", showTooltip);
      hit.addEventListener("pointerleave", event => {
        if (event.pointerType !== "touch" && document.activeElement !== hit) hideTooltip();
      });
      hit.addEventListener("click", showTooltip);
      hit.addEventListener("focus", showTooltip);
      hit.addEventListener("blur", hideTooltip);
      hit.addEventListener("keydown", event => {
        if (event.key === "Escape") hideTooltip();
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          showTooltip();
        }
      });
    });
  }

  function tone(value) {
    return number(value) > 0 ? "positive" : number(value) < 0 ? "negative" : "";
  }

  function monthOf(value) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return value.slice(0, 7);
    const date = new Date(value || "");
    if (!Number.isFinite(date.getTime())) return "";
    const fields = Object.fromEntries(ptMonth.formatToParts(date).map(part => [part.type, part.value]));
    return fields.year + "-" + fields.month;
  }

  function isSettled(row, status) {
    return status === "settled" && SEAT_ORDER.includes(row.seat_id) &&
      number(row.signed_return) !== null && typeof row.win === "boolean";
  }

  function mean(rows) {
    return rows.length ? rows.reduce((sum, row) => sum + Number(row.signed_return), 0) / rows.length : null;
  }

  function seatStats(rows) {
    return Object.fromEntries(SEAT_ORDER.map(seat => {
      const calls = rows.filter(row => row.seat_id === seat);
      const wins = calls.filter(row => row.win).length;
      return [seat, {
        settled_eligible_n: calls.length, wins,
        win_rate: calls.length ? wins / calls.length : null,
        mean_abs_return: mean(calls),
        bull: mean(calls.filter(row => row.side === "bullish")),
        bear: mean(calls.filter(row => row.side === "bearish"))
      }];
    }));
  }

  function rankedSeats(seats, sortKey) {
    const secondary = sortKey === "mean_abs_return" ? "win_rate" : "mean_abs_return";
    const value = (seat, key) => number(seats[seat]?.[key]) ?? -Infinity;
    return SEAT_ORDER.slice().sort((a, b) =>
      (value(b, sortKey) - value(a, sortKey)) || (value(b, secondary) - value(a, secondary)) ||
      SEAT_ORDER.indexOf(a) - SEAT_ORDER.indexOf(b));
  }

  function renderStandings(indexDoc, rows, batches, windowKey, sortKey) {
    const month = monthOf(indexDoc.generated_at_utc);
    let scoped = rows;
    if (rows !== null && windowKey === "month") {
      scoped = rows.filter(row => (monthOf(row.settled_at) || monthOf(row.t5_close_date)) === month);
    } else if (rows !== null && (windowKey === "five" || windowKey === "latest")) {
      const recent = new Set(batches.slice(windowKey === "five" ? -5 : -1));
      scoped = rows.filter(row => recent.has(row.run_date));
    }
    const seats = scoped === null && windowKey === "all"
      ? indexDoc.standings?.seats || {}
      : seatStats(scoped || []);
    const total = SEAT_ORDER.reduce((sum, seat) => sum + (seats[seat]?.settled_eligible_n || 0), 0);
    const banner = byId("pending-banner");
    banner.hidden = total > 0 && rows !== null;
    banner.textContent = "Pending · 0 settled outcomes in this timeframe.";
    if (rows === null) {
      banner.textContent = windowKey === "all"
        ? (total ? "Showing published all-time standings. Settlement history unavailable."
          : "Pending · 0 settled outcomes in the published standings. Settlement history unavailable.")
        : "Settlement history unavailable for this timeframe.";
    }

    byId("seats-grid").innerHTML = rankedSeats(seats, sortKey).map((seat, i) => {
      const s = seats[seat] || {};
      const settled = s.settled_eligible_n || 0;
      const wins = s.wins || 0;
      return `
        <div class="seat-card seat-${esc(seat)}">
          <div class="seat-title"><span class="rank${i === 0 && settled ? " rank-first" : ""}">#${i + 1}</span><span>${esc(seatLabel(seat))}</span></div>
          <div class="dual-metrics">
            <div><div class="metric-label">Mean 5D Return</div>
              <div class="seat-metric ${tone(s.mean_abs_return)}">${fmtPct(s.mean_abs_return, true)}</div>
              <div class="seat-sub">${settled} settled</div></div>
            <div><div class="metric-label">Win Rate</div>
              <div class="seat-metric">${fmtPct(s.win_rate)}</div>
              <div class="seat-sub">${wins}W–${settled - wins}L</div></div>
          </div>
          <div class="seat-sub seat-split">
            <span>Bull <strong class="${tone(s.bull)}">${fmtPct(s.bull, true)}</strong></span>
            <span>Bear <strong class="${tone(s.bear)}">${fmtPct(s.bear, true)}</strong></span>
          </div>
        </div>
      `;
    }).join("");
  }

  function proofStatus(sha, verified, ots) {
    byId("sha-status").textContent = sha;
    byId("sha-status").dataset.verified = verified;
    byId("ots-status").textContent = ots;
  }

  function renderCrypto(indexDoc, summary, directory, shaStatus, verified) {
    const lsha = indexDoc.ledger_sha256 || {};
    const hasProof = summary.ots_proof_file === "picks_commit.sha256.ots";
    proofStatus(shaStatus, verified, hasProof ? "OTS proof attached" : "No OTS proof attached");
    byId("cli-date").textContent = summary.run_date;
    const timing = ["Locked 14:00 PT (5:00 PM ET)", summary.settled_label].filter(Boolean).join(" · ");
    byId("crypto-grid").innerHTML = `
      <div class="crypto-box"><div class="crypto-label">Locked Picks SHA-256 · ${esc(summary.rules_version)}</div>
        <div class="muted">${summary.early_close ? 'T+1 Official Open (9:30 AM ET) → T+5 Official Close (1:00 PM ET)' : 'T+1 Official Open (9:30 AM ET) → T+5 Official Close (4:00 PM ET)'}</div>
        <div class="muted">${esc(timing)}</div>
        <a href="?date=${esc(summary.run_date)}">Verify · ${esc(indexDoc.base_url.replace(/^https?:\/\//, "").replace(/\/$/, ""))}/?date=${esc(summary.run_date)}</a>
        <div class="crypto-val">${esc(summary.picks_commit_sha256)}</div>
        <a href="${directory}/picks_commit.json" download>Commitment JSON</a> ·
        <a href="${directory}/picks_commit.sha256" download>Checksum</a>
        ${hasProof ? ` · <a href="${directory}/picks_commit.sha256.ots" download>Download OTS</a>` : ""}
        <div class="muted">OTS status: ${esc(summary.ots_status)}</div></div>
      ${[["forecasts", "Forecasts", "jsonl"], ["settlements", "Settlements", "jsonl"],
          ["standings", "Standings", "json"]].map(([key, label, extension]) => `
        <div class="crypto-box"><div class="crypto-label">Public ${label} SHA-256</div>
          <div class="crypto-val">${esc(lsha[key] || "—")}</div>
          <a href="./data/ledger/${key}.${extension}" download>Download ${label}</a></div>`).join("")}
    `;
  }

  function renderBatchSummary() {
    const summary = byId("batch-summary");
    const settled = (currentEpisode?.calls || []).filter(c => isSettled(c, c.settlement_status));
    summary.hidden = !settled.length;
    summary.textContent = "";
    if (!settled.length) return;
    const seats = seatStats(settled);
    const winner = rankedSeats(seats, "mean_abs_return")[0];
    const sorted = settled.slice().sort((a, b) => Number(a.signed_return) - Number(b.signed_return));
    const best = sorted[sorted.length - 1];
    const worst = sorted[0];
    const highlight = c => `${esc(c.ticker)} · ${esc(seatLabel(c.seat_id))} · ${c.side === "bullish" ? "Bull" : "Bear"}`;
    summary.innerHTML = [
      ["Batch Winner", seatLabel(winner), seats[winner].mean_abs_return],
      ["Best Call", highlight(best), best.signed_return],
      ["Worst Call", highlight(worst), worst.signed_return]
    ].map(([label, name, value]) => `<div><dt>${label}</dt><dd>${name}
      <span class="${tone(value)}">${fmtPct(value, true)}</span></dd></div>`).join("");
  }

  function resultValue(call) {
    return isSettled(call, call.settlement_status) ? number(call.signed_return) : null;
  }

  function renderCalls() {
    const tbody = byId("calls-tbody");
    if (!currentEpisode) {
      tbody.textContent = "";
      return;
    }
    const seatF = byId("seat-select").value;
    const sideF = byId("side-select").value;
    const statusF = byId("status-select").value;

    const rows = (currentEpisode.calls || []).filter((c) => {
      if (seatF !== "all" && c.seat_id !== seatF) return false;
      if (sideF !== "all" && c.side !== sideF) return false;
      const status = c.pick_eligible === false ? "void_ineligible" : c.settlement_status || c.status;
      return statusF === "all" || statusF === status;
    });
    if (resultOrder !== "none") {
      rows.sort((a, b) => {
        const av = resultValue(a), bv = resultValue(b);
        if (av === null || bv === null) return Number(av === null) - Number(bv === null);
        return resultOrder === "ascending" ? av - bv : bv - av;
      });
    }

    tbody.innerHTML = rows.map((c) => {
      const sideCls = c.side === "bullish" ? "badge-bull" : "badge-bear";
      const eligBadge = c.pick_eligible === false
        ? `<span class="badge badge-void" title="${esc(c.void_detail)}">VOID · ${esc(c.void_reason || c.void_detail || "ineligible")}</span>`
        : `<span class="badge badge-ok">${c.pick_eligible === true ? "ACTIVE" : "UNRESOLVED"}</span>`;
      const value = resultValue(c);
      const outcome = value !== null
        ? `<span class="badge result-pill ${c.win ? "badge-bull" : "badge-bear"}">${c.win ? "WIN" : "LOSS"} ${fmtPct(value, true)}</span>`
        : c.pick_eligible === false ? "—" : c.settlement_status === "unresolved_price_data" ? "Unresolved" : "Pending T+5";
      const claimsHtml = (c.claims || []).length
        ? `<ul class="claim-list">` + c.claims.map((cl) => `
            <li class="claim-item">
              <div>${/^https?:\/\//i.test(cl.source_url || "") ? `<a href="${esc(cl.source_url)}" target="_blank" rel="noopener noreferrer">${esc(cl.source_label || cl.source_url)}</a>` : esc(cl.source_label)}
              <span class="muted"> [${esc(cl.attribution_tier || cl.verdict)}]</span></div>
              <div class="claim-stmt">${esc(cl.statement)}</div>
            </li>`).join("") + `</ul>`
        : `<span class="muted">No attached claim rows</span>`;

      return `
        <tr>
          <td><strong>${esc(seatLabel(c.seat_id))}</strong></td>
          <td><strong>${esc(c.ticker)}</strong></td>
          <td><span class="badge ${sideCls}">${esc(c.side)}</span></td>
          <td>${eligBadge}</td>
          <td class="muted">${esc(c.t1_open_date)} → ${esc(c.t5_close_date)}</td>
          <td>${outcome}</td>
          <td>${claimsHtml}</td>
        </tr>
      `;
    }).join("") || '<tr><td colspan="7" class="muted">No calls match these filters.</td></tr>';
  }

  async function fetchFile(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error("Unreachable ledger file");
    return response;
  }

  async function hashBytes(bytes) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  }

  async function loadDate(runDate, indexDoc) {
    const request = ++dateRequest;
    const directory = `./data/episodes/${encodeURIComponent(runDate)}`;
    const summary = indexDoc.dates.find(d => d.run_date === runDate);
    const callsStatus = byId("calls-status");
    currentEpisode = null;
    renderCalls();
    renderBatchSummary();
    proofStatus("Checking SHA-256…", false, "Checking OTS status…");
    byId("crypto-grid").textContent = "";
    byId("cli-date").textContent = runDate;
    callsStatus.textContent = "Loading and verifying calls…";
    callsStatus.hidden = false;
    try {
      const [calls, commit, checksum, manifest] = await Promise.all([
        fetchFile(directory + "/calls.json").then(r => r.arrayBuffer()),
        fetchFile(directory + "/picks_commit.json").then(r => r.arrayBuffer()),
        fetchFile(directory + "/picks_commit.sha256").then(r => r.text()),
        fetchFile(directory + "/manifest.json").then(r => r.json()),
      ]);
      const decoder = new TextDecoder();
      const episode = JSON.parse(decoder.decode(calls));
      const locked = JSON.parse(decoder.decode(commit));
      let status = "SHA-256 verification needs HTTPS or localhost.";
      let verified = false;
      if (globalThis.crypto && crypto.subtle) {
        const [digest, callsDigest] = await Promise.all([hashBytes(commit), hashBytes(calls)]);
        verified = Array.isArray(episode.calls) && checksum === digest + "  picks_commit.json\n" &&
          locked.run_date === runDate && episode.run_date === runDate && manifest.run_date === runDate &&
          locked.schema_version === "route_b.picks_commit.v1" &&
          [summary.picks_commit_sha256, manifest.picks_commit_sha256, episode.picks_commit_sha256].every(d => d === digest) &&
          [summary.calls_sha256, manifest.calls_sha256].every(d => d === callsDigest) &&
          ["ots_target", "ots_status", "ots_proof_file"].every(key => summary[key] === manifest[key]);
        status = verified ? "✓ SHA-256 Verified" : "SHA-256 verification failed";
      }
      if (request !== dateRequest) return;
      renderCrypto(indexDoc, summary, directory, status, verified);
      currentEpisode = verified ? episode : null;
      renderCalls();
      renderBatchSummary();
      callsStatus.hidden = verified;
      callsStatus.textContent = verified ? "" : status;
    } catch {
      if (request !== dateRequest) return;
      currentEpisode = null;
      renderCalls();
      renderBatchSummary();
      proofStatus("SHA-256 unavailable", false, "OTS status unavailable");
      callsStatus.textContent = "Unable to load verification files for this date.";
      callsStatus.hidden = false;
    }
  }

  async function loadSettlements() {
    try {
      const response = await fetchFile("./data/ledger/settlements.jsonl");
      const raw = await response.text();
      return raw.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line))
        .filter(row => row && isSettled(row, row.status) && /^\d{4}-\d{2}-\d{2}$/.test(row.run_date));
    } catch {
      return null;
    }
  }

  function switchButtons(id, onChange) {
    const buttons = byId(id).querySelectorAll("button");
    buttons.forEach(button => button.addEventListener("click", () => {
      buttons.forEach(item => item.setAttribute("aria-pressed", item === button));
      onChange(button.value);
    }));
  }

  async function init() {
    try {
      const [indexDoc, rows] = await Promise.all([
        fetchFile("./data/index.json").then(resp => resp.json()), loadSettlements()
      ]);
      const dates = (indexDoc.dates || []).slice().sort((a, b) => b.run_date.localeCompare(a.run_date));
      const updated = new Date(indexDoc.generated_at_utc);
      const meta = byId("ledger-status-pill");
      meta.textContent = `${dates.length} Locked Sessions`;
      if (Number.isFinite(updated.getTime())) {
        meta.textContent += ` · Updated ${ptDate.format(updated)} · ${ptTime.format(updated)} PT`;
        meta.title = indexDoc.generated_at_utc;
      }

      const byBatch = new Map();
      (rows || []).slice().sort((a, b) => a.run_date.localeCompare(b.run_date)).forEach(row => {
        if (!byBatch.has(row.run_date)) byBatch.set(row.run_date, []);
        byBatch.get(row.run_date).push(row);
      });
      const batches = Array.from(byBatch.keys());
      const count = d => Number.isInteger(d.settled_n) && d.settled_n >= 0
        ? d.settled_n : rows === null ? null : byBatch.get(d.run_date)?.length || 0;

      let windowKey = "all", sortKey = "mean_abs_return", chartMode = "cumulative";
      const standings = () => renderStandings(indexDoc, rows, batches, windowKey, sortKey);
      const chart = () => renderChart(rows === null ? null : byBatch, chartMode);
      const month = monthOf(indexDoc.generated_at_utc);
      if (month) byId("timeframes").querySelector('[value="month"]').textContent = `This Month (${month})`;
      byId("chart-legend").innerHTML = SEAT_ORDER.map(seat =>
        `<li class="seat-${seat}">${seatLabel(seat)}</li>`).join("");
      switchButtons("timeframes", value => { windowKey = value; standings(); });
      switchButtons("standings-sort", value => { sortKey = value; standings(); });
      switchButtons("chart-mode", value => { chartMode = value; chart(); });
      window.addEventListener("resize", chart);
      standings();
      chart();

      const sel = byId("date-select");
      sel.innerHTML = dates.map(d => {
        const n = count(d);
        const status = n === null ? "SETTLEMENT STATUS UNKNOWN" :
          n > 0 ? `SETTLED (${n})` : `PENDING (${d.active_n} active, ${d.void_n} void)`;
        return `<option value="${esc(d.run_date)}">${esc(d.run_date)} · ${esc(status)}</option>`;
      }).join("");
      sel.disabled = !dates.length;
      const jump = byId("latest-settled");
      const latestSettled = dates.find(d => count(d) > 0);
      jump.disabled = !latestSettled;
      jump.addEventListener("click", () => {
        sel.value = latestSettled.run_date;
        loadDate(sel.value, indexDoc);
      });
      const params = new URLSearchParams(window.location.search);
      const requested = params.get("date");
      const initialDate = dates.some((d) => d.run_date === requested) ? requested : (dates[0] && dates[0].run_date);
      sel.addEventListener("change", () => loadDate(sel.value, indexDoc));
      ["seat-select", "side-select", "status-select"].forEach(id => byId(id).addEventListener("change", renderCalls));
      byId("result-sort").addEventListener("click", () => {
        resultOrder = resultOrder === "descending" ? "ascending" : "descending";
        byId("result-heading").setAttribute("aria-sort", resultOrder);
        byId("result-sort").querySelector("span").textContent = resultOrder === "descending" ? "↓" : "↑";
        renderCalls();
      });
      if (initialDate) {
        sel.value = initialDate;
        await loadDate(initialDate, indexDoc);
      }
    } catch {
      byId("ledger-status-pill").textContent = "Ledger unavailable";
      byId("file-cors-note").textContent =
        "Opened over file://? Serve this directory over HTTP (e.g., python3 -m http.server) or GitHub Pages to load JSON.";
    }
  }

  init();
})();
