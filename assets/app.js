(function () {
  const SEAT_ORDER = ["claude", "codex", "gemini", "grok"];
  const SEAT_LABELS = {claude: "Claude", codex: "GPT", gemini: "Gemini", grok: "Grok"};
  let currentEpisode = null;

  function seatLabel(seat) {
    return SEAT_LABELS[seat];
  }

  function esc(val) {
    return String(val ?? "").replace(/[&<>\"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    }[c]));
  }

  function fmtPct(val) {
    if (val === null || val === undefined || val === "") return "—";
    const num = Number(val);
    if (!Number.isFinite(num)) return "—";
    return (num * 100).toFixed(2) + "%";
  }

  function renderStandings(indexDoc) {
    const standings = indexDoc.standings || {};
    const seats = standings.seats || {};
    const grid = document.getElementById("seats-grid");
    const banner = document.getElementById("pending-banner");
    document.getElementById("tie-rule-tag").textContent = "tie_rule: " + (standings.tie_rule || "gt_zero");

    const totalSettled = SEAT_ORDER.reduce((acc, s) => acc + ((seats[s] && seats[s].settled_eligible_n) || 0), 0);
    if (totalSettled === 0) {
      banner.hidden = false;
      banner.textContent = "Pre-settlement window active: 0 settled outcomes so far. All eligible 5-session calls remain pending T+5 market close.";
    } else {
      banner.hidden = true;
    }

    grid.innerHTML = SEAT_ORDER.map((seat) => {
      const s = seats[seat] || {};
      const settled = s.settled_eligible_n || 0;
      const winRate = settled > 0 ? fmtPct(s.win_rate) : "0 settled";
      const meanRet = settled > 0 ? fmtPct(s.mean_abs_return) : "Pending T+5";
      return `
        <div class="seat-card seat-${esc(seat)}">
          <div class="seat-title"><span>${esc(seatLabel(seat))}</span><span>${settled} settled</span></div>
          <div class="seat-metric">${esc(winRate)}</div>
          <div class="seat-sub">Mean 5D Return: ${esc(meanRet)} · Pending: ${esc(s.pending_n || 0)} · Voided: ${esc(s.void_n || 0)}</div>
        </div>
      `;
    }).join("");
  }

  function renderCrypto(indexDoc, epDoc, summary, directory, shaStatus) {
    const lsha = indexDoc.ledger_sha256 || {};
    document.getElementById("episode-window-tag").textContent = `${epDoc.t1_open_date} → ${epDoc.t5_close_date}`;
    document.getElementById("cli-date").textContent = epDoc.run_date;
    document.getElementById("crypto-grid").innerHTML = `
      <div class="crypto-box"><div class="crypto-label">Locked Picks · ${esc(epDoc.rules_version)}</div><div class="crypto-val">${esc(summary.picks_commit_sha256)}</div>
        <p>${esc(shaStatus)}</p>
        <a href="${directory}/picks_commit.json" download>Commitment JSON</a> ·
        <a href="${directory}/picks_commit.sha256" download>Checksum</a></div>
      <div class="crypto-box"><div class="crypto-label">OpenTimestamps</div>
        <p>${esc(summary.ots_status)} · ${summary.ots_proof_file === "picks_commit.sha256.ots" ? "Attachment listed" : "No attachment listed"}</p>
        ${summary.ots_proof_file === "picks_commit.sha256.ots" ? `<a href="${directory}/picks_commit.sha256.ots" download>Download OTS</a>` : ""}
        <p>Timestamp evidence depends on the actual OTS verification result.</p></div>
      <div class="crypto-box"><div class="crypto-label">Public Forecasts Ledger SHA-256</div><div class="crypto-val">${esc(lsha.forecasts || "—")}</div></div>
      <div class="crypto-box"><div class="crypto-label">Public Settlements Ledger SHA-256</div><div class="crypto-val">${esc(lsha.settlements || "—")}</div></div>
    `;
  }

  function renderCalls() {
    if (!currentEpisode) return;
    const seatF = document.getElementById("seat-select").value;
    const sideF = document.getElementById("side-select").value;
    const statusF = document.getElementById("status-select").value;

    const rows = (currentEpisode.calls || []).filter((c) => {
      if (seatF !== "all" && c.seat_id !== seatF) return false;
      if (sideF !== "all" && c.side !== sideF) return false;
      if (statusF !== "all") {
        const eff = c.settlement_status || c.status;
        if (statusF === "settled" && eff !== "settled") return false;
        if (statusF === "pending" && eff !== "pending") return false;
        if (statusF === "void_ineligible" && c.pick_eligible !== false) return false;
      }
      return true;
    });

    const tbody = document.getElementById("calls-tbody");
    tbody.innerHTML = rows.map((c) => {
      const sideCls = c.side === "bullish" ? "badge-bull" : "badge-bear";
      const eligBadge = c.pick_eligible === false
        ? `<span class="badge badge-void">VOID · 0 WT (${esc(c.void_detail || c.void_reason || "ineligible")})</span>`
        : `<span class="badge badge-ok">ELIGIBLE (0.1)</span>`;
      const outcomeTxt = c.settlement_status === "settled"
        ? `${c.win ? "WIN" : "LOSS"} (${fmtPct(c.signed_return)})`
        : (c.pick_eligible === false ? "Excluded (0 weight)" : "Pending T+5");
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
          <td>${esc(outcomeTxt)}</td>
          <td>${claimsHtml}</td>
        </tr>
      `;
    }).join("");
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
    const selector = document.getElementById("date-select");
    const directory = `./data/episodes/${encodeURIComponent(runDate)}`;
    const summary = indexDoc.dates.find(d => d.run_date === runDate);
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
        verified = checksum === digest + "  picks_commit.json\n" &&
          locked.run_date === runDate && episode.run_date === runDate && manifest.run_date === runDate &&
          locked.schema_version === "route_b.picks_commit.v1" &&
          [summary.picks_commit_sha256, manifest.picks_commit_sha256, episode.picks_commit_sha256].every(d => d === digest) &&
          [summary.calls_sha256, manifest.calls_sha256].every(d => d === callsDigest);
        status = verified ? "SHA-256 verified" : "SHA-256 verification failed";
      }
      if (selector.value !== runDate) return;
      renderCrypto(indexDoc, episode, summary, directory, status);
      currentEpisode = verified ? episode : null;
      document.getElementById("calls-tbody").textContent = "";
      renderCalls();
    } catch (err) {
      if (selector.value !== runDate) return;
      currentEpisode = null;
      document.getElementById("calls-tbody").textContent = "";
      document.getElementById("crypto-grid").textContent = "Unable to load verification files for this date.";
    }
  }

  async function init() {
    try {
      const resp = await fetch("./data/index.json");
      const indexDoc = await resp.json();
      document.getElementById("ledger-status-pill").textContent =
        `${(indexDoc.dates || []).length} Locked Sessions · Updated ${indexDoc.generated_at_utc}`;
      renderStandings(indexDoc);

      const sel = document.getElementById("date-select");
      const dates = indexDoc.dates || [];
      sel.innerHTML = dates.map((d) => `<option value="${esc(d.run_date)}">${esc(d.run_date)} (${d.active_n} active)</option>`).join("");

      const params = new URLSearchParams(window.location.search);
      const requested = params.get("date");
      const initialDate = dates.some((d) => d.run_date === requested) ? requested : (dates[0] && dates[0].run_date);
      if (initialDate) {
        sel.value = initialDate;
        await loadDate(initialDate, indexDoc);
      }

      sel.addEventListener("change", () => loadDate(sel.value, indexDoc));
      document.getElementById("seat-select").addEventListener("change", renderCalls);
      document.getElementById("side-select").addEventListener("change", renderCalls);
      document.getElementById("status-select").addEventListener("change", renderCalls);
    } catch (err) {
      document.getElementById("ledger-status-pill").textContent = "Ledger fetch blocked";
      document.getElementById("file-cors-note").textContent =
        "Opened over file://? Serve this directory over HTTP (e.g., python3 -m http.server) or GitHub Pages to load JSON.";
    }
  }

  init();
})();
