/* ==========================================================================
   CricLive — Interactive SPA & Dual-Match Live Cricket Scorer
   Authorised Password: 2590
   ========================================================================== */

(function () {
  "use strict";

  var E = window.CricEngine;
  var ADMIN_PW = window.CRIC_ADMIN_PASSWORD || "2590";
  var STORAGE_KEY = "criclive_store_v3";
  var LEGACY_KEY = "criclive_mdl_v2";
  var ACTIVE_TID_KEY = "criclive_active_tid";
  var SESSION_PW_KEY = "criclive_admin_pw";

  var ui = {
    store: null,
    activeTournamentId: null,
    activeTab: "matches",
    matchFilter: "all",
    selectedScorecardMatchId: null,
    selectedInningsIdx: 0,
    leaderTab: "runs",
    leaderSearch: "",
    leaderTeamFilter: "all",
    expandedTeamIds: {},
    adminTab: "scorer",
    activeScorerMatchId: null,
    isAdmin: sessionStorage.getItem(SESSION_PW_KEY) === ADMIN_PW,
    serverMode: false,
    pollTimer: null,
    bc: typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("criclive_sync") : null,
    needsNextBatterForMatch: null,
    needsNextBowlerForMatch: null
  };

  function getActiveTournament() {
    if (!ui.store || !Array.isArray(ui.store.tournaments) || !ui.store.tournaments.length) return null;
    var found = ui.store.tournaments.find(function (t) { return t.id === ui.activeTournamentId; });
    if (!found) {
      found = ui.store.tournaments[0];
      ui.activeTournamentId = found.id;
    }
    return found;
  }

  // Keep ui.state pointing seamlessly to the currently selected tournament
  Object.defineProperty(ui, "state", {
    get: function () { return getActiveTournament(); },
    set: function (val) {
      if (!ui.store) ui.store = E.createMultiSeedStore();
      if (val && Array.isArray(val.tournaments)) {
        ui.store = E.normalizeStore(val);
        return;
      }
      var tr = getActiveTournament();
      if (tr && val && val.tournament) {
        var idx = ui.store.tournaments.indexOf(tr);
        val.id = val.id || tr.id;
        ui.store.tournaments[idx] = val;
        ui.activeTournamentId = val.id;
      }
    }
  });

  /* ---------- Utilities ---------- */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg, type) {
    var stack = document.getElementById("toastStack");
    if (!stack) return;
    var el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(function () {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(function () { el.remove(); }, 260);
    }, 2600);
  }

  function openModal(title, bodyHtml, footHtml) {
    var backdrop = document.getElementById("modalBackdrop");
    var card = document.getElementById("modalCard");
    card.innerHTML =
      '<div class="modal-head"><h2>' + esc(title) + '</h2>' +
      '<button class="modal-close" type="button" id="modalCloseBtn" aria-label="Close">&times;</button></div>' +
      '<div class="modal-body">' + bodyHtml + "</div>" +
      (footHtml ? '<div class="modal-foot">' + footHtml + "</div>" : "");
    backdrop.classList.remove("hidden");
    var closeBtn = document.getElementById("modalCloseBtn");
    if (closeBtn) closeBtn.onclick = closeModal;
  }

  function closeModal() {
    document.getElementById("modalBackdrop").classList.add("hidden");
    document.getElementById("modalCard").innerHTML = "";
  }

  /* ---------- Persistence & Multi-Device Live Sync ---------- */
  function getUrlTournamentId() {
    try {
      var params = new URLSearchParams(location.search || "");
      return params.get("t") || "";
    } catch (e) {
      return "";
    }
  }

  function selectTournament(tid, skipRender) {
    if (!ui.store || !Array.isArray(ui.store.tournaments)) return;
    var target = ui.store.tournaments.find(function (t) { return t.id === tid; });
    if (!target) return;
    ui.activeTournamentId = target.id;
    try { localStorage.setItem(ACTIVE_TID_KEY, target.id); } catch (e) {}
    ui.selectedScorecardMatchId = null;
    ui.activeScorerMatchId = null;
    ui.expandedTeamIds = {};
    ui.leaderTeamFilter = "all";
    ui.needsNextBatterForMatch = null;
    ui.needsNextBowlerForMatch = null;
    ensureDefaultSelections();
    if (!skipRender) renderAll();
  }

  function loadLocalStore() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return E.normalizeStore(JSON.parse(raw));
      }
      var legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) {
        var migrated = E.normalizeStore(JSON.parse(legacy));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
        return migrated;
      }
    } catch (err) { /* ignore */ }
    var seed = E.createMultiSeedStore();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }

  function saveState(scope, matchId) {
    var now = Date.now();
    var tr = getActiveTournament();
    if (tr) tr.updatedAt = now;
    if (ui.store) ui.store.updatedAt = now;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ui.store));
    } catch (e) { /* storage full */ }

    if (ui.bc) {
      try {
        ui.bc.postMessage({ type: "store_update", updatedAt: now });
      } catch (e) { /* ignore */ }
    }

    if (ui.serverMode && ui.isAdmin && scope !== "skipServer") {
      var pw = sessionStorage.getItem(SESSION_PW_KEY) || "";
      var endpoint = "/api/state";
      var payload = ui.store;

      if (scope === "match" && tr && matchId) {
        var mObj = (tr.matches || []).find(function (m) { return m.id === matchId; });
        if (mObj) {
          endpoint = "/api/match/" + encodeURIComponent(tr.id) + "/" + encodeURIComponent(matchId);
          payload = mObj;
        }
      } else if (scope === "tournament" && tr) {
        endpoint = "/api/tournament/" + encodeURIComponent(tr.id);
        payload = tr;
      }

      fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Password": pw
        },
        body: JSON.stringify(payload)
      }).then(function (res) {
        if (!res.ok) {
          showToast("Server rejected save (check password 2590)", "error");
        }
        updateSyncBadge(res.ok ? "server" : "error");
      }).catch(function () {
        updateSyncBadge("local");
      });
    }
  }

  function updateSyncBadge(mode) {
    var badge = document.getElementById("syncBadge");
    var text = document.getElementById("syncText");
    if (!badge || !text) return;
    if (mode === "server") {
      badge.classList.remove("offline");
      text.textContent = "LIVE SERVER";
    } else if (mode === "error") {
      badge.classList.add("offline");
      text.textContent = "SYNC WARN";
    } else {
      badge.classList.remove("offline");
      text.textContent = "LIVE SYNC";
    }
  }

  function initSync() {
    ui.store = loadLocalStore();
    var urlTid = getUrlTournamentId();
    var savedTid = "";
    try { savedTid = localStorage.getItem(ACTIVE_TID_KEY) || ""; } catch (e) {}
    var pickTid = urlTid || savedTid || ui.store.activeTournamentId;
    if (pickTid && ui.store.tournaments.some(function (t) { return t.id === pickTid; })) {
      ui.activeTournamentId = pickTid;
    } else {
      ui.activeTournamentId = ui.store.tournaments[0].id;
    }
    ensureDefaultSelections();
    renderAll();

    // Cross-tab instant live sync (works even from file://)
    if (ui.bc) {
      ui.bc.onmessage = function () {
        if (!ui.serverMode) {
          ui.store = loadLocalStore();
          ensureDefaultSelections();
          renderAll();
        }
      };
    }
    window.addEventListener("storage", function (ev) {
      if (ev.key === STORAGE_KEY && !ui.serverMode) {
        ui.store = loadLocalStore();
        ensureDefaultSelections();
        renderAll();
      }
    });

    // Detect if served by live HTTP server (server.ps1)
    if (location.protocol === "http:" || location.protocol === "https:") {
      fetch("/api/state", { cache: "no-store" })
        .then(function (r) {
          if (!r.ok) throw new Error("no api");
          return r.json();
        })
        .then(function (remote) {
          ui.serverMode = true;
          if (remote && (Array.isArray(remote.tournaments) || (remote.tournament && Array.isArray(remote.teams)))) {
            ui.serverNeedsSeed = false;
            ui.store = E.normalizeStore(remote);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(ui.store));
            if (urlTid && ui.store.tournaments.some(function (t) { return t.id === urlTid; })) {
              ui.activeTournamentId = urlTid;
            }
            ensureDefaultSelections();
          } else {
            ui.serverNeedsSeed = true;
          }
          updateSyncBadge("server");
          renderAll();
          startServerPolling();
        })
        .catch(function () {
          ui.serverMode = false;
          updateSyncBadge("local");
        });
    } else {
      updateSyncBadge("local");
    }
  }

  function startServerPolling() {
    if (ui.pollTimer) clearInterval(ui.pollTimer);
    ui.pollTimer = setInterval(function () {
      fetch("/api/state", { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (remote) {
          if (remote && remote.updatedAt && remote.updatedAt > (ui.store.updatedAt || 0)) {
            var activeTag = (document.activeElement && document.activeElement.tagName) || "";
            if (ui.isAdmin && ui.activeTab === "admin" && ui.adminTab !== "scorer" &&
                (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT")) {
              return;
            }
            ui.store = E.normalizeStore(remote);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(ui.store));
            ensureDefaultSelections();
            renderAll();
          }
        })
        .catch(function () { /* silent retry */ });
    }, 1200);
  }

  function ensureDefaultSelections() {
    var matches = ui.state.matches || [];
    if (!ui.selectedScorecardMatchId || !matches.some(function (m) { return m.id === ui.selectedScorecardMatchId; })) {
      var live = matches.find(function (m) { return m.status === "live"; });
      var comp = matches.find(function (m) { return m.status === "completed"; });
      var pick = live || comp || matches[0];
      ui.selectedScorecardMatchId = pick ? pick.id : null;
      if (pick && pick.innings && pick.innings.length) {
        ui.selectedInningsIdx = pick.currentInningsIndex || 0;
      }
    }
    var liveMatches = matches.filter(function (m) { return m.status === "live"; });
    if (!ui.activeScorerMatchId || !liveMatches.some(function (m) { return m.id === ui.activeScorerMatchId; })) {
      ui.activeScorerMatchId = liveMatches[0] ? liveMatches[0].id : null;
    }
  }

  /* ---------- Auth (Password: 2590) ---------- */
  function openLoginModal() {
    openModal(
      "Authorised Scorer Login",
      '<p style="margin-top:0;color:var(--text-secondary);font-size:13px;">Enter the tournament authorisation password to update live matches, fixtures, teams, players, and overs.</p>' +
      '<form id="loginForm">' +
      '<div class="form-field">' +
      '<label for="pwInput">Authorisation Password</label>' +
      '<input class="form-control" id="pwInput" type="password" inputmode="numeric" placeholder="Enter password" autocomplete="off" autofocus />' +
      '</div>' +
      '<div id="loginError" style="color:var(--live-red);font-size:12.5px;font-weight:600;margin-top:8px;"></div>' +
      '</form>',
      '<button class="btn" type="button" id="loginCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="loginForm">Unlock Admin</button>'
    );
    var pwInput = document.getElementById("pwInput");
    setTimeout(function () { if (pwInput) pwInput.focus(); }, 60);
    document.getElementById("loginCancelBtn").onclick = closeModal;
    document.getElementById("loginForm").onsubmit = function (e) {
      e.preventDefault();
      var val = (pwInput.value || "").trim();
      if (val === ADMIN_PW) {
        ui.isAdmin = true;
        sessionStorage.setItem(SESSION_PW_KEY, val);
        closeModal();
        showToast("Admin & Live Scorer unlocked!", "info");
        if (ui.serverMode && ui.serverNeedsSeed) {
          ui.serverNeedsSeed = false;
          saveState();
        }
        switchTab("admin");
        renderHeader();
        renderAll();
      } else {
        document.getElementById("loginError").textContent = "Incorrect password. Please try again.";
        pwInput.select();
      }
    };
  }

  function logoutAdmin() {
    ui.isAdmin = false;
    sessionStorage.removeItem(SESSION_PW_KEY);
    if (ui.activeTab === "admin") ui.activeTab = "matches";
    showToast("Locked back to Live Viewer mode");
    renderAll();
  }

  /* ---------- Navigation & Header ---------- */
  function switchTab(tab) {
    if (tab === "admin" && !ui.isAdmin) {
      openLoginModal();
      return;
    }
    ui.activeTab = tab;
    document.querySelectorAll(".nav-tab, .mob-nav-tab").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    document.querySelectorAll(".tab-panel").forEach(function (panel) {
      panel.classList.toggle("active", panel.id === "panel-" + tab);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
    renderAll();
  }

  function renderHeader() {
    var t = ui.state.tournament || {};
    document.getElementById("tournamentName").textContent = t.name || "Cricket Tournament";
    document.getElementById("tournamentMeta").textContent =
      (t.subtitle || "Group A & Group B") + " · Default " + (t.defaultOvers || 5) + " Overs · Win = " + (t.pointsPerWin || 2) + " pts";

    var liveCount = (ui.state.matches || []).filter(function (m) { return m.status === "live"; }).length;
    var chip = document.getElementById("liveCounterChip");
    if (liveCount > 0) {
      chip.classList.remove("hidden");
      document.getElementById("liveCounterText").textContent = liveCount + " Live";
    } else {
      chip.classList.add("hidden");
    }

    var authBtn = document.getElementById("authBtn");
    var authLabel = document.getElementById("authBtnLabel");
    var adminNavTab = document.getElementById("adminNavTab");
    var mobAdminNavTab = document.getElementById("mobAdminNavTab");
    var newSeriesBtn = document.getElementById("newSeriesQuickBtn");
    var footerMode = document.getElementById("footerModeText");
    if (ui.isAdmin) {
      authBtn.classList.add("unlocked");
      authLabel.textContent = "Lock Admin";
      adminNavTab.classList.remove("hidden");
      if (mobAdminNavTab) mobAdminNavTab.classList.remove("hidden");
      if (newSeriesBtn) newSeriesBtn.classList.remove("hidden");
      footerMode.textContent = "Authorised Scorer Mode · Editing enabled";
    } else {
      authBtn.classList.remove("unlocked");
      authLabel.textContent = "Log In";
      adminNavTab.classList.add("hidden");
      if (mobAdminNavTab) mobAdminNavTab.classList.add("hidden");
      if (newSeriesBtn) newSeriesBtn.classList.add("hidden");
      footerMode.textContent = "Viewer Mode · Read-only live updates";
    }

    var switcher = document.getElementById("tournamentSwitcher");
    if (switcher && ui.store && Array.isArray(ui.store.tournaments)) {
      switcher.innerHTML = ui.store.tournaments.map(function (tr) {
        var liveN = (tr.matches || []).filter(function (m) { return m.status === "live"; }).length;
        var label = (tr.tournament && tr.tournament.name ? tr.tournament.name : "Tournament") + (liveN ? " (● " + liveN + " Live)" : "");
        return '<option value="' + esc(tr.id) + '"' + (tr.id === ui.activeTournamentId ? " selected" : "") + ">" + esc(label) + "</option>";
      }).join("");
    }

    document.querySelectorAll(".nav-tab, .mob-nav-tab").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.tab === ui.activeTab);
    });
    document.querySelectorAll(".tab-panel").forEach(function (panel) {
      panel.classList.toggle("active", panel.id === "panel-" + ui.activeTab);
    });
  }

  /* ---------- Small HTML Helpers ---------- */
  function teamChip(team, sizeMode) {
    if (!team) return '<span class="team-chip" style="background:#666">?</span>';
    if (team.logo) {
      var extra = sizeMode === "lg" ? " team-logo-lg" : (sizeMode === "banner" ? " team-logo-banner" : (sizeMode === true ? " team-logo-lg" : ""));
      return '<img class="team-logo-img' + extra + '" src="' + esc(team.logo) + '" alt="' + esc(team.code || team.name) + '" title="' + esc(team.name) + '" onerror="this.style.display=\'none\'" />';
    }
    return '<span class="team-chip' + (sizeMode ? " team-chip-lg" : "") + '" style="background:' + esc(team.color || "#009270") + '">' + esc(team.code || team.name.slice(0, 3).toUpperCase()) + "</span>";
  }

  function buildPhotoFallbackAttr(name) {
    var svgUrl = E.getPlayerAvatarSvg(name);
    // Try lh3.googleusercontent.com once if drive.google.com thumbnail fails, then fall back to SVG avatar
    return 'referrerpolicy="no-referrer" data-fallback-svg="' + esc(svgUrl) + '" onerror="if(!this.dataset.triedLh3 && this.src.indexOf(\'drive.google.com/thumbnail?id=\')!==-1){this.dataset.triedLh3=\'1\';var m=this.src.match(/id=([^&]+)/);if(m){this.src=\'https://lh3.googleusercontent.com/d/\'+m[1]+\'=w400\';return;}}this.onerror=null;this.src=this.dataset.fallbackSvg;"';
  }

  function renderPlayerPhotoImg(playerOrName, cls) {
    var name = (playerOrName && typeof playerOrName === "object") ? playerOrName.name : String(playerOrName || "Player");
    var src = E.getPlayerPhoto(playerOrName);
    return '<img class="' + esc(cls || "player-mini-avatar") + '" src="' + esc(src) + '" alt="' + esc(name) + '" loading="lazy" ' + buildPhotoFallbackAttr(name) + " />";
  }

  function openPlayerPhotoModal(teamId, playerId) {
    var team = E.getTeam(ui.state, teamId);
    var player = E.getPlayer(team, playerId);
    if (!player) {
      // Fallback search across all teams by playerId
      (ui.state.teams || []).some(function (t) {
        var found = E.getPlayer(t, playerId);
        if (found) { team = t; player = found; return true; }
        return false;
      });
    }
    if (!player) return;

    var prof = E.getPlayerProfile(player.name) || {};
    var role = player.role || prof.role || "";
    var age = player.age || prof.age || "";
    var hand = player.handedness || prof.hand || "";
    var bowl = player.bowlingStyle || prof.bowl || "";

    var lb = E.computeLeaderboard(ui.state);
    var stats = lb.all.find(function (r) { return r.id === player.id; }) || {
      matches: 0, runs: 0, ballsFaced: 0, fours: 0, sixes: 0, batSR: 0,
      wickets: 0, oversText: "0.0", bowlEco: 0, catches: 0, runOuts: 0, stumpings: 0, hsText: "—"
    };

    var tags = [];
    if (player.isCaptain) tags.push("Captain (c)");
    if (player.isWK) tags.push("Wicketkeeper (wk)");

    var bioPills = [];
    if (role) bioPills.push(role);
    if (age) bioPills.push("Age " + age);
    if (hand) bioPills.push(hand);
    if (bowl) bioPills.push(bowl);
    tags.forEach(function (tg) { bioPills.push(tg); });

    var adminPhotoEditor = ui.isAdmin
      ? '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-light);">' +
        '<div class="pad-group-label">Admin: Update Player Photo</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '<input class="form-control" id="ppPhotoUrl" style="flex:1;min-width:160px;" placeholder="Paste Google Drive / image URL..." value="' + esc(player.photo || prof.photo || "") + '" />' +
        '<button class="btn btn-primary btn-sm" type="button" id="ppSaveUrlBtn">Save URL</button>' +
        '<label class="btn btn-sm" style="cursor:pointer;">Upload<input type="file" id="ppFileInp" accept="image/*" class="hidden" /></label>' +
        "</div></div>"
      : "";

    openModal(
      "Player Profile",
      '<div class="player-profile-hero">' +
      renderPlayerPhotoImg(player, "player-profile-photo") +
      '<h3 class="player-profile-name">' + esc(player.name) + "</h3>" +
      (team ? '<div class="player-profile-team">' + teamChip(team) + "<span>" + esc(team.name) + "</span></div>" : "") +
      (bioPills.length ? '<div class="player-bio-pills">' + bioPills.map(function (b) { return '<span class="player-bio-pill">' + esc(b) + "</span>"; }).join("") + "</div>" : "") +
      "</div>" +
      '<div class="player-stats-grid">' +
      '<div class="player-stat-box"><strong>' + stats.matches + "</strong><span>Matches</span></div>" +
      '<div class="player-stat-box"><strong>' + stats.runs + "</strong><span>Runs (HS " + esc(stats.hsText) + ")</span></div>" +
      '<div class="player-stat-box"><strong>' + stats.batSR.toFixed(1) + "</strong><span>Strike Rate</span></div>" +
      '<div class="player-stat-box"><strong>' + stats.wickets + "</strong><span>Wickets</span></div>" +
      '<div class="player-stat-box"><strong>' + esc(stats.oversText) + "</strong><span>Overs</span></div>" +
      '<div class="player-stat-box"><strong>' + (stats.catches + stats.runOuts + stats.stumpings) + "</strong><span>Catches / RO</span></div>" +
      "</div>" +
      adminPhotoEditor,
      '<button class="btn btn-primary" type="button" id="ppCloseBtn">Close</button>'
    );

    document.getElementById("ppCloseBtn").onclick = closeModal;
    if (ui.isAdmin) {
      var saveUrlBtn = document.getElementById("ppSaveUrlBtn");
      var urlInp = document.getElementById("ppPhotoUrl");
      var fileInp = document.getElementById("ppFileInp");
      if (saveUrlBtn) {
        saveUrlBtn.onclick = function () {
          player.photo = (urlInp.value || "").trim();
          saveState();
          showToast("Player photo updated!");
          openPlayerPhotoModal(team ? team.id : "", player.id);
          renderAll();
        };
      }
      if (fileInp) {
        fileInp.onchange = function () {
          var f = fileInp.files && fileInp.files[0];
          if (!f) return;
          var rd = new FileReader();
          rd.onload = function () {
            player.photo = rd.result;
            saveState();
            showToast("Player photo uploaded!");
            openPlayerPhotoModal(team ? team.id : "", player.id);
            renderAll();
          };
          rd.readAsDataURL(f);
        };
      }
    }
  }

  function renderBallPills(balls) {
    if (!balls || !balls.length) {
      return '<span style="font-size:11.5px;color:var(--text-muted);font-weight:500;">No balls yet</span>';
    }
    return balls.map(function (bl) {
      var lbl = bl.badgeLabel || E.ballBadgeLabel(bl);
      var cls = bl.badgeClass || E.ballBadgeClass(bl);
      return '<span class="ball-pill ' + cls + '" title="' + esc(bl.commentary || "") + '">' + esc(lbl) + "</span>";
    }).join("");
  }

  function getTeamInningsScore(match, teamId) {
    var inns = match.innings || [];
    for (var i = 0; i < inns.length; i++) {
      if (inns[i] && inns[i].battingTeamId === teamId) {
        return { index: i, summary: E.computeInnings(inns[i], ui.state), innings: inns[i] };
      }
    }
    return null;
  }

  /* ==========================================================================
     VIEW 1: MATCHES (Shows Dual Simultaneous Live Matches Side-by-Side!)
     ========================================================================== */
  function renderMatchesView() {
    var container = document.getElementById("matchesView");
    var matches = (ui.state.matches || []).slice();
    var liveMatches = matches.filter(function (m) { return m.status === "live"; });
    var upcomingMatches = matches.filter(function (m) { return m.status === "upcoming"; });
    var completedMatches = matches.filter(function (m) { return m.status === "completed"; });
    var playoffMatches = matches.filter(function (m) { return E.isPlayoffMatch(m); });

    var html = "";

    // Always showcase LIVE matches prominently when viewing All or Live
    if ((ui.matchFilter === "all" || ui.matchFilter === "live") && liveMatches.length > 0) {
      html +=
        '<div class="section-heading">' +
        '<h2 class="section-title"><span class="badge badge-live">Live Now</span> ' +
        (liveMatches.length > 1 ? liveMatches.length + " Matches In Progress Simultaneously" : "1 Match In Progress") +
        "</h2>" +
        (ui.isAdmin && liveMatches.length > 1
          ? '<button class="btn btn-primary btn-sm" type="button" data-action="go-scorer" data-id="' + esc(liveMatches[0].id) + '">Open Dual-Match Scorer</button>'
          : "") +
        "</div>";
      html += '<div class="matches-grid' + (liveMatches.length === 1 ? " single-col" : "") + '">';
      html += liveMatches.map(renderMatchCard).join("");
      html += "</div>";
    }

    var filterKeys = playoffMatches.length > 0
      ? ["all", "live", "playoffs", "upcoming", "completed"]
      : ["all", "live", "upcoming", "completed"];

    // Filter Pills
    html +=
      '<div class="section-heading" style="margin-top:18px;">' +
      '<div class="pill-group">' +
      filterKeys.map(function (f) {
        var count = f === "all" ? matches.length
          : f === "live" ? liveMatches.length
          : f === "playoffs" ? playoffMatches.length
          : f === "upcoming" ? upcomingMatches.length
          : completedMatches.length;
        var label = f.charAt(0).toUpperCase() + f.slice(1) + " (" + count + ")";
        return '<button class="pill-btn' + (ui.matchFilter === f ? " active" : "") + '" data-action="filter-matches" data-filter="' + f + '" type="button">' + label + "</button>";
      }).join("") +
      "</div>" +
      (ui.isAdmin ? '<button class="btn btn-primary btn-sm" type="button" data-action="go-fixtures">+ Add Fixture</button>' : "") +
      "</div>";

    var listToShow = [];
    if (ui.matchFilter === "all") listToShow = upcomingMatches.concat(completedMatches);
    else if (ui.matchFilter === "live") listToShow = []; // already shown above
    else if (ui.matchFilter === "playoffs") listToShow = playoffMatches;
    else if (ui.matchFilter === "upcoming") listToShow = upcomingMatches;
    else listToShow = completedMatches;

    if (matches.length === 0) {
      html +=
        '<div class="empty-state"><h3>No matches scheduled yet</h3>' +
        "<p>Log in as authorised scorer (Admin) to create teams, players, and match fixtures.</p></div>";
    } else if (ui.matchFilter === "live" && liveMatches.length === 0) {
      html += '<div class="empty-state"><h3>No live matches right now</h3><p>Start an upcoming fixture from the Admin Panel to begin live ball-by-ball scoring.</p></div>';
    } else if (ui.matchFilter === "all" && playoffMatches.length > 0) {
      var poNonLive = playoffMatches.filter(function (m) { return m.status !== "live"; });
      var lgNonLive = listToShow.filter(function (m) { return !E.isPlayoffMatch(m); });
      if (poNonLive.length > 0) {
        html += '<div class="section-heading"><h2 class="section-title"><span class="badge badge-playoff">Playoffs</span> Knockout Fixtures</h2></div>';
        html += '<div class="matches-grid">' + poNonLive.map(renderMatchCard).join("") + "</div>";
      }
      if (lgNonLive.length > 0) {
        html += '<div class="section-heading"><h2 class="section-title">League Matches</h2></div>';
        html += '<div class="matches-grid">' + lgNonLive.map(renderMatchCard).join("") + "</div>";
      }
    } else if (listToShow.length > 0) {
      html += '<div class="matches-grid">' + listToShow.map(renderMatchCard).join("") + "</div>";
    } else if (ui.matchFilter !== "all" && ui.matchFilter !== "live") {
      html += '<div class="empty-state"><h3>No ' + esc(ui.matchFilter) + ' matches</h3></div>';
    }

    container.innerHTML = html;
  }

  function renderMatchCard(match) {
    var t1 = E.getTeam(ui.state, match.team1Id);
    var t2 = E.getTeam(ui.state, match.team2Id);
    var s1 = getTeamInningsScore(match, match.team1Id);
    var s2 = getTeamInningsScore(match, match.team2Id);
    var curInn = match.innings && match.innings[match.currentInningsIndex];
    var curSummary = curInn ? E.computeInnings(curInn, ui.state) : null;
    var statusBadge = match.status === "live"
      ? '<span class="badge badge-live">Live</span>'
      : match.status === "completed"
        ? '<span class="badge badge-completed">Completed</span>'
        : '<span class="badge badge-upcoming">Upcoming</span>';

    // Order display: batting-first team on top if innings started
    var firstTeam = t1, secondTeam = t2, firstScore = s1, secondScore = s2;
    var firstLabel = t1 ? t1.name : (match.team1Label || "TBD");
    var secondLabel = t2 ? t2.name : (match.team2Label || "TBD");
    if (match.innings && match.innings[0] && match.innings[0].battingTeamId === match.team2Id) {
      firstTeam = t2; secondTeam = t1; firstScore = s2; secondScore = s1;
      firstLabel = t2 ? t2.name : (match.team2Label || "TBD");
      secondLabel = t1 ? t1.name : (match.team1Label || "TBD");
    }

    function scoreMarkup(scObj) {
      if (!scObj) return '<span class="match-team-score yet-to-bat">' + (match.status === "upcoming" ? "" : "Yet to bat") + "</span>";
      return '<span class="match-team-score">' + scObj.summary.runs + "-" + scObj.summary.wickets +
        '<span class="overs-inline">(' + scObj.summary.oversText + ")</span></span>";
    }

    var isBatting1 = match.status === "live" && curInn && firstTeam && curInn.battingTeamId === firstTeam.id;
    var isBatting2 = match.status === "live" && curInn && secondTeam && curInn.battingTeamId === secondTeam.id;

    var liveMini = "";
    if (match.status === "live" && curInn && curSummary) {
      var striker = curSummary.batterMap[curInn.strikerId];
      var nonStriker = curSummary.batterMap[curInn.nonStrikerId];
      var bowler = curSummary.bowlerMap[curInn.currentBowlerId];
      var overDisplay = curSummary.currentOverBalls.length > 0
        ? curSummary.currentOverBalls
        : (curSummary.overs.length ? curSummary.overs[curSummary.overs.length - 1].balls : []);
      var overLabel = curSummary.currentOverBalls.length > 0
        ? "OV " + (Math.floor(curSummary.legalBalls / 6) + 1)
        : (curSummary.overs.length ? "LAST OV " + curSummary.overs[curSummary.overs.length - 1].number : "THIS OV");

      var batterText = [];
      if (striker && !striker.isOut) batterText.push("<strong>" + esc(striker.name) + "*</strong> " + striker.runs + "(" + striker.balls + ")");
      if (nonStriker && !nonStriker.isOut) batterText.push(esc(nonStriker.name) + " " + nonStriker.runs + "(" + nonStriker.balls + ")");

      var isNextPower = curSummary.legalBalls % 6 === 2 && curSummary.legalBalls < (Number(match.overs) || 6) * 6;
      liveMini =
        '<div class="match-live-strip">' +
        '<div class="match-crease-mini">' +
        "<span>" + (batterText.join(" · ") || "Select batters") + "</span>" +
        '<span>' + (bowler ? esc(bowler.name) + " <strong>" + bowler.wickets + "-" + bowler.runs + "</strong> (" + bowler.oversText + ")" : "") + "</span>" +
        "</div>" +
        '<div class="match-over-row">' +
        "<span>" + overLabel + ":</span>" +
        '<div class="ball-strip">' + renderBallPills(overDisplay) + "</div>" +
        (isNextPower ? '<span class="power-ball-chip">⚡ Power Ball</span>' : "") +
        '<span style="margin-left:auto;color:var(--text-secondary);">CRR ' + curSummary.runRate + "</span>" +
        "</div>" +
        "</div>";
    }

    var actionBtns = "";
    if (match.status !== "upcoming") {
      actionBtns += '<button class="btn btn-sm" type="button" data-action="open-scorecard" data-id="' + esc(match.id) + '">Scorecard</button>';
    }
    if (ui.isAdmin) {
      if (match.status === "live") {
        actionBtns += '<button class="btn btn-primary btn-sm" type="button" data-action="go-scorer" data-id="' + esc(match.id) + '">Score Live</button>';
      } else if (match.status === "upcoming") {
        actionBtns += '<button class="btn btn-primary btn-sm" type="button" data-action="start-match" data-id="' + esc(match.id) + '">Start Match</button>';
      }
      if (match.status !== "upcoming") {
        actionBtns += '<button class="btn btn-sm" type="button" data-action="restart-match" data-id="' + esc(match.id) + '" title="Reset match to 0.0">↻ Restart</button>';
      }
      actionBtns += '<button class="btn btn-danger btn-sm" type="button" data-action="delete-fixture" data-id="' + esc(match.id) + '" title="Delete match fixture">✕</button>';
    }

    var motmLine = "";
    if (match.status === "completed") {
      var awards = E.computeMatchAwards(match, ui.state);
      if (awards && awards.motm) {
        motmLine = '<div class="motm-pill">🏆 MOTM: ' + esc(awards.motm.name) + " (" + esc(awards.motm.teamCode) + ")</div>";
      }
    }

    var isPlayoff = E.isPlayoffMatch(match);

    return (
      '<article class="match-card is-clickable' + (match.status === "live" ? " is-live" : match.status === "completed" ? " is-completed" : "") + (isPlayoff ? " is-playoff" : "") + '" data-action="open-match-summary" data-id="' + esc(match.id) + '">' +
      '<div class="match-card-top">' +
      '<div class="match-meta-left">' +
      "<strong>Match " + esc(match.matchNo || "") + "</strong> · " +
      '<span class="badge ' + (isPlayoff ? "badge-playoff" : "badge-group") + '">' + esc(match.stage || "League") + "</span> · " +
      "<span>" + esc(match.overs) + " ov</span>" +
      "</div>" +
      statusBadge +
      "</div>" +
      '<div class="match-card-body">' +
      '<div class="match-team-row">' +
      '<div class="match-team-name">' + teamChip(firstTeam) + "<span>" + esc(firstLabel) + "</span>" + (isBatting1 ? '<span class="batting-dot" title="Batting"></span>' : "") + "</div>" +
      scoreMarkup(firstScore) +
      "</div>" +
      '<div class="match-team-row">' +
      '<div class="match-team-name">' + teamChip(secondTeam) + "<span>" + esc(secondLabel) + "</span>" + (isBatting2 ? '<span class="batting-dot" title="Batting"></span>' : "") + "</div>" +
      scoreMarkup(secondScore) +
      "</div>" +
      '<div class="match-status-line' + (match.status === "live" ? " live-note" : "") + '">' + esc(E.getMatchStatusText(match, ui.state)) + "</div>" +
      motmLine +
      liveMini +
      "</div>" +
      '<div class="match-card-footer">' +
      '<span class="match-venue">' + esc(match.venue || "") + "</span>" +
      '<div class="match-actions">' + actionBtns + "</div>" +
      "</div>" +
      "</article>"
    );
  }

  function renderAwardsBlock(match) {
    if (!match || match.status !== "completed") return "";
    var awards = E.computeMatchAwards(match, ui.state);
    if (!awards || !awards.motm) return "";

    var m = awards.motm;
    var bat = awards.bestBatsman;
    var bowl = awards.bestBowler;
    var fld = awards.bestFielder;

    var motmHtml =
      '<div class="awards-motm-hero">' +
      renderPlayerPhotoImg({ name: m.name, photo: E.getPlayerPhoto(E.getPlayer(E.getTeam(ui.state, m.teamId), m.id) || m.name) }, "awards-motm-photo") +
      '<div style="min-width:0;flex:1;">' +
      '<div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:#92400e;">🏆 AI Man of the Match · Impact ' + m.impactScore + '</div>' +
      '<div class="player-clickable" data-action="view-player" data-team="' + esc(m.teamId) + '" data-player="' + esc(m.id) + '" style="font-size:16.5px;font-weight:800;color:#451a03;">' + esc(m.name) + ' <span style="font-size:12px;font-weight:700;opacity:0.85;">(' + esc(m.teamCode) + ")</span></div>" +
      '<div style="font-size:12.5px;font-weight:600;color:#78350f;margin-top:2px;">' + esc(m.summaryLine || "Match-winning performance") + "</div>" +
      "</div></div>";

    var gridHtml =
      '<div class="awards-grid">' +
      '<div class="award-mini-card">' +
      '<span class="award-mini-label">🏏 Best Batsman</span>' +
      (bat
        ? '<span class="award-mini-name" data-action="view-player" data-team="' + esc(bat.teamId) + '" data-player="' + esc(bat.id) + '">' + esc(bat.name) + ' (' + esc(bat.teamCode) + ")</span>" +
          '<span class="award-mini-stat">' + bat.runs + (bat.notOut ? "*" : "") + " (" + bat.balls + "b, SR " + bat.strikeRate.toFixed(0) + ")</span>"
        : '<span class="award-mini-stat">—</span>') +
      "</div>" +
      '<div class="award-mini-card">' +
      '<span class="award-mini-label">🎯 Best Bowler</span>' +
      (bowl
        ? '<span class="award-mini-name" data-action="view-player" data-team="' + esc(bowl.teamId) + '" data-player="' + esc(bowl.id) + '">' + esc(bowl.name) + ' (' + esc(bowl.teamCode) + ")</span>" +
          '<span class="award-mini-stat">' + bowl.wickets + "/" + bowl.runsConceded + " (" + bowl.oversText + " ov, Eco " + bowl.economy.toFixed(1) + ")</span>"
        : '<span class="award-mini-stat">—</span>') +
      "</div>" +
      '<div class="award-mini-card">' +
      '<span class="award-mini-label">🧤 Best Fielder</span>' +
      (fld
        ? '<span class="award-mini-name" data-action="view-player" data-team="' + esc(fld.teamId) + '" data-player="' + esc(fld.id) + '">' + esc(fld.name) + ' (' + esc(fld.teamCode) + ")</span>" +
          '<span class="award-mini-stat">' + fld.dismissals + " dismissal" + (fld.dismissals > 1 ? "s" : "") + " (" + fld.catches + "C, " + fld.runOuts + "RO" + (fld.stumpings ? ", " + fld.stumpings + "ST" : "") + ")</span>"
        : '<span class="award-mini-stat">No dismissals</span>') +
      "</div></div>";

    return motmHtml + gridHtml;
  }

  function openMatchSummaryModal(matchId) {
    var match = (ui.state.matches || []).find(function (m) { return m.id === matchId; });
    if (!match) return;
    var t1 = E.getTeam(ui.state, match.team1Id);
    var t2 = E.getTeam(ui.state, match.team2Id);
    var s1 = getTeamInningsScore(match, match.team1Id);
    var s2 = getTeamInningsScore(match, match.team2Id);

    var scoresHtml =
      '<div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:12px;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;">' +
      '<span style="display:flex;align-items:center;gap:8px;font-weight:700;">' + teamChip(t1) + esc(t1 ? t1.name : (match.team1Label || "TBD")) + "</span>" +
      '<strong>' + (s1 ? s1.summary.runs + "-" + s1.summary.wickets + " (" + s1.summary.oversText + ")" : "Yet to bat") + "</strong></div>" +
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;">' +
      '<span style="display:flex;align-items:center;gap:8px;font-weight:700;">' + teamChip(t2) + esc(t2 ? t2.name : (match.team2Label || "TBD")) + "</span>" +
      '<strong>' + (s2 ? s2.summary.runs + "-" + s2.summary.wickets + " (" + s2.summary.oversText + ")" : "Yet to bat") + "</strong></div>" +
      '<div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--border);font-size:12.5px;font-weight:700;color:var(--primary-dark);">' + esc(E.getMatchStatusText(match, ui.state)) + "</div>" +
      "</div>";

    var awardsHtml = match.status === "completed"
      ? (renderAwardsBlock(match) || '<p style="color:var(--text-muted);font-size:13px;">No player stats recorded for awards.</p>')
      : '<p style="color:var(--text-secondary);font-size:13px;margin:4px 0;">AI Match Awards (Man of the Match, Best Batsman, Best Bowler &amp; Best Fielder) will appear automatically once this match is completed.</p>';

    var title1 = t1 ? t1.code : (match.team1Label || "TBD");
    var title2 = t2 ? t2.code : (match.team2Label || "TBD");
    openModal(
      "Match " + match.matchNo + " · " + title1 + " vs " + title2,
      scoresHtml + awardsHtml,
      '<button class="btn" type="button" id="msCloseBtn">Close</button>' +
      (match.status !== "upcoming" ? '<button class="btn btn-primary" type="button" id="msScorecardBtn">View Scorecard</button>' : "")
    );
    document.getElementById("msCloseBtn").onclick = closeModal;
    var scBtn = document.getElementById("msScorecardBtn");
    if (scBtn) {
      scBtn.onclick = function () {
        closeModal();
        ui.selectedScorecardMatchId = match.id;
        ui.selectedInningsIdx = match.currentInningsIndex || 0;
        switchTab("scorecard");
      };
    }
  }

  /* ==========================================================================
     VIEW 2: SCORECARD (Faithfully Inspired by Uploaded Image 1!)
     ========================================================================== */
  function renderScorecardView() {
    var container = document.getElementById("scorecardView");
    var matches = ui.state.matches || [];
    if (!matches.length) {
      container.innerHTML = '<div class="empty-state"><h3>No matches yet</h3><p>Add a fixture in Admin Panel to see live scorecards here.</p></div>';
      return;
    }

    var match = matches.find(function (m) { return m.id === ui.selectedScorecardMatchId; }) || matches[0];
    if (ui.selectedInningsIdx >= (match.innings || []).length) ui.selectedInningsIdx = 0;

    var selectorHtml = '<div class="match-selector-bar">' + matches.map(function (m) {
      var ta = E.getTeam(ui.state, m.team1Id);
      var tb = E.getTeam(ui.state, m.team2Id);
      var tag = m.status === "live" ? '<span style="color:var(--live-red);font-weight:800;">● LIVE</span>'
        : m.status === "completed" ? '<span style="color:var(--win-green);font-weight:700;">DONE</span>' : "SOON";
      return (
        '<button class="selector-chip' + (m.id === match.id ? " active" : "") + '" data-action="select-sc-match" data-id="' + esc(m.id) + '" type="button">' +
        '<div class="selector-chip-top"><span>M' + esc(m.matchNo) + " · " + esc(m.stage) + "</span>" + tag + "</div>" +
        '<div class="selector-chip-teams">' + esc(ta ? ta.code : "T1") + " vs " + esc(tb ? tb.code : "T2") + "</div>" +
        "</button>"
      );
    }).join("") + "</div>";

    var t1 = E.getTeam(ui.state, match.team1Id);
    var t2 = E.getTeam(ui.state, match.team2Id);
    var statusHeader =
      '<div class="card" style="margin-bottom:12px;">' +
      '<div class="card-header">' +
      '<div><strong>' + esc(t1 ? t1.name : "T1") + " vs " + esc(t2 ? t2.name : "T2") + "</strong>" +
      ' <span class="badge badge-group">' + esc(match.stage) + "</span> · " +
      '<span style="color:var(--text-secondary);font-size:12.5px;">' + esc(match.overs) + " overs · " + esc(match.venue || "") + "</span>" +
      '<div style="font-size:12.5px;color:var(--primary-dark);font-weight:600;margin-top:2px;">' + esc(E.getMatchStatusText(match, ui.state)) + "</div></div>" +
      '<div style="display:flex;gap:8px;align-items:center;">' +
      (match.status === "live" ? '<span class="badge badge-live">Live Ball-by-Ball</span>' : "") +
      (ui.isAdmin && match.status === "live"
        ? '<button class="btn btn-primary btn-sm" type="button" data-action="go-scorer" data-id="' + esc(match.id) + '">Update Score</button>' : "") +
      "</div></div></div>";

    if (!match.innings || match.innings.length === 0) {
      container.innerHTML = selectorHtml + statusHeader +
        '<div class="empty-state"><h3>Match has not started yet</h3><p>Scheduled ' + esc(match.scheduledTime || "soon") + " (" + esc(match.overs) + " overs per side).</p>" +
        (ui.isAdmin ? '<button class="btn btn-primary" style="margin-top:10px;" type="button" data-action="start-match" data-id="' + esc(match.id) + '">Start Match &amp; Toss</button>' : "") +
        "</div>";
      return;
    }

    var innTabs = '<div class="innings-switcher">' + match.innings.map(function (inn, idx) {
      var bt = E.getTeam(ui.state, inn.battingTeamId);
      var sum = E.computeInnings(inn, ui.state);
      var soTag = idx >= 2 ? "⚡ SO" + (idx - 1) + ": " : "";
      return '<button class="innings-tab' + (idx === ui.selectedInningsIdx ? " active" : "") + '" data-action="select-innings" data-idx="' + idx + '" type="button">' +
        soTag + esc(bt ? bt.name : "Innings " + (idx + 1)) + " · <strong>" + sum.runs + "-" + sum.wickets + "</strong> (" + sum.oversText + ")" +
        "</button>";
    }).join("") + "</div>";

    var inn = match.innings[ui.selectedInningsIdx];
    var sc = E.computeInnings(inn, ui.state);
    var batTeam = sc.batTeam;
    var isLiveInn = match.status === "live" && match.currentInningsIndex === ui.selectedInningsIdx;

    // Batting table — matches uploaded Image 1 cleanly!
    var battingRows = sc.batters.map(function (b) {
      var tags = [];
      if (b.isCaptain) tags.push("c");
      if (b.isWK) tags.push("wk");
      var tagHtml = tags.length ? ' <span class="role-tag">(' + tags.join(", ") + ")</span>" : "";
      var notOutStar = (!b.isOut && b.atCrease && isLiveInn) ? '<span class="not-out-star">*</span>' : "";
      var dismissalText = b.isOut ? b.dismissal : (b.atCrease && isLiveInn ? (b.onStrike ? "Batting (on strike)" : "Batting") : "not out");
      var dismissalCls = (!b.isOut && b.atCrease && isLiveInn) ? "batter-dismissal is-batting" : "batter-dismissal";

      return (
        "<tr>" +
        '<td><div class="batter-name player-clickable" data-action="view-player" data-team="' + esc(batTeam ? batTeam.id : "") + '" data-player="' + esc(b.id) + '">' + esc(b.name) + tagHtml + notOutStar + '</div>' +
        '<div class="' + dismissalCls + '">' + esc(dismissalText) + "</div></td>" +
        '<td class="sc-runs-cell">' + b.runs + "</td>" +
        "<td>" + b.balls + "</td>" +
        "<td>" + b.fours + "</td>" +
        "<td>" + b.sixes + "</td>" +
        "<td>" + (b.balls > 0 ? b.strikeRate.toFixed(b.strikeRate % 1 === 0 ? 0 : 2) : "0") + "</td>" +
        "</tr>"
      );
    }).join("");

    var extrasDetail = "b " + sc.extras.bye + ", lb " + sc.extras.legbye + ", w " + sc.extras.wide + ", nb " + sc.extras.noball +
      (sc.extras.other > 0 ? ", ex " + sc.extras.other : "") +
      (sc.extras.power > 0 ? ", pb " + sc.extras.power : "");

    var yetToBatHtml = sc.yetToBat.length
      ? '<div class="sc-meta-block"><strong>Yet to bat</strong>' +
        sc.yetToBat.map(function (p) {
          return '<span class="batter-name player-clickable" style="font-size:12.5px;" data-action="view-player" data-team="' + esc(batTeam ? batTeam.id : "") + '" data-player="' + esc(p.id) + '">' + esc(E.getPlayerDisplay(batTeam, p.id, true)) + "</span>";
        }).join(", ") +
        "</div>"
      : "";

    var fowHtml = sc.fow.length
      ? '<div class="sc-meta-block"><strong>Fall of Wickets</strong><div class="fow-list">' +
        sc.fow.map(function (f) {
          return '<span class="fow-chip"><strong>' + f.wicketNum + "-" + f.runs + '</strong> (<span class="player-clickable" style="color:var(--player-link);font-weight:600;" data-action="view-player" data-team="' + esc(batTeam ? batTeam.id : "") + '" data-player="' + esc(f.playerId) + '">' + esc(f.playerName) + "</span>, " + f.over + ")</span>";
        }).join("") +
        "</div></div>"
      : "";

    // Bowling table
    var bowlingRows = sc.bowlers.map(function (bw) {
      return (
        "<tr>" +
        '<td><div class="batter-name player-clickable" data-action="view-player" data-team="' + esc(sc.bowlTeam ? sc.bowlTeam.id : "") + '" data-player="' + esc(bw.id) + '">' + esc(bw.name) + "</div></td>" +
        "<td>" + bw.oversText + "</td>" +
        "<td>" + bw.maidens + "</td>" +
        "<td>" + bw.runs + "</td>" +
        '<td class="sc-runs-cell">' + bw.wickets + "</td>" +
        "<td>" + bw.noballs + "</td>" +
        "<td>" + bw.wides + "</td>" +
        "<td>" + bw.economy.toFixed(2) + "</td>" +
        "</tr>"
      );
    }).join("");

    // Ball-by-ball overs commentary (newest first)
    var oversReversed = sc.overs.slice().reverse();
    var commentaryHtml = oversReversed.length
      ? oversReversed.map(function (ov) {
          var bwl = E.getPlayer(sc.bowlTeam, ov.bowlerId);
          var ballsRev = ov.balls.slice().reverse();
          return (
            '<div class="over-card">' +
            '<div class="over-header">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<span class="over-label">OVER ' + ov.number + (ov.inProgress ? " (LIVE)" : "") + "</span>" +
            '<div class="ball-strip">' + renderBallPills(ov.balls) + "</div>" +
            "</div>" +
            '<span class="over-summary-right">' + (bwl ? esc(bwl.name) + " · " : "") + ov.runs + " runs, " + ov.wickets + " wkt · " + esc(batTeam ? batTeam.code : "") + " " + ov.totalRunsAfter + "-" + ov.totalWicketsAfter + "</span>" +
            "</div>" +
            ballsRev.map(function (bl) {
              return (
                '<div class="commentary-line">' +
                '<span class="comm-over-num">' + esc(bl.overRef) + "</span>" +
                '<span class="ball-pill ' + bl.badgeClass + '" style="min-width:22px;height:22px;font-size:10px;">' + esc(bl.badgeLabel) + "</span>" +
                '<span class="comm-text">' + esc(bl.commentary) + "</span>" +
                "</div>"
              );
            }).join("") +
            "</div>"
          );
        }).join("")
      : '<div style="padding:18px;text-align:center;color:var(--text-muted);">No deliveries bowled yet in this innings.</div>';

    var awardsCard = "";
    if (match.status === "completed") {
      var awHtml = renderAwardsBlock(match);
      if (awHtml) {
        awardsCard = '<div class="card"><div class="card-header"><h3 class="card-header-title">Match Awards (AI Impact)</h3></div><div style="padding:12px;">' + awHtml + "</div></div>";
      }
    }

    container.innerHTML =
      selectorHtml +
      statusHeader +
      awardsCard +
      '<div class="card">' +
      innTabs +
      '<div class="scorecard-team-banner">' +
      '<span class="sc-team-title" style="display:inline-flex;align-items:center;gap:10px;">' + teamChip(batTeam, "banner") + esc(batTeam ? batTeam.name : "Batting Team") + (isLiveInn && sc.legalBalls % 6 === 2 ? ' <span class="power-ball-chip">⚡ Power Ball</span>' : "") + "</span>" +
      '<span class="sc-team-score">' + sc.runs + "-" + sc.wickets + " (" + sc.oversText + ")</span>" +
      "</div>" +
      '<div class="table-scroll"><table class="sc-table">' +
      "<thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>" +
      "<tbody>" + (battingRows || '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:16px;">No batters yet</td></tr>') + "</tbody>" +
      "</table></div>" +
      '<div class="sc-summary-row"><span class="sc-summary-label">Extras</span><span><strong>' + sc.extras.total + "</strong> (" + extrasDetail + ")</span></div>" +
      '<div class="sc-summary-row total-row"><span>Total</span><span>' + sc.runs + "-" + sc.wickets + ' <span style="font-weight:500;color:var(--text-secondary);font-size:12.5px;">(' + sc.oversText + " Ov, RR: " + sc.runRate + ")</span></span></div>" +
      yetToBatHtml +
      fowHtml +
      "</div>" +
      '<div class="card">' +
      '<div class="card-header"><h3 class="card-header-title">Bowling</h3></div>' +
      '<div class="table-scroll"><table class="sc-table">' +
      "<thead><tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>NB</th><th>WD</th><th>ECO</th></tr></thead>" +
      "<tbody>" + (bowlingRows || '<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:16px;">No bowlers yet</td></tr>') + "</tbody>" +
      "</table></div></div>" +
      '<div class="card">' +
      '<div class="card-header"><h3 class="card-header-title">Ball-by-Ball Commentary</h3><span style="font-size:12px;color:var(--text-muted);">6 legal balls per over</span></div>' +
      commentaryHtml +
      "</div>";
  }

  /* ==========================================================================
     VIEW 3: LEADERBOARD (Most Runs, Most Wickets, Most Catches & Run-Outs)
     ========================================================================== */
  function renderLeaderboardView() {
    var container = document.getElementById("leaderboardView");
    var lb = E.computeLeaderboard(ui.state);
    var topMvp = lb.mvp[0];
    var topRuns = lb.mostRuns[0];
    var topWkts = lb.mostWickets[0];
    var topFld = lb.mostFielding[0];

    var html =
      '<div class="leader-heroes">' +
      '<div class="hero-stat-card mvp">' +
      '<span class="hero-label">🏆 MVP · Man of the Series</span>' +
      '<span class="hero-player">' + esc(topMvp && topMvp.totalImpact > 0 ? topMvp.name : "—") + "</span>" +
      '<span class="hero-value">' + (topMvp && topMvp.totalImpact > 0 ? topMvp.totalImpact.toFixed(1) + " pts" : "0 pts") + "</span>" +
      '<span class="hero-sub">' + esc(topMvp && topMvp.totalImpact > 0 ? topMvp.teamName + " · " + topMvp.motmCount + " MOTM" : "AI Impact across matches") + "</span>" +
      "</div>" +
      '<div class="hero-stat-card runs">' +
      '<span class="hero-label">Most Runs</span>' +
      '<span class="hero-player">' + esc(topRuns && topRuns.runs > 0 ? topRuns.name : "—") + "</span>" +
      '<span class="hero-value">' + (topRuns && topRuns.runs > 0 ? topRuns.runs + " runs" : "0 runs") + "</span>" +
      '<span class="hero-sub">' + esc(topRuns && topRuns.runs > 0 ? topRuns.teamName + " · SR " + topRuns.batSR.toFixed(1) : "Waiting for matches") + "</span>" +
      "</div>" +
      '<div class="hero-stat-card wickets">' +
      '<span class="hero-label">Most Wickets</span>' +
      '<span class="hero-player">' + esc(topWkts && topWkts.wickets > 0 ? topWkts.name : "—") + "</span>" +
      '<span class="hero-value">' + (topWkts && topWkts.wickets > 0 ? topWkts.wickets + " wkts" : "0 wkts") + "</span>" +
      '<span class="hero-sub">' + esc(topWkts && topWkts.wickets > 0 ? topWkts.teamName + " · Eco " + topWkts.bowlEco.toFixed(2) : "Waiting for matches") + "</span>" +
      "</div>" +
      '<div class="hero-stat-card fielding">' +
      '<span class="hero-label">Most Catches &amp; Run-Outs</span>' +
      '<span class="hero-player">' + esc(topFld && topFld.fieldingTotal > 0 ? topFld.name : "—") + "</span>" +
      '<span class="hero-value">' + (topFld && topFld.fieldingTotal > 0 ? topFld.fieldingTotal + " dismissals" : "0") + "</span>" +
      '<span class="hero-sub">' + esc(topFld && topFld.fieldingTotal > 0 ? topFld.catches + "C · " + topFld.runOuts + "RO · " + topFld.stumpings + "ST" : "Waiting for matches") + "</span>" +
      "</div></div>";

    html +=
      '<div class="filter-row">' +
      '<div class="pill-group">' +
      '<button class="pill-btn' + (ui.leaderTab === "mvp" ? " active" : "") + '" data-action="leader-tab" data-tab="mvp" type="button">🏆 MVP (Series)</button>' +
      '<button class="pill-btn' + (ui.leaderTab === "runs" ? " active" : "") + '" data-action="leader-tab" data-tab="runs" type="button">Most Runs</button>' +
      '<button class="pill-btn' + (ui.leaderTab === "wickets" ? " active" : "") + '" data-action="leader-tab" data-tab="wickets" type="button">Most Wickets</button>' +
      '<button class="pill-btn' + (ui.leaderTab === "fielding" ? " active" : "") + '" data-action="leader-tab" data-tab="fielding" type="button">Catches &amp; Run-Outs</button>' +
      "</div>" +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
      '<input class="search-input" id="leaderSearchInput" type="text" placeholder="Search player..." value="' + esc(ui.leaderSearch) + '" />' +
      '<select class="form-control" id="leaderTeamSelect">' +
      '<option value="all">All Teams</option>' +
      (ui.state.teams || []).map(function (t) {
        return '<option value="' + esc(t.id) + '"' + (ui.leaderTeamFilter === t.id ? " selected" : "") + ">" + esc(t.name) + "</option>";
      }).join("") +
      "</select></div></div>";

    var source = ui.leaderTab === "mvp" ? lb.mvp : (ui.leaderTab === "runs" ? lb.mostRuns : (ui.leaderTab === "wickets" ? lb.mostWickets : lb.mostFielding));
    var q = (ui.leaderSearch || "").trim().toLowerCase();
    var filtered = source.filter(function (p) {
      if (ui.leaderTeamFilter !== "all" && p.teamId !== ui.leaderTeamFilter) return false;
      if (q && p.name.toLowerCase().indexOf(q) === -1 && p.teamName.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });

    var tableHtml = "";
    if (ui.leaderTab === "mvp") {
      tableHtml =
        "<thead><tr><th>#</th><th style='text-align:left'>Player (Man of the Series)</th><th>M</th><th>MOTM</th><th>Runs</th><th>Wkts</th><th>C/RO</th><th>MVP Impact</th></tr></thead><tbody>" +
        filtered.map(function (p, i) {
          var rk = i + 1;
          return "<tr>" +
            '<td style="text-align:center"><span class="rank-badge rank-' + rk + '">' + rk + "</span></td>" +
            '<td style="text-align:left"><div style="display:flex;align-items:center;gap:8px;">' + (p.teamLogo ? '<img class="team-logo-img" style="width:24px;height:24px;" src="' + esc(p.teamLogo) + '" alt="' + esc(p.teamCode) + '" />' : "") + '<div><div class="batter-name player-clickable" data-action="view-player" data-team="' + esc(p.teamId) + '" data-player="' + esc(p.id) + '">' + esc(p.name) + (p.isCaptain ? ' <span class="role-tag">(c)</span>' : "") + (p.isWK ? ' <span class="role-tag">(wk)</span>' : "") + '</div>' +
            '<div class="batter-dismissal">' + esc(p.teamName) + "</div></div></div></td>" +
            "<td>" + p.matches + "</td>" +
            "<td>" + (p.motmCount > 0 ? "🏆 " + p.motmCount : "0") + "</td>" +
            "<td>" + p.runs + "</td><td>" + p.wickets + "</td><td>" + p.fieldingTotal + "</td>" +
            '<td class="sc-runs-cell" style="color:var(--primary-dark);">' + p.totalImpact.toFixed(1) + "</td></tr>";
        }).join("") + "</tbody>";
    } else if (ui.leaderTab === "runs") {
      tableHtml =
        "<thead><tr><th>#</th><th style='text-align:left'>Player</th><th>M</th><th>Inn</th><th>R</th><th>HS</th><th>4s</th><th>6s</th><th>SR</th><th>Avg</th></tr></thead><tbody>" +
        filtered.map(function (p, i) {
          var rk = i + 1;
          return "<tr>" +
            '<td style="text-align:center"><span class="rank-badge rank-' + rk + '">' + rk + "</span></td>" +
            '<td style="text-align:left"><div style="display:flex;align-items:center;gap:8px;">' + (p.teamLogo ? '<img class="team-logo-img" style="width:24px;height:24px;" src="' + esc(p.teamLogo) + '" alt="' + esc(p.teamCode) + '" />' : "") + '<div><div class="batter-name player-clickable" data-action="view-player" data-team="' + esc(p.teamId) + '" data-player="' + esc(p.id) + '">' + esc(p.name) + (p.isCaptain ? ' <span class="role-tag">(c)</span>' : "") + (p.isWK ? ' <span class="role-tag">(wk)</span>' : "") + '</div>' +
            '<div class="batter-dismissal">' + esc(p.teamName) + "</div></div></div></td>" +
            "<td>" + p.matches + "</td><td>" + p.innings + "</td>" +
            '<td class="sc-runs-cell">' + p.runs + "</td>" +
            "<td>" + esc(p.hsText) + "</td><td>" + p.fours + "</td><td>" + p.sixes + "</td>" +
            "<td>" + p.batSR.toFixed(1) + "</td><td>" + p.batAvg.toFixed(1) + "</td></tr>";
        }).join("") + "</tbody>";
    } else if (ui.leaderTab === "wickets") {
      tableHtml =
        "<thead><tr><th>#</th><th style='text-align:left'>Player</th><th>M</th><th>O</th><th>R</th><th>W</th><th>BB</th><th>Eco</th><th>Avg</th></tr></thead><tbody>" +
        filtered.map(function (p, i) {
          var rk = i + 1;
          return "<tr>" +
            '<td style="text-align:center"><span class="rank-badge rank-' + rk + '">' + rk + "</span></td>" +
            '<td style="text-align:left"><div style="display:flex;align-items:center;gap:8px;">' + (p.teamLogo ? '<img class="team-logo-img" style="width:24px;height:24px;" src="' + esc(p.teamLogo) + '" alt="' + esc(p.teamCode) + '" />' : "") + '<div><div class="batter-name player-clickable" data-action="view-player" data-team="' + esc(p.teamId) + '" data-player="' + esc(p.id) + '">' + esc(p.name) + '</div><div class="batter-dismissal">' + esc(p.teamName) + "</div></div></div></td>" +
            "<td>" + p.matches + "</td><td>" + p.oversText + "</td><td>" + p.runsConceded + "</td>" +
            '<td class="sc-runs-cell">' + p.wickets + "</td>" +
            "<td>" + esc(p.bestBowling) + "</td><td>" + p.bowlEco.toFixed(2) + "</td><td>" + (p.wickets > 0 ? p.bowlAvg.toFixed(1) : "—") + "</td></tr>";
        }).join("") + "</tbody>";
    } else {
      tableHtml =
        "<thead><tr><th>#</th><th style='text-align:left'>Player</th><th>M</th><th>Total</th><th>Catches</th><th>Run Outs</th><th>Stumpings</th></tr></thead><tbody>" +
        filtered.map(function (p, i) {
          var rk = i + 1;
          return "<tr>" +
            '<td style="text-align:center"><span class="rank-badge rank-' + rk + '">' + rk + "</span></td>" +
            '<td style="text-align:left"><div style="display:flex;align-items:center;gap:8px;">' + (p.teamLogo ? '<img class="team-logo-img" style="width:24px;height:24px;" src="' + esc(p.teamLogo) + '" alt="' + esc(p.teamCode) + '" />' : "") + '<div><div class="batter-name player-clickable" data-action="view-player" data-team="' + esc(p.teamId) + '" data-player="' + esc(p.id) + '">' + esc(p.name) + '</div><div class="batter-dismissal">' + esc(p.teamName) + "</div></div></div></td>" +
            "<td>" + p.matches + "</td>" +
            '<td class="sc-runs-cell">' + p.fieldingTotal + "</td>" +
            "<td>" + p.catches + "</td><td>" + p.runOuts + "</td><td>" + p.stumpings + "</td></tr>";
        }).join("") + "</tbody>";
    }

    html += '<div class="card"><div class="table-scroll"><table class="sc-table">' +
      (filtered.length ? tableHtml : '<tbody><tr><td style="text-align:center;padding:24px;color:var(--text-muted);">No players match this filter.</td></tr></tbody>') +
      "</table></div></div>";

    container.innerHTML = html;

    var searchEl = document.getElementById("leaderSearchInput");
    if (searchEl) {
      searchEl.oninput = function () {
        ui.leaderSearch = this.value;
        var pos = this.selectionStart;
        renderLeaderboardView();
        var next = document.getElementById("leaderSearchInput");
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      };
    }
    var teamSel = document.getElementById("leaderTeamSelect");
    if (teamSel) {
      teamSel.onchange = function () {
        ui.leaderTeamFilter = this.value;
        renderLeaderboardView();
      };
    }
  }

  /* ==========================================================================
     VIEW 4: POINTS TABLE (Faithfully Inspired by Uploaded Image 2!)
     2 Groups (Group A & Group B), 2 pts/win, ICC Net Run Rate (NRR)
     ========================================================================== */
  function renderPointsView() {
    var container = document.getElementById("pointsView");
    var tables = E.computePointsTable(ui.state);
    var qual = tables.qualification || {};
    var winPts = Number(ui.state.tournament.pointsPerWin) || 2;
    var gNames = E.getGroupNames(ui.state);

    function renderGroup(groupKey, list) {
      var groupLabel = gNames[groupKey] || ("GROUP " + groupKey);
      var rowsHtml = list.length
        ? list.map(function (r, idx) {
            var expanded = !!ui.expandedTeamIds[r.team.id];
            var nrrCls = r.nrr > 0.0004 ? "nrr-pos" : (r.nrr < -0.0004 ? "nrr-neg" : "nrr-zero");
            var wrapCls = "pts-row-wrap" +
              (expanded ? " expanded" : "") +
              (r.qualified ? " is-qualified" : (r.eliminated ? " is-eliminated" : "")) +
              (idx === 2 && list.length > 3 ? " is-cutoff" : "");
            var qBadge = r.qualified ? '<span class="q-badge" title="Qualified for Playoffs">Q</span>' : "";
            var histHtml = r.history.length
              ? r.history.map(function (h) {
                  return '<div class="pts-match-mini"><span><span class="result-pill ' + h.res + '">' + h.res + "</span> vs <strong>" + esc(h.opp) + "</strong></span><span style='color:var(--text-secondary);'>" + esc(h.text) + "</span></div>";
                }).join("")
              : '<div style="color:var(--text-muted);">No completed league matches counted yet.</div>';

            return (
              '<div class="' + wrapCls + '">' +
              '<div class="pts-row" data-action="toggle-pts-row" data-id="' + esc(r.team.id) + '">' +
              '<div class="pts-team-cell">' +
              '<span class="pts-pos">' + (idx + 1) + "</span>" +
              teamChip(r.team) +
              '<div style="min-width:0;"><span class="pts-team-code">' + esc(r.team.code) + qBadge + '</span><span class="pts-team-full">' + esc(r.team.name) + "</span></div>" +
              "</div>" +
              '<span class="pts-cell">' + r.p + "</span>" +
              '<span class="pts-cell">' + r.w + "</span>" +
              '<span class="pts-cell">' + r.l + "</span>" +
              '<span class="pts-cell">' + r.nr + "</span>" +
              '<span class="pts-cell pts-bold">' + r.pts + "</span>" +
              '<span class="pts-cell ' + nrrCls + '">' + E.formatNRR(r.nrr) + "</span>" +
              '<span class="pts-chevron">⌄</span>' +
              "</div>" +
              (expanded
                ? '<div class="pts-detail">' +
                  '<div class="pts-nrr-math">' +
                  "<span>Runs For: <strong>" + r.runsFor + "</strong> (" + r.oversFor.toFixed(2) + " ov)</span>" +
                  "<span>Runs Against: <strong>" + r.runsAgainst + "</strong> (" + r.oversAgainst.toFixed(2) + " ov)</span>" +
                  "<span>NRR: <strong>" + E.formatNRR(r.nrr) + "</strong></span>" +
                  (r.qualified ? '<span style="color:var(--win-green);font-weight:800;">● Qualified for Playoffs (Q)</span>' : "") +
                  "</div>" + histHtml + "</div>"
                : "") +
              "</div>"
            );
          }).join("")
        : '<div style="padding:18px;text-align:center;color:var(--text-muted);">No teams assigned to ' + esc(groupLabel) + " yet.</div>";

      return (
        '<div class="pts-group-bar">' +
        "<span>" + esc(groupLabel) + "</span><span>P</span><span>W</span><span>L</span><span>NR</span><span>PTS</span><span>NRR</span><span></span>" +
        "</div>" + rowsHtml
      );
    }

    var qualBanner = "";
    if (qual.allLeagueDone) {
      qualBanner =
        '<div class="qual-status-banner is-done">' +
        '<span>🎉 <strong>League Stage Complete!</strong> Top 3 teams from each group have qualified (<span class="q-badge" style="margin:0 2px;">Q</span>) for the Playoffs.' +
        (qual.playoffCount > 0 ? " (" + qual.playoffCount + " playoff fixture" + (qual.playoffCount > 1 ? "s" : "") + " scheduled)" : "") +
        "</span>" +
        (ui.isAdmin
          ? '<button class="btn btn-primary btn-sm" type="button" data-action="generate-playoffs">🏆 ' + (qual.playoffCount > 0 ? "Add More Playoffs" : "Create Playoff Fixtures") + "</button>"
          : (qual.playoffCount > 0 ? '<button class="btn btn-sm" type="button" data-action="view-playoffs">View Playoffs</button>' : "")) +
        "</div>";
    } else {
      qualBanner =
        '<div class="qual-status-banner">' +
        '<span><strong>League Stage:</strong> ' + (qual.leagueCompleted || 0) + " / " + (qual.leagueTotal || 0) + " matches completed · Top 3 teams from each group qualify (<span class=\"q-badge\" style=\"margin:0 2px;\">Q</span>) for Playoffs once all league fixtures end.</span>" +
        (ui.isAdmin
          ? '<button class="btn btn-sm" type="button" data-action="generate-playoffs">🏆 Playoffs</button>'
          : "") +
        "</div>";
    }

    container.innerHTML =
      qualBanner +
      (ui.isAdmin
        ? '<div class="section-heading" style="margin-top:0;"><span style="font-size:12.5px;color:var(--text-secondary);">Authorised mode: customize group names &amp; team assignments</span>' +
          '<button class="btn btn-primary btn-sm" type="button" data-action="manage-groups">✎ Edit Groups &amp; Teams</button></div>'
        : "") +
      '<div class="card">' +
      renderGroup("A", tables.A) +
      renderGroup("B", tables.B) +
      "</div>" +
      '<div style="font-size:12px;color:var(--text-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:0 4px;">' +
      '<span><span class="q-badge" style="margin:0 4px 0 0;">Q</span> Top 3 Qualified · Win = <strong>' + winPts + " pts</strong> · Tie / NR = <strong>1 pt</strong> · Dashed line = Top 3 cutoff</span>" +
      "<span>Click any team row to view NRR math &amp; match history.</span>" +
      "</div>";
  }

  /* ==========================================================================
     VIEW 4B: SERIES PAGE (Independent Overview, Fixtures & Squads per Tournament)
     ========================================================================== */
  function renderSeriesView() {
    var container = document.getElementById("seriesView");
    var tr = ui.state;
    var info = tr.tournament || {};
    var teams = tr.teams || [];
    var matches = tr.matches || [];
    var gNames = E.getGroupNames(tr);
    var liveCount = matches.filter(function (m) { return m.status === "live"; }).length;
    var doneCount = matches.filter(function (m) { return m.status === "completed"; }).length;
    var upCount = matches.filter(function (m) { return m.status === "upcoming"; }).length;

    var statsStrip =
      '<div class="series-stats-strip">' +
      '<div class="series-stat-tile"><strong>' + teams.length + '</strong><span>Teams</span></div>' +
      '<div class="series-stat-tile"><strong>' + matches.length + '</strong><span>Total Matches</span></div>' +
      '<div class="series-stat-tile"><strong>' + liveCount + '</strong><span>Live Now</span></div>' +
      '<div class="series-stat-tile"><strong>' + doneCount + ' / ' + upCount + '</strong><span>Done / Upcoming</span></div>' +
      "</div>";

    var fixturesRows = matches.length
      ? matches.map(function (m) {
          var ta = E.getTeam(tr, m.team1Id);
          var tb = E.getTeam(tr, m.team2Id);
          var isPo = E.isPlayoffMatch(m);
          var statusBadge = m.status === "live" ? '<span class="badge badge-live">Live</span>'
            : m.status === "completed" ? '<span class="badge badge-completed">Done</span>' : '<span class="badge badge-upcoming">Upcoming</span>';
          var summary = E.getMatchStatusText(m, tr);
          var l1 = ta ? ta.name : (m.team1Label || "TBD");
          var l2 = tb ? tb.name : (m.team2Label || "TBD");
          return (
            "<tr>" +
            '<td style="text-align:left"><strong>M' + esc(m.matchNo) + '</strong><div class="batter-dismissal">' + (isPo ? '<span class="badge badge-playoff" style="font-size:9.5px;">' + esc(m.stage || "Playoff") + "</span>" : esc(m.stage || "League")) + "</div></td>" +
            '<td style="text-align:left"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
            teamChip(ta) + "<strong>" + esc(l1) + "</strong> <span>vs</span> " + teamChip(tb) + "<strong>" + esc(l2) + "</strong>" +
            '</div><div class="batter-dismissal">' + esc(summary) + (m.venue ? " · " + esc(m.venue) : "") + "</div></td>" +
            "<td>" + esc(m.overs) + " ov</td>" +
            "<td>" + statusBadge + "</td>" +
            '<td style="white-space:nowrap;">' +
            (m.status !== "upcoming" ? '<button class="btn btn-xs" type="button" data-action="open-scorecard" data-id="' + esc(m.id) + '">Scorecard</button> ' : "") +
            (ui.isAdmin && m.status === "live" ? '<button class="btn btn-primary btn-xs" type="button" data-action="go-scorer" data-id="' + esc(m.id) + '">Score</button>' : "") +
            (ui.isAdmin && m.status === "upcoming" ? '<button class="btn btn-primary btn-xs" type="button" data-action="start-match" data-id="' + esc(m.id) + '">Start</button>' : "") +
            "</td></tr>"
          );
        }).join("")
      : '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text-muted);">No fixtures scheduled in this series yet.</td></tr>';

    var fixturesCard =
      '<div class="card">' +
      '<div class="card-header"><h3 class="card-header-title">' + esc(info.name || "Series") + " — Fixtures &amp; Schedule</h3>" +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
      (ui.isAdmin ? '<button class="btn btn-xs" type="button" data-action="generate-playoffs">🏆 Playoffs</button>' : "") +
      (ui.isAdmin ? '<button class="btn btn-primary btn-xs" type="button" data-action="go-fixtures">+ Add Fixture</button>' : "") +
      "</div></div>" +
      '<div class="table-scroll"><table class="sc-table"><thead><tr><th style="text-align:left">Match</th><th style="text-align:left">Teams &amp; Result</th><th>Overs</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
      fixturesRows +
      "</tbody></table></div></div>";

    function renderGroupSquads(groupKey, groupLabel) {
      var gTeams = teams.filter(function (t) { return (groupKey === "B" ? t.group === "B" : t.group !== "B"); });
      if (!gTeams.length) {
        return '<div class="sc-meta-block"><strong>' + esc(groupLabel) + "</strong>No teams assigned yet.</div>";
      }
      return '<div class="sc-meta-block"><strong>' + esc(groupLabel) + " (" + gTeams.length + " Teams)</strong>" +
        '<div class="teams-admin-grid" style="margin-top:8px;">' +
        gTeams.map(function (t) {
          return (
            '<div class="team-admin-card">' +
            '<div class="team-admin-head"><div style="display:flex;align-items:center;gap:8px;">' +
            teamChip(t, "lg") + '<div><strong style="font-size:13.5px;">' + esc(t.name) + '</strong><div style="font-size:11px;color:var(--text-muted);">' + (t.players || []).length + " players</div></div>" +
            "</div></div>" +
            '<div style="padding:8px 11px;font-size:12.5px;line-height:1.7;">' +
            ((t.players || []).length
              ? t.players.map(function (p) {
                  return '<span class="batter-name player-clickable" style="font-size:12.5px;" data-action="view-player" data-team="' + esc(t.id) + '" data-player="' + esc(p.id) + '">' + esc(E.getPlayerDisplay(t, p.id, true)) + "</span>";
                }).join(" · ")
              : '<span style="color:var(--text-muted);">No players added</span>') +
            "</div></div>"
          );
        }).join("") +
        "</div></div>";
    }

    var squadsCard =
      '<div class="card">' +
      '<div class="card-header"><h3 class="card-header-title">Participating Teams &amp; Squads</h3><span style="font-size:11.5px;color:var(--text-muted);">Tap any player to view photo</span></div>' +
      renderGroupSquads("A", gNames.A) +
      renderGroupSquads("B", gNames.B) +
      "</div>";

    container.innerHTML = statsStrip + fixturesCard + squadsCard;
  }

  /* ==========================================================================
     VIEW 5: AUTHORISED ADMIN PANEL (Unlocked with Password 2590)
     Sub-tabs: Live Scorer | Fixtures | Teams & Players | Tournament
     ========================================================================== */
  function renderAdminView() {
    var container = document.getElementById("adminView");
    if (!ui.isAdmin) {
      container.innerHTML = '<div class="empty-state"><h3>Authorised Access Required</h3><p>Click <strong>Log In</strong> in the top bar and enter password to manage the tournament.</p></div>';
      return;
    }

    var subnav =
      '<div class="admin-subnav">' +
      '<button class="admin-subtab' + (ui.adminTab === "scorer" ? " active" : "") + '" data-action="admin-tab" data-tab="scorer" type="button">Live Scorer</button>' +
      '<button class="admin-subtab' + (ui.adminTab === "fixtures" ? " active" : "") + '" data-action="admin-tab" data-tab="fixtures" type="button">Fixtures &amp; Overs</button>' +
      '<button class="admin-subtab' + (ui.adminTab === "teams" ? " active" : "") + '" data-action="admin-tab" data-tab="teams" type="button">Teams &amp; Players</button>' +
      '<button class="admin-subtab' + (ui.adminTab === "settings" ? " active" : "") + '" data-action="admin-tab" data-tab="settings" type="button">Tournament</button>' +
      "</div>";

    var body = "";
    if (ui.adminTab === "scorer") body = renderAdminScorer();
    else if (ui.adminTab === "fixtures") body = renderAdminFixtures();
    else if (ui.adminTab === "teams") body = renderAdminTeams();
    else body = renderAdminSettings();

    container.innerHTML = subnav + body;
    bindAdminEvents();
  }

  /* ----- Admin Sub-tab 1: Live Ball-by-Ball Scorer ----- */
  function renderAdminScorer() {
    var liveMatches = (ui.state.matches || []).filter(function (m) { return m.status === "live"; });
    if (liveMatches.length === 0) {
      return (
        '<div class="empty-state"><h3>No live matches active</h3>' +
        "<p>Go to <strong>Fixtures &amp; Overs</strong> and click <strong>Start Match</strong> on any fixture (you can run 2 matches live simultaneously!).</p>" +
        '<button class="btn btn-primary" style="margin-top:8px;" type="button" data-action="admin-tab" data-tab="fixtures">Go to Fixtures</button></div>'
      );
    }

    var match = liveMatches.find(function (m) { return m.id === ui.activeScorerMatchId; }) || liveMatches[0];
    ui.activeScorerMatchId = match.id;
    var inn = match.innings[match.currentInningsIndex];
    var sc = E.computeInnings(inn, ui.state);
    var batTeam = sc.batTeam;
    var bowlTeam = sc.bowlTeam;
    var isSuperOver = !!(inn && inn.isSuperOver) || match.currentInningsIndex >= 2;
    var isSecondOfPair = (match.currentInningsIndex % 2 === 1);
    var prevInnInPair = isSecondOfPair ? match.innings[match.currentInningsIndex - 1] : null;
    var prevSumInPair = prevInnInPair ? E.computeInnings(prevInnInPair, ui.state) : null;

    var maxBalls = isSuperOver ? 6 : (Number(match.overs) || 6) * 6;
    var maxWkts = isSuperOver ? Math.min(2, E.maxWicketsForTeam(batTeam)) : E.maxWicketsForTeam(batTeam);
    var target = prevSumInPair ? prevSumInPair.runs + 1 : null;

    var isAllOut = !!inn.allOut || sc.wickets >= maxWkts;
    var isOversDone = sc.legalBalls >= maxBalls;
    var isChased = target !== null && sc.runs >= target;
    var isTiedNow = isSecondOfPair && prevSumInPair && (sc.runs === prevSumInPair.runs) && (isAllOut || isOversDone);
    var inningsEnded = isAllOut || isOversDone || isChased;

    var switcher = '<div class="scorer-match-switcher">' + liveMatches.map(function (m) {
      var ta = E.getTeam(ui.state, m.team1Id);
      var tb = E.getTeam(ui.state, m.team2Id);
      var ci = m.innings[m.currentInningsIndex];
      var cs = ci ? E.computeInnings(ci, ui.state) : null;
      return '<button class="btn ' + (m.id === match.id ? "btn-primary" : "") + '" type="button" data-action="switch-scorer-match" data-id="' + esc(m.id) + '">' +
        "● M" + esc(m.matchNo) + ": " + esc(ta ? ta.code : "") + " vs " + esc(tb ? tb.code : "") +
        (cs ? " (" + cs.runs + "-" + cs.wickets + ", " + cs.oversText + ")" : "") +
        "</button>";
    }).join("") + "</div>";

    // Available batters (not out)
    var batPlayers = (batTeam && batTeam.players) || [];
    var notOutBatters = batPlayers.filter(function (p) {
      var rec = sc.batterMap[p.id];
      return !rec || !rec.isOut;
    });
    var bowlPlayers = (bowlTeam && bowlTeam.players) || [];

    // Check if end-of-over bowler prompt or wicket batter prompt applies
    var needNewBowler = !inningsEnded && !inn.currentBowlerId;
    var needNewBatter = !inningsEnded && (!inn.strikerId || !inn.nonStrikerId || (sc.batterMap[inn.strikerId] && sc.batterMap[inn.strikerId].isOut) || (sc.batterMap[inn.nonStrikerId] && sc.batterMap[inn.nonStrikerId].isOut));

    var banners = "";
    if (isChased) {
      banners += '<div class="alert-banner alert-info"><span>🎉 Target achieved! ' + esc(batTeam.name) + (isSuperOver ? " won the Super Over!" : " won the match!") + '</span><button class="btn btn-primary btn-sm" type="button" data-action="auto-complete-match" data-id="' + esc(match.id) + '">Finish &amp; Update Points Table</button></div>';
    } else if (isTiedNow) {
      banners += '<div class="alert-banner alert-warn"><span>🔥 Scores Tied (' + sc.runs + " - " + prevSumInPair.runs + ')! Play a 1-Over Super Over to decide the winner!</span>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '<button class="btn btn-primary btn-sm" type="button" data-action="start-super-over" data-id="' + esc(match.id) + '">⚡ Start Super Over (1 Over)</button>' +
        '<button class="btn btn-sm" type="button" data-action="auto-complete-match" data-id="' + esc(match.id) + '">End as Tie</button>' +
        "</div></div>";
    } else if (isAllOut || isOversDone) {
      if (!isSecondOfPair) {
        banners += '<div class="alert-banner alert-info"><span>' + (isSuperOver ? "⚡ Super Over 1st Innings" : "1st Innings") + " complete (" + sc.runs + "-" + sc.wickets + " in " + sc.oversText + ' ov). Target: ' + (sc.runs + 1) + '</span><button class="btn btn-primary btn-sm" type="button" data-action="' + (isSuperOver ? "start-so-second-inn" : "start-second-inn") + '" data-id="' + esc(match.id) + '">Start ' + (isSuperOver ? "Super Over Chase" : "2nd Innings") + "</button></div>";
      } else {
        banners += '<div class="alert-banner alert-info"><span>' + (isSuperOver ? "⚡ Super Over complete!" : "Match complete!") + ' Ready to publish final result &amp; update Points Table / NRR.</span><button class="btn btn-primary btn-sm" type="button" data-action="auto-complete-match" data-id="' + esc(match.id) + '">Finish &amp; Update Points Table</button></div>';
      }
    } else {
      if (needNewBowler) {
        var nextOvNum = Math.floor(sc.legalBalls / 6) + 1;
        banners += '<div class="alert-banner alert-warn"><span>' +
          (sc.legalBalls > 0 && sc.legalBalls % 6 === 0
            ? "Over " + (sc.legalBalls / 6) + " complete! Strike changed automatically — select the bowler for Over " + nextOvNum + " below."
            : "Please select the current bowler below to resume scoring.") +
          "</span></div>";
      }
      if (needNewBatter) {
        banners += '<div class="alert-banner alert-warn"><span>Wicket! Select the incoming batter before recording the next ball.</span></div>';
      }
    }

    var isPowerBallNext = !inningsEnded && sc.legalBalls % 6 === 2;
    if (isPowerBallNext) {
      var pbBallRef = E.formatBallNumber(sc.legalBalls);
      banners += '<div class="power-ball-banner"><span class="power-ball-chip">⚡ POWER BALL</span><span>Ball <strong>' + esc(pbBallRef) + '</strong> — Runs doubled (×2) on team scorecard! <strong>Wicket = -5 team runs</strong> (batter &amp; bowler tallies unaffected).</span></div>';
    }

    var disablePad = inningsEnded || !inn.strikerId || !inn.nonStrikerId || !inn.currentBowlerId || needNewBatter;

    function batterOpts(selectedId, excludeId) {
      return '<option value="">-- Select Batter --</option>' + notOutBatters.map(function (p) {
        var rec = sc.batterMap[p.id];
        var lbl = p.name + (p.isCaptain ? " (c)" : "") + (p.isWK ? " (wk)" : "") + (rec ? " · " + rec.runs + "(" + rec.balls + ")" : "");
        return '<option value="' + esc(p.id) + '"' + (p.id === selectedId ? " selected" : "") + (p.id === excludeId ? " disabled" : "") + ">" + esc(lbl) + "</option>";
      }).join("");
    }

    function bowlerOpts(selectedId) {
      return '<option value="">-- Select Bowler for Next Over --</option>' + bowlPlayers.map(function (p) {
        var rec = sc.bowlerMap[p.id];
        var prevTag = (inn.lastBowlerId && inn.lastBowlerId === p.id && !selectedId) ? " [prev over]" : "";
        var lbl = p.name + prevTag + (rec ? " · " + rec.oversText + "-" + rec.maidens + "-" + rec.runs + "-" + rec.wickets : "");
        return '<option value="' + esc(p.id) + '"' + (p.id === selectedId ? " selected" : "") + ">" + esc(lbl) + "</option>";
      }).join("");
    }

    var curStriker = sc.batterMap[inn.strikerId];
    var curNonStriker = sc.batterMap[inn.nonStrikerId];
    var curBowler = sc.bowlerMap[inn.currentBowlerId];

    var recentBalls = sc.currentOverBalls.length > 0
      ? sc.currentOverBalls
      : (sc.overs.length ? sc.overs[sc.overs.length - 1].balls : []);
    var latestComm = [];
    for (var o = sc.overs.length - 1; o >= 0 && latestComm.length < 7; o--) {
      var ob = sc.overs[o].balls;
      for (var k = ob.length - 1; k >= 0 && latestComm.length < 7; k--) {
        latestComm.push(ob[k]);
      }
    }

    return (
      switcher +
      '<div class="card">' +
      '<div class="scorer-banner">' +
      "<div>" +
      '<div style="font-size:12px;opacity:0.9;text-transform:uppercase;letter-spacing:0.5px;">Match ' + esc(match.matchNo) + " · " + esc(match.stage) + " · " + (isSuperOver ? "⚡ SUPER OVER (" + (isSecondOfPair ? "2nd" : "1st") + " Inn)" : ((match.currentInningsIndex + 1) + (match.currentInningsIndex === 0 ? "st" : "nd") + " Innings")) + "</div>" +
      '<div style="font-size:17px;font-weight:700;margin-top:2px;">' + esc(batTeam ? batTeam.name : "") + " vs " + esc(bowlTeam ? bowlTeam.name : "") + "</div>" +
      '<div class="scorer-score-big">' + sc.runs + "-" + sc.wickets + "<span>(" + sc.oversText + " / " + (isSuperOver ? 1 : match.overs) + " ov)</span></div>" +
      "</div>" +
      '<div style="text-align:right;font-size:13px;">' +
      "<div>CRR: <strong>" + sc.runRate + "</strong></div>" +
      (target !== null ? "<div>Target: <strong>" + target + "</strong> · Need <strong>" + Math.max(0, target - sc.runs) + "</strong> in <strong>" + Math.max(0, maxBalls - sc.legalBalls) + "</strong>b</div>" : "<div>" + esc(batTeam ? batTeam.code : "") + " batting first</div>") +
      '<div style="margin-top:6px;" class="ball-strip">' + renderBallPills(recentBalls) + "</div>" +
      "</div></div>" +
      '<div style="padding:12px 14px 0;">' + banners + "</div>" +
      '<div class="scorer-grid">' +
      // Left column: Crease selectors + Big Scoring Pad
      "<div>" +
      '<div class="crease-box">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">' +
      '<span class="pad-group-label" style="margin:0;">Current Batters</span>' +
      '<button class="btn btn-xs" type="button" id="swapStrikeBtn">⇄ Swap Strike</button>' +
      "</div>" +
      '<div class="crease-player-row">' +
      '<div class="crease-select-group"><span class="striker-star">★ ON</span><select class="form-control" id="strikerSelect">' + batterOpts(inn.strikerId, inn.nonStrikerId) + "</select></div>" +
      '<strong style="font-variant-numeric:tabular-nums;">' + (curStriker ? curStriker.runs + "(" + curStriker.balls + ")" : "—") + "</strong>" +
      "</div>" +
      '<div class="crease-player-row">' +
      '<div class="crease-select-group"><span class="badge badge-group">NON</span><select class="form-control" id="nonStrikerSelect">' + batterOpts(inn.nonStrikerId, inn.strikerId) + "</select></div>" +
      '<span style="font-variant-numeric:tabular-nums;color:var(--text-secondary);">' + (curNonStriker ? curNonStriker.runs + "(" + curNonStriker.balls + ")" : "—") + "</span>" +
      "</div>" +
      '<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-light);">' +
      '<div class="pad-group-label">Current Bowler</div>' +
      '<div class="crease-player-row" style="padding-bottom:0;">' +
      '<div class="crease-select-group"><select class="form-control' + (needNewBowler ? " select-required" : "") + '" id="bowlerSelect">' + bowlerOpts(inn.currentBowlerId) + "</select></div>" +
      '<span style="font-variant-numeric:tabular-nums;font-weight:700;">' + (curBowler ? curBowler.wickets + "-" + curBowler.runs + " (" + curBowler.oversText + ")" : "—") + "</span>" +
      "</div></div></div>" +
      '<div class="scoring-pad">' +
      '<div><div class="pad-group-label">' + (isPowerBallNext ? '⚡ POWER BALL Runs (×2 Team Score!)' : 'Runs off the bat (Legal Ball)') + '</div>' +
      '<div class="run-buttons' + (isPowerBallNext ? ' power-active' : '') + '">' +
      '<button class="run-btn" data-action="score-run" data-runs="0" ' + (disablePad ? "disabled" : "") + ' type="button">0<small>Dot</small></button>' +
      '<button class="run-btn" data-action="score-run" data-runs="1" ' + (disablePad ? "disabled" : "") + ' type="button">1<small>' + (isPowerBallNext ? 'Team +2' : 'Run') + '</small></button>' +
      '<button class="run-btn" data-action="score-run" data-runs="2" ' + (disablePad ? "disabled" : "") + ' type="button">2<small>' + (isPowerBallNext ? 'Team +4' : 'Runs') + '</small></button>' +
      '<button class="run-btn" data-action="score-run" data-runs="3" ' + (disablePad ? "disabled" : "") + ' type="button">3<small>' + (isPowerBallNext ? 'Team +6' : 'Runs') + '</small></button>' +
      '<button class="run-btn r-4" data-action="score-run" data-runs="4" ' + (disablePad ? "disabled" : "") + ' type="button">4<small>' + (isPowerBallNext ? 'Team +8' : 'Four') + '</small></button>' +
      '<button class="run-btn r-6" data-action="score-run" data-runs="6" ' + (disablePad ? "disabled" : "") + ' type="button">6<small>' + (isPowerBallNext ? 'Team +12' : 'Six') + '</small></button>' +
      "</div></div>" +
      '<div><div class="pad-group-label">' + (isPowerBallNext ? 'Extras (⚡ ×2 Team Runs on Power Ball)' : 'Extras') + '</div>' +
      '<div class="extras-buttons">' +
      '<button class="extra-btn" data-action="score-extra" data-extra="wide" ' + (disablePad ? "disabled" : "") + ' type="button">Wide (WD)</button>' +
      '<button class="extra-btn" data-action="score-extra" data-extra="noball" ' + (disablePad ? "disabled" : "") + ' type="button">No Ball (NB)</button>' +
      '<button class="extra-btn" data-action="score-extra" data-extra="bye" ' + (disablePad ? "disabled" : "") + ' type="button">Bye (B)</button>' +
      '<button class="extra-btn" data-action="score-extra" data-extra="legbye" ' + (disablePad ? "disabled" : "") + ' type="button">Leg Bye (LB)</button>' +
      '<button class="extra-btn extra-other" data-action="score-extra" data-extra="other" ' + (inningsEnded || !inn.strikerId || !inn.nonStrikerId ? "disabled" : "") + ' type="button">+ Extra Runs</button>' +
      "</div></div>" +
      '<button class="wicket-btn" data-action="open-wicket" ' + (disablePad ? "disabled" : "") + ' type="button">OUT / WICKET</button>' +
      '<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:4px;">' +
      '<button class="btn btn-sm" data-action="undo-ball" ' + ((inn.balls && inn.balls.length) ? "" : "disabled") + ' type="button">↶ Undo Last Ball</button>' +
      (match.currentInningsIndex === 0
        ? '<button class="btn btn-sm btn-warning" data-action="start-second-inn" data-id="' + esc(match.id) + '" type="button">End Inn / 2nd Inn</button>'
        : '<button class="btn btn-sm btn-warning" data-action="manual-result" data-id="' + esc(match.id) + '" type="button">Set Result / End</button>') +
      '<button class="btn btn-sm" data-action="open-scorecard" data-id="' + esc(match.id) + '" type="button">View Scorecard</button>' +
      '<button class="btn btn-sm btn-danger" data-action="restart-match" data-id="' + esc(match.id) + '" type="button">↻ Restart Match</button>' +
      "</div></div></div>" +
      // Right column: Recent ball-by-ball feed + quick mini table
      "<div>" +
      '<div class="crease-box">' +
      '<div class="pad-group-label">Recent Balls (Live Feed)</div>' +
      (latestComm.length
        ? latestComm.map(function (bl) {
            return '<div class="commentary-line"><span class="comm-over-num">' + esc(bl.overRef) + '</span><span class="ball-pill ' + bl.badgeClass + '" style="min-width:22px;height:22px;font-size:10px;">' + esc(bl.badgeLabel) + '</span><span class="comm-text">' + esc(bl.commentary) + "</span></div>";
          }).join("")
        : '<div style="font-size:12.5px;color:var(--text-muted);padding:8px 0;">Record your first ball to start live updates!</div>') +
      "</div>" +
      '<div class="crease-box" style="margin-bottom:0;">' +
      '<div class="pad-group-label">Innings Summary</div>' +
      '<div style="font-size:12.5px;color:var(--text-secondary);display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
      "<span>Legal Balls: <strong>" + sc.legalBalls + " / " + maxBalls + "</strong></span>" +
      "<span>Wickets: <strong>" + sc.wickets + " / " + maxWkts + "</strong></span>" +
      "<span>Extras: <strong>" + sc.extras.total + "</strong> (w:" + sc.extras.wide + " nb:" + sc.extras.noball + (sc.extras.other > 0 ? " ex:" + sc.extras.other : "") + (sc.extras.power > 0 ? " pb:" + sc.extras.power : "") + ")</span>" +
      "<span>Over: <strong>" + sc.oversText + "</strong>" + (sc.extras.power > 0 ? ' · <strong style="color:#b45309;">⚡ +' + sc.extras.power + "</strong>" : "") + "</span>" +
      "</div></div></div>" +
      "</div></div>"
    );
  }

  function recordDelivery(matchId, ballData) {
    var match = ui.state.matches.find(function (m) { return m.id === matchId; });
    if (!match || match.status !== "live") return;
    var inn = match.innings[match.currentInningsIndex];
    if (!inn) return;

    var prevLegal = E.computeInnings(inn, ui.state).legalBalls;

    var ball = {
      id: E.uid("b"),
      bowlerId: inn.currentBowlerId || inn.lastBowlerId || null,
      strikerId: inn.strikerId,
      nonStrikerId: inn.nonStrikerId,
      runsOffBat: Number(ballData.runsOffBat) || 0,
      extraType: ballData.extraType || null,
      extraRuns: Number(ballData.extraRuns) || 0,
      isLegal: ballData.extraType === "other" ? !!ballData.isLegal : undefined,
      note: ballData.note || "",
      wicket: ballData.wicket || null
    };

    if (!inn.balls) inn.balls = [];
    inn.balls.push(ball);

    // Rotate strike on odd physical runs taken (not on generic penalty/other extras)
    var ranRuns = 0;
    if (ball.extraType === "other") {
      ranRuns = 0;
    } else if (ball.extraType === "wide" || ball.extraType === "bye" || ball.extraType === "legbye") {
      ranRuns = ball.extraRuns;
    } else if (ball.extraType === "noball") {
      ranRuns = ball.runsOffBat + ball.extraRuns;
    } else {
      ranRuns = ball.runsOffBat;
    }
    if (ranRuns % 2 === 1) {
      var tmp = inn.strikerId;
      inn.strikerId = inn.nonStrikerId;
      inn.nonStrikerId = tmp;
    }

    // Handle wicket replacement
    if (ball.wicket) {
      var outId = ball.wicket.outPlayerId;
      var newBatterId = ballData.newBatterId || "";
      if (inn.strikerId === outId) {
        inn.strikerId = newBatterId || null;
      } else if (inn.nonStrikerId === outId) {
        inn.nonStrikerId = newBatterId || null;
      }
      if (!newBatterId) ui.needsNextBatterForMatch = match.id;
      else ui.needsNextBatterForMatch = null;
    }

    // Check all out first
    var batTeam = E.getTeam(ui.state, inn.battingTeamId);
    var afterSum = E.computeInnings(inn, ui.state);
    var isSuperOver = !!(inn && inn.isSuperOver) || match.currentInningsIndex >= 2;
    var maxBalls = isSuperOver ? 6 : (Number(match.overs) || 6) * 6;
    var maxWkts = isSuperOver ? Math.min(2, E.maxWicketsForTeam(batTeam)) : E.maxWicketsForTeam(batTeam);
    var isAllOutNow = afterSum.wickets >= maxWkts;
    if (isAllOutNow) {
      inn.allOut = true;
    }

    // Check end of 6-ball over -> auto-rotate strike AND clear bowler to require next bowler selection!
    var legal = E.isLegalDelivery(ball);
    var newLegal = prevLegal + (legal ? 1 : 0);
    var isSecondOfPair = (match.currentInningsIndex % 2 === 1);
    var prevInnInPair = isSecondOfPair ? match.innings[match.currentInningsIndex - 1] : null;
    var target = prevInnInPair ? E.computeInnings(prevInnInPair, ui.state).runs + 1 : null;
    var isChasedNow = target !== null && afterSum.runs >= target;
    if (legal && newLegal > 0 && newLegal % 6 === 0 && !isAllOutNow && !isChasedNow && newLegal < maxBalls) {
      // Auto rotate strike at end of every over
      var sw = inn.strikerId;
      inn.strikerId = inn.nonStrikerId;
      inn.nonStrikerId = sw;
      // Clear bowler so scorer MUST select the bowler for the next over
      inn.lastBowlerId = inn.currentBowlerId;
      inn.currentBowlerId = null;
      ui.needsNextBowlerForMatch = match.id;
      showToast("Over " + (newLegal / 6) + " complete! Strike changed — select bowler for Over " + ((newLegal / 6) + 1), "warn");
    } else if (legal) {
      ui.needsNextBowlerForMatch = null;
    }

    saveState("match", match.id);
    renderAll();
  }

  function undoLastBall() {
    var match = ui.state.matches.find(function (m) { return m.id === ui.activeScorerMatchId; });
    if (!match) return;
    var inn = match.innings[match.currentInningsIndex];
    if (!inn || !inn.balls || !inn.balls.length) return;
    var removed = inn.balls.pop();
    inn.strikerId = removed.strikerId;
    inn.nonStrikerId = removed.nonStrikerId;
    inn.currentBowlerId = removed.bowlerId;
    inn.allOut = false;
    ui.needsNextBatterForMatch = null;
    ui.needsNextBowlerForMatch = null;
    saveState("match", match.id);
    showToast("Undid last ball");
    renderAll();
  }

  /* ----- Extras Modal ----- */
  function openExtraModal(extraType) {
    var match = ui.state.matches.find(function (m) { return m.id === ui.activeScorerMatchId; });
    if (!match) return;

    if (extraType === "wide") {
      openModal(
        "Wide Ball (WD)",
        '<p style="margin-top:0;font-size:13px;color:var(--text-secondary);">Wide adds +1 penalty run and does <strong>not</strong> count as a legal ball. Select any additional runs taken:</p>' +
        '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">' +
        [0, 1, 2, 3, 4].map(function (r) {
          return '<button class="btn" style="height:46px;font-weight:800;" type="button" data-pick-extra="' + r + '">WD' + (r > 0 ? " + " + r : "") + ' <small style="font-weight:500;">(' + (r + 1) + ' total)</small></button>';
        }).join("") + "</div>"
      );
      document.querySelectorAll("[data-pick-extra]").forEach(function (btn) {
        btn.onclick = function () {
          var er = Number(btn.getAttribute("data-pick-extra")) || 0;
          closeModal();
          recordDelivery(match.id, { extraType: "wide", extraRuns: er, runsOffBat: 0 });
        };
      });
    } else if (extraType === "noball") {
      openModal(
        "No Ball (NB)",
        '<p style="margin-top:0;font-size:13px;color:var(--text-secondary);">No Ball adds +1 penalty run and does <strong>not</strong> count as a legal ball. Pick runs scored off the bat:</p>' +
        '<div class="pad-group-label">Runs off the bat</div>' +
        '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;">' +
        [0, 1, 2, 3, 4, 6].map(function (r) {
          return '<button class="btn" style="height:44px;font-weight:800;" type="button" data-nb-bat="' + r + '">NB + ' + r + " (bat)</button>";
        }).join("") + "</div>" +
        '<div class="pad-group-label">Or No Ball + Byes</div>' +
        '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;">' +
        [1, 2, 3, 4].map(function (r) {
          return '<button class="btn" style="height:40px;font-weight:700;" type="button" data-nb-bye="' + r + '">NB+' + r + "B</button>";
        }).join("") + "</div>"
      );
      document.querySelectorAll("[data-nb-bat]").forEach(function (btn) {
        btn.onclick = function () {
          var br = Number(btn.getAttribute("data-nb-bat")) || 0;
          closeModal();
          recordDelivery(match.id, { extraType: "noball", runsOffBat: br, extraRuns: 0 });
        };
      });
      document.querySelectorAll("[data-nb-bye]").forEach(function (btn) {
        btn.onclick = function () {
          var er = Number(btn.getAttribute("data-nb-bye")) || 0;
          closeModal();
          recordDelivery(match.id, { extraType: "noball", runsOffBat: 0, extraRuns: er });
        };
      });
    } else if (extraType === "other") {
      openModal(
        "Add Extra Runs",
        '<p style="margin-top:0;font-size:13px;color:var(--text-secondary);">Add runs directly to the team\'s <strong>Extras</strong> total (not credited to batter or bowler).</p>' +
        '<div class="pad-group-label">Quick Add</div>' +
        '<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-bottom:12px;">' +
        [1, 2, 3, 4, 5, 6].map(function (r) {
          return '<button class="btn" style="height:42px;font-weight:800;padding:0;" type="button" data-quick-other="' + r + '">+' + r + "</button>";
        }).join("") + "</div>" +
        '<form id="otherExtraForm" class="form-grid">' +
        '<div class="form-field"><label>Custom Extra Runs</label><input class="form-control" id="oxRuns" type="number" min="1" max="100" value="1" required /></div>' +
        '<div class="form-field"><label>Note / Reason (optional)</label><input class="form-control" id="oxNote" placeholder="e.g. Penalty, Overthrow" /></div>' +
        '<div class="form-field full" style="flex-direction:row;align-items:center;gap:8px;">' +
        '<input id="oxLegal" type="checkbox" /><label for="oxLegal" style="margin:0;">Count as a legal ball (toward 6-ball over)</label></div>' +
        "</form>",
        '<button class="btn" type="button" id="oxCancelBtn">Cancel</button>' +
        '<button class="btn btn-primary" type="submit" form="otherExtraForm">Add to Extras</button>'
      );
      document.getElementById("oxCancelBtn").onclick = closeModal;
      document.querySelectorAll("[data-quick-other]").forEach(function (btn) {
        btn.onclick = function () {
          var er = Number(btn.getAttribute("data-quick-other")) || 1;
          var note = (document.getElementById("oxNote").value || "").trim();
          var isLegal = document.getElementById("oxLegal").checked;
          closeModal();
          recordDelivery(match.id, { extraType: "other", extraRuns: er, runsOffBat: 0, isLegal: isLegal, note: note });
          showToast("Added +" + er + " extra run" + (er === 1 ? "" : "s"));
        };
      });
      document.getElementById("otherExtraForm").onsubmit = function (e) {
        e.preventDefault();
        var er = Math.max(1, Number(document.getElementById("oxRuns").value) || 1);
        var note = (document.getElementById("oxNote").value || "").trim();
        var isLegal = document.getElementById("oxLegal").checked;
        closeModal();
        recordDelivery(match.id, { extraType: "other", extraRuns: er, runsOffBat: 0, isLegal: isLegal, note: note });
        showToast("Added +" + er + " extra run" + (er === 1 ? "" : "s"));
      };
    } else {
      var label = extraType === "bye" ? "Byes (B)" : "Leg Byes (LB)";
      openModal(
        label,
        '<p style="margin-top:0;font-size:13px;color:var(--text-secondary);">Counts as a legal ball. Runs go to Extras (not credited to batter or bowler):</p>' +
        '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;">' +
        [1, 2, 3, 4].map(function (r) {
          return '<button class="btn" style="height:48px;font-weight:800;" type="button" data-pick-bye="' + r + '">' + r + " " + (extraType === "bye" ? "B" : "LB") + "</button>";
        }).join("") + "</div>"
      );
      document.querySelectorAll("[data-pick-bye]").forEach(function (btn) {
        btn.onclick = function () {
          var er = Number(btn.getAttribute("data-pick-bye")) || 1;
          closeModal();
          recordDelivery(match.id, { extraType: extraType, extraRuns: er, runsOffBat: 0 });
        };
      });
    }
  }

  /* ----- Wicket / OUT Modal (Bowled, Caught, Stumped, LBW, Run Out, etc.) ----- */
  function openWicketModal() {
    var match = ui.state.matches.find(function (m) { return m.id === ui.activeScorerMatchId; });
    if (!match) return;
    var inn = match.innings[match.currentInningsIndex];
    var sc = E.computeInnings(inn, ui.state);
    var batTeam = sc.batTeam;
    var bowlTeam = sc.bowlTeam;
    var striker = E.getPlayer(batTeam, inn.strikerId);
    var nonStriker = E.getPlayer(batTeam, inn.nonStrikerId);
    var wkPlayer = (bowlTeam.players || []).find(function (p) { return p.isWK; });

    var incomingOpts = (batTeam.players || []).filter(function (p) {
      if (p.id === inn.strikerId || p.id === inn.nonStrikerId) return false;
      var rec = sc.batterMap[p.id];
      return !rec || !rec.isOut;
    });

    var fielderOpts = '<option value="">-- Select Fielder --</option>' +
      (bowlTeam.players || []).map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(p.name + (p.isWK ? " (wk)" : "") + (p.isCaptain ? " (c)" : "")) + "</option>";
      }).join("");

    openModal(
      "Record Wicket (OUT)",
      '<form id="wicketForm" class="form-grid">' +
      '<div class="form-field full"><label>Dismissal Type</label>' +
      '<select class="form-control" id="wkType">' +
      '<option value="caught">Caught (c Fielder b Bowler)</option>' +
      '<option value="bowled">Bowled (b Bowler)</option>' +
      '<option value="stumped">Stumped (st Keeper b Bowler)</option>' +
      '<option value="lbw">LBW (lbw b Bowler)</option>' +
      '<option value="runout">Run Out (select fielder &amp; batter)</option>' +
      '<option value="caughtandbowled">Caught &amp; Bowled (c &amp; b Bowler)</option>' +
      '<option value="hitwicket">Hit Wicket</option>' +
      "</select></div>" +
      '<div class="form-field"><label>Who is Out?</label>' +
      '<select class="form-control" id="wkOutPlayer">' +
      '<option value="' + esc(inn.strikerId) + '">' + esc(striker ? striker.name : "Striker") + " (Striker)</option>" +
      '<option value="' + esc(inn.nonStrikerId) + '">' + esc(nonStriker ? nonStriker.name : "Non-Striker") + " (Non-Striker)</option>" +
      "</select></div>" +
      '<div class="form-field"><label>Runs Completed on Ball</label>' +
      '<select class="form-control" id="wkRuns">' +
      '<option value="0">0 runs</option><option value="1">1 run</option><option value="2">2 runs</option><option value="3">3 runs</option>' +
      "</select></div>" +
      '<div class="form-field full" id="fielderWrap"><label id="fielderLabel">Fielder (Catch / Stumping / Run Out)</label>' +
      '<select class="form-control" id="wkFielder">' + fielderOpts + "</select></div>" +
      '<div class="form-field full hidden" id="assistWrap"><label>2nd Fielder / Assist (optional for Run Out)</label>' +
      '<select class="form-control" id="wkAssist">' + fielderOpts + "</select></div>" +
      '<div class="form-field full"><label>Delivery Type</label>' +
      '<select class="form-control" id="wkExtraType">' +
      '<option value="">Legal Ball</option>' +
      '<option value="wide">Wide (stumping / run out)</option>' +
      '<option value="noball">No Ball (run out only)</option>' +
      "</select></div>" +
      (incomingOpts.length
        ? '<div class="form-field full"><label>Next Batter (optional — select now or after)</label>' +
          '<select class="form-control" id="wkNextBatter"><option value="">-- Choose Later --</option>' +
          incomingOpts.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>"; }).join("") +
          "</select></div>"
        : "") +
      "</form>",
      '<button class="btn" type="button" id="wkCancelBtn">Cancel</button>' +
      '<button class="btn btn-danger" type="submit" form="wicketForm">Confirm OUT</button>'
    );

    var typeEl = document.getElementById("wkType");
    var fielderWrap = document.getElementById("fielderWrap");
    var fielderLabel = document.getElementById("fielderLabel");
    var assistWrap = document.getElementById("assistWrap");
    var fielderSel = document.getElementById("wkFielder");

    function updateFieldsVisibility() {
      var tp = typeEl.value;
      var needsFielder = (tp === "caught" || tp === "stumped" || tp === "runout");
      fielderWrap.classList.toggle("hidden", !needsFielder);
      assistWrap.classList.toggle("hidden", tp !== "runout");
      if (tp === "stumped") {
        fielderLabel.textContent = "Wicketkeeper (Stumping)";
        if (wkPlayer && !fielderSel.value) fielderSel.value = wkPlayer.id;
      } else if (tp === "caught") {
        fielderLabel.textContent = "Fielder who took the catch";
      } else if (tp === "runout") {
        fielderLabel.textContent = "Primary Fielder (Run Out)";
      }
    }
    typeEl.onchange = updateFieldsVisibility;
    updateFieldsVisibility();

    document.getElementById("wkCancelBtn").onclick = closeModal;
    document.getElementById("wicketForm").onsubmit = function (e) {
      e.preventDefault();
      var tp = typeEl.value;
      var outPlayerId = document.getElementById("wkOutPlayer").value;
      var runsVal = Number(document.getElementById("wkRuns").value) || 0;
      var fielderId = document.getElementById("wkFielder").value || null;
      var assistId = (tp === "runout" ? (document.getElementById("wkAssist").value || null) : null);
      var exType = document.getElementById("wkExtraType").value || null;
      var nextBatEl = document.getElementById("wkNextBatter");
      var newBatterId = nextBatEl ? nextBatEl.value : "";

      if ((tp === "caught" || tp === "stumped" || tp === "runout") && !fielderId) {
        showToast("Please select the fielder / wicketkeeper", "warn");
        return;
      }

      closeModal();
      recordDelivery(match.id, {
        runsOffBat: exType === "wide" ? 0 : runsVal,
        extraType: exType,
        extraRuns: exType === "wide" ? runsVal : 0,
        newBatterId: newBatterId,
        wicket: {
          type: tp,
          outPlayerId: outPlayerId,
          bowlerId: inn.currentBowlerId,
          fielderId: fielderId,
          assistFielderId: assistId
        }
      });
      showToast("WICKET recorded!", "error");
    };
  }

  /* ----- Start Match / Toss Modal ----- */
  function openStartMatchModal(matchId) {
    var match = ui.state.matches.find(function (m) { return m.id === matchId; });
    if (!match) return;
    var t1 = E.getTeam(ui.state, match.team1Id);
    var t2 = E.getTeam(ui.state, match.team2Id);
    if (!t1 || !t2) {
      showToast("Assign both teams in Edit Fixture before starting this match!", "warn");
      openEditFixtureModal(match.id);
      return;
    }
    if (t1.players.length < 2 || t2.players.length < 2) {
      showToast("Both teams need at least 2 players to start!", "warn");
      return;
    }

    openModal(
      "Start Match " + match.matchNo + " · Toss & Openers",
      '<form id="tossForm" class="form-grid">' +
      '<div class="form-field"><label>Toss Winner</label>' +
      '<select class="form-control" id="tossWinner">' +
      '<option value="' + esc(t1.id) + '">' + esc(t1.name) + "</option>" +
      '<option value="' + esc(t2.id) + '">' + esc(t2.name) + "</option>" +
      "</select></div>" +
      '<div class="form-field"><label>Decision</label>' +
      '<select class="form-control" id="tossDecision">' +
      '<option value="bat">Bat First</option>' +
      '<option value="bowl">Bowl First</option>' +
      "</select></div>" +
      '<div class="form-field"><label>Match Overs</label>' +
      '<input class="form-control" id="tossOvers" type="number" min="1" max="50" value="' + esc(match.overs) + '" /></div>' +
      '<div class="form-field"><label>Batting First</label>' +
      '<input class="form-control" id="batFirstPreview" type="text" readonly style="background:var(--surface-alt);" /></div>' +
      '<div class="form-field"><label>Opening Striker</label><select class="form-control" id="openStriker"></select></div>' +
      '<div class="form-field"><label>Opening Non-Striker</label><select class="form-control" id="openNonStriker"></select></div>' +
      '<div class="form-field full"><label>Opening Bowler</label><select class="form-control" id="openBowler"></select></div>' +
      "</form>",
      '<button class="btn" type="button" id="tossCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="tossForm">Go LIVE!</button>'
    );

    var wEl = document.getElementById("tossWinner");
    var dEl = document.getElementById("tossDecision");
    var pEl = document.getElementById("batFirstPreview");
    var sEl = document.getElementById("openStriker");
    var nsEl = document.getElementById("openNonStriker");
    var bwEl = document.getElementById("openBowler");

    function refreshOpeners() {
      var winner = wEl.value;
      var dec = dEl.value;
      var batId = dec === "bat" ? winner : (winner === t1.id ? t2.id : t1.id);
      var bowlId = batId === t1.id ? t2.id : t1.id;
      var bt = batId === t1.id ? t1 : t2;
      var bw = bowlId === t1.id ? t1 : t2;
      pEl.value = bt.name;
      sEl.innerHTML = bt.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === 0 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("");
      nsEl.innerHTML = bt.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === 1 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("");
      bwEl.innerHTML = bw.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === bw.players.length - 1 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("");
    }
    wEl.onchange = refreshOpeners;
    dEl.onchange = refreshOpeners;
    refreshOpeners();

    document.getElementById("tossCancelBtn").onclick = closeModal;
    document.getElementById("tossForm").onsubmit = function (e) {
      e.preventDefault();
      if (sEl.value === nsEl.value) {
        showToast("Striker and Non-Striker must be different players", "warn");
        return;
      }
      var winner = wEl.value;
      var dec = dEl.value;
      var batId = dec === "bat" ? winner : (winner === t1.id ? t2.id : t1.id);
      var bowlId = batId === t1.id ? t2.id : t1.id;
      match.overs = Math.max(1, Number(document.getElementById("tossOvers").value) || match.overs);
      match.tossWinnerId = winner;
      match.tossDecision = dec;
      match.status = "live";
      match.scheduledTime = "Live Now";
      match.currentInningsIndex = 0;
      match.innings = [{
        battingTeamId: batId,
        bowlingTeamId: bowlId,
        strikerId: sEl.value,
        nonStrikerId: nsEl.value,
        currentBowlerId: bwEl.value,
        balls: [],
        allOut: false
      }];
      ui.activeScorerMatchId = match.id;
      ui.selectedScorecardMatchId = match.id;
      ui.selectedInningsIdx = 0;
      ui.adminTab = "scorer";
      saveState("match", match.id);
      closeModal();
      showToast("Match " + match.matchNo + " is now LIVE!");
      renderAll();
    };
  }

  /* ----- Start 2nd Innings Modal ----- */
  function openSecondInningsModal(matchId) {
    var match = ui.state.matches.find(function (m) { return m.id === matchId; });
    if (!match || !match.innings[0]) return;
    var inn1 = match.innings[0];
    var s1 = E.computeInnings(inn1, ui.state);
    var batTeam = E.getTeam(ui.state, inn1.bowlingTeamId);
    var bowlTeam = E.getTeam(ui.state, inn1.battingTeamId);

    openModal(
      "Start 2nd Innings · Target " + (s1.runs + 1),
      '<p style="margin-top:0;font-size:13px;color:var(--text-secondary);"><strong>' + esc(bowlTeam.name) + "</strong> scored <strong>" + s1.runs + "-" + s1.wickets + " (" + s1.oversText + " ov)</strong>.<br/>" + esc(batTeam.name) + " need <strong>" + (s1.runs + 1) + "</strong> runs in " + match.overs + " overs.</p>" +
      '<form id="inn2Form" class="form-grid">' +
      '<div class="form-field"><label>Opening Striker</label><select class="form-control" id="i2Striker">' +
      batTeam.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === 0 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") +
      "</select></div>" +
      '<div class="form-field"><label>Opening Non-Striker</label><select class="form-control" id="i2NonStriker">' +
      batTeam.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === 1 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") +
      "</select></div>" +
      '<div class="form-field full"><label>Opening Bowler</label><select class="form-control" id="i2Bowler">' +
      bowlTeam.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === bowlTeam.players.length - 1 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") +
      "</select></div></form>",
      '<button class="btn" type="button" id="i2CancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="inn2Form">Start Chase</button>'
    );

    document.getElementById("i2CancelBtn").onclick = closeModal;
    document.getElementById("inn2Form").onsubmit = function (e) {
      e.preventDefault();
      var st = document.getElementById("i2Striker").value;
      var ns = document.getElementById("i2NonStriker").value;
      var bw = document.getElementById("i2Bowler").value;
      if (st === ns) { showToast("Choose two different batters", "warn"); return; }
      match.innings[1] = {
        battingTeamId: batTeam.id,
        bowlingTeamId: bowlTeam.id,
        strikerId: st,
        nonStrikerId: ns,
        currentBowlerId: bw,
        balls: [],
        allOut: false
      };
      match.currentInningsIndex = 1;
      ui.selectedInningsIdx = 1;
      ui.needsNextBatterForMatch = null;
      ui.needsNextBowlerForMatch = null;
      saveState("match", match.id);
      closeModal();
      showToast("2nd Innings started!");
      renderAll();
    };
  }

  function requireAdmin() {
    if (ui.isAdmin && sessionStorage.getItem(SESSION_PW_KEY) === ADMIN_PW) return true;
    showToast("Authorised login (password 2590) required", "error");
    openLoginModal();
    return false;
  }

  function restartMatch(matchId) {
    if (!requireAdmin()) return;
    var match = (ui.state.matches || []).find(function (m) { return m.id === matchId; });
    if (!match) return;
    if (!confirm("Restart Match " + match.matchNo + "? All recorded balls, scores, and results for this match will be reset to 0.")) return;
    match.status = "upcoming";
    match.scheduledTime = "Ready to Start";
    match.tossWinnerId = null;
    match.tossDecision = "bat";
    match.currentInningsIndex = 0;
    match.innings = [];
    match.winnerTeamId = null;
    match.resultType = null;
    match.resultText = "";
    if (ui.activeScorerMatchId === match.id) ui.activeScorerMatchId = null;
    ui.needsNextBatterForMatch = null;
    ui.needsNextBowlerForMatch = null;
    saveState("match", match.id);
    ensureDefaultSelections();
    showToast("Match " + match.matchNo + " reset! Click Start to begin fresh.", "warn");
    renderAll();
  }

  function openStartSuperOverModal(matchId, isSecondHalf) {
    if (!requireAdmin()) return;
    var match = ui.state.matches.find(function (m) { return m.id === matchId; });
    if (!match || !match.innings || match.innings.length < 2) return;

    var batTeam, bowlTeam, title, intro;
    if (!isSecondHalf) {
      // Per ICC rules, team that batted 2nd in the previous pair bats 1st in the Super Over
      var lastInn = match.innings[match.innings.length - 1];
      batTeam = E.getTeam(ui.state, lastInn.battingTeamId);
      bowlTeam = E.getTeam(ui.state, lastInn.bowlingTeamId);
      title = "⚡ Start Super Over (1 Over · Max 2 Wickets)";
      intro = "Scores are tied! <strong>" + esc(batTeam.name) + "</strong> will bat first in the 1-over Super Over.";
    } else {
      var so1 = match.innings[match.innings.length - 1];
      var so1Sum = E.computeInnings(so1, ui.state);
      batTeam = E.getTeam(ui.state, so1.bowlingTeamId);
      bowlTeam = E.getTeam(ui.state, so1.battingTeamId);
      title = "⚡ Super Over Chase · Target " + (so1Sum.runs + 1);
      intro = "<strong>" + esc(bowlTeam.name) + "</strong> scored <strong>" + so1Sum.runs + "-" + so1Sum.wickets + "</strong>. <strong>" + esc(batTeam.name) + "</strong> need <strong>" + (so1Sum.runs + 1) + "</strong> runs in 1 over.";
    }

    openModal(
      title,
      '<p style="margin-top:0;font-size:13px;color:var(--text-secondary);">' + intro + "</p>" +
      '<form id="soForm" class="form-grid">' +
      '<div class="form-field"><label>Opening Striker</label><select class="form-control" id="soStriker">' +
      batTeam.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === 0 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") +
      "</select></div>" +
      '<div class="form-field"><label>Opening Non-Striker</label><select class="form-control" id="soNonStriker">' +
      batTeam.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === 1 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") +
      "</select></div>" +
      '<div class="form-field full"><label>Super Over Bowler</label><select class="form-control" id="soBowler">' +
      bowlTeam.players.map(function (p, i) { return '<option value="' + esc(p.id) + '"' + (i === bowlTeam.players.length - 1 ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") +
      "</select></div></form>",
      '<button class="btn" type="button" id="soCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="soForm">Start Super Over</button>'
    );

    document.getElementById("soCancelBtn").onclick = closeModal;
    document.getElementById("soForm").onsubmit = function (e) {
      e.preventDefault();
      var st = document.getElementById("soStriker").value;
      var ns = document.getElementById("soNonStriker").value;
      var bw = document.getElementById("soBowler").value;
      if (st === ns) { showToast("Choose two different batters", "warn"); return; }
      match.status = "live";
      match.winnerTeamId = null;
      match.resultType = null;
      match.resultText = "";
      match.innings.push({
        isSuperOver: true,
        battingTeamId: batTeam.id,
        bowlingTeamId: bowlTeam.id,
        strikerId: st,
        nonStrikerId: ns,
        currentBowlerId: bw,
        balls: [],
        allOut: false
      });
      match.currentInningsIndex = match.innings.length - 1;
      ui.activeScorerMatchId = match.id;
      ui.selectedScorecardMatchId = match.id;
      ui.selectedInningsIdx = match.currentInningsIndex;
      ui.needsNextBatterForMatch = null;
      ui.needsNextBowlerForMatch = null;
      saveState("match", match.id);
      closeModal();
      showToast("⚡ Super Over started!");
      renderAll();
    };
  }

  /* ----- Auto-Complete & Manual Result ----- */
  function autoCompleteMatch(matchId) {
    var match = ui.state.matches.find(function (m) { return m.id === matchId; });
    if (!match || !match.innings[0] || !match.innings[1]) return;

    match.status = "completed";
    if (match.innings.length >= 4) {
      var soIdx = match.innings.length - 2;
      var so1 = E.computeInnings(match.innings[soIdx], ui.state);
      var so2 = E.computeInnings(match.innings[soIdx + 1], ui.state);
      var sbt1 = E.getTeam(ui.state, match.innings[soIdx].battingTeamId);
      var sbt2 = E.getTeam(ui.state, match.innings[soIdx + 1].battingTeamId);
      if (so2.runs > so1.runs) {
        match.winnerTeamId = sbt2.id;
        match.resultType = "win";
        match.resultText = sbt2.name + " won via Super Over";
      } else if (so1.runs > so2.runs) {
        match.winnerTeamId = sbt1.id;
        match.resultType = "win";
        match.resultText = sbt1.name + " won via Super Over";
      } else {
        match.winnerTeamId = null;
        match.resultType = "tie";
        match.resultText = "Match Tied (Super Over Tied)";
      }
      saveState("match", match.id);
      showToast("Super Over finished! Points table & NRR updated.");
      renderAll();
      return;
    }

    var s1 = E.computeInnings(match.innings[0], ui.state);
    var s2 = E.computeInnings(match.innings[1], ui.state);
    var bt1 = E.getTeam(ui.state, match.innings[0].battingTeamId);
    var bt2 = E.getTeam(ui.state, match.innings[1].battingTeamId);

    if (s2.runs > s1.runs) {
      var wktsLeft = Math.max(1, E.maxWicketsForTeam(bt2) - s2.wickets);
      match.winnerTeamId = bt2.id;
      match.resultType = "win";
      match.resultText = bt2.name + " won by " + wktsLeft + " wicket" + (wktsLeft === 1 ? "" : "s");
    } else if (s1.runs > s2.runs) {
      var diff = s1.runs - s2.runs;
      match.winnerTeamId = bt1.id;
      match.resultType = "win";
      match.resultText = bt1.name + " won by " + diff + " run" + (diff === 1 ? "" : "s");
    } else {
      match.winnerTeamId = null;
      match.resultType = "tie";
      match.resultText = "Match Tied";
    }
    saveState("match", match.id);
    var postTables = E.computePointsTable(ui.state);
    if (!E.isPlayoffMatch(match) && postTables.qualification && postTables.qualification.allLeagueDone) {
      showToast("🎉 All league matches complete! Top 3 per group qualified (Q) — Playoffs ready!", "info");
    } else {
      showToast("Match finished! Points table & NRR updated.");
    }
    renderAll();
  }

  function openManualResultModal(matchId) {
    var match = ui.state.matches.find(function (m) { return m.id === matchId; });
    if (!match) return;
    var t1 = E.getTeam(ui.state, match.team1Id);
    var t2 = E.getTeam(ui.state, match.team2Id);
    openModal(
      "Set Final Match Result",
      '<form id="resForm" class="form-grid">' +
      '<div class="form-field full"><label>Outcome</label><select class="form-control" id="resOutcome">' +
      '<option value="' + esc(t1.id) + '">' + esc(t1.name) + " Won</option>" +
      '<option value="' + esc(t2.id) + '">' + esc(t2.name) + " Won</option>" +
      '<option value="tie">Match Tied (1 pt each)</option>' +
      '<option value="nr">No Result / Abandoned (1 pt each, excluded from NRR)</option>' +
      "</select></div>" +
      '<div class="form-field full"><label>Result Summary Text</label><input class="form-control" id="resText" placeholder="e.g. Mumbai won by 10 runs" value="' + esc(match.resultText || "") + '" /></div>' +
      "</form>",
      '<button class="btn" type="button" id="resCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="resForm">Save Result</button>'
    );
    document.getElementById("resCancelBtn").onclick = closeModal;
    document.getElementById("resForm").onsubmit = function (e) {
      e.preventDefault();
      var out = document.getElementById("resOutcome").value;
      var txt = document.getElementById("resText").value.trim();
      match.status = "completed";
      if (out === "tie") {
        match.winnerTeamId = null; match.resultType = "tie"; match.resultText = txt || "Match Tied";
      } else if (out === "nr") {
        match.winnerTeamId = null; match.resultType = "nr"; match.resultText = txt || "No Result";
      } else {
        var winT = E.getTeam(ui.state, out);
        match.winnerTeamId = out; match.resultType = "win"; match.resultText = txt || (winT.name + " won");
      }
      saveState("match", match.id);
      closeModal();
      showToast("Match result saved!");
      renderAll();
    };
  }

  /* ----- Playoffs Fixture Generator (Top 3 from each group) ----- */
  function openGeneratePlayoffsModal() {
    if (!requireAdmin()) return;
    var tables = E.computePointsTable(ui.state);
    var qual = tables.qualification || {};
    var gNames = E.getGroupNames(ui.state);
    var topA = qual.topA || [];
    var topB = qual.topB || [];
    var a1 = topA[0] ? topA[0].team : null;
    var a2 = topA[1] ? topA[1].team : null;
    var a3 = topA[2] ? topA[2].team : null;
    var b1 = topB[0] ? topB[0].team : null;
    var b2 = topB[1] ? topB[1].team : null;
    var b3 = topB[2] ? topB[2].team : null;

    function qualListHtml(list, prefix) {
      if (!list.length) return '<div style="font-size:12px;color:var(--text-muted);">No teams in this group.</div>';
      return list.map(function (r, idx) {
        return '<div class="playoff-qual-item">' +
          '<span class="playoff-seed">' + prefix + (idx + 1) + "</span>" +
          teamChip(r.team) +
          '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(r.team.name) + '</span>' +
          '<span class="q-badge" style="margin:0;">Q</span>' +
          "</div>";
      }).join("");
    }

    function buildBracketTemplates(formatKey) {
      if (formatKey === "top2_semi") {
        return [
          { stage: "Semi-Final 1", team1Id: a1 ? a1.id : "", team1Label: a1 ? a1.name : "A1", team2Id: b2 ? b2.id : "", team2Label: b2 ? b2.name : "B2", venue: "Ground 1", time: "Playoffs" },
          { stage: "Semi-Final 2", team1Id: b1 ? b1.id : "", team1Label: b1 ? b1.name : "B1", team2Id: a2 ? a2.id : "", team2Label: a2 ? a2.name : "A2", venue: "Ground 2", time: "Playoffs" },
          { stage: "Grand Final", team1Id: "", team1Label: "Winner SF1", team2Id: "", team2Label: "Winner SF2", venue: "Ground 1", time: "Final" }
        ];
      }
      if (formatKey === "eliminators_only") {
        return [
          { stage: "Eliminator 1", team1Id: a2 ? a2.id : "", team1Label: a2 ? a2.name : "A2", team2Id: b3 ? b3.id : "", team2Label: b3 ? b3.name : "B3", venue: "Ground 1", time: "Playoffs" },
          { stage: "Eliminator 2", team1Id: b2 ? b2.id : "", team1Label: b2 ? b2.name : "B2", team2Id: a3 ? a3.id : "", team2Label: a3 ? a3.name : "A3", venue: "Ground 2", time: "Playoffs" }
        ];
      }
      // Default: Full 6-Team Cross-Group Bracket (Top 3 from Group A & Group B)
      return [
        { stage: "Eliminator 1", team1Id: a2 ? a2.id : "", team1Label: a2 ? a2.name : "A2", team2Id: b3 ? b3.id : "", team2Label: b3 ? b3.name : "B3", venue: "Ground 1", time: "Playoffs" },
        { stage: "Eliminator 2", team1Id: b2 ? b2.id : "", team1Label: b2 ? b2.name : "B2", team2Id: a3 ? a3.id : "", team2Label: a3 ? a3.name : "A3", venue: "Ground 2", time: "Playoffs" },
        { stage: "Semi-Final 1", team1Id: a1 ? a1.id : "", team1Label: a1 ? a1.name : "A1", team2Id: "", team2Label: "Winner Eliminator 2", venue: "Ground 1", time: "Semi-Final" },
        { stage: "Semi-Final 2", team1Id: b1 ? b1.id : "", team1Label: b1 ? b1.name : "B1", team2Id: "", team2Label: "Winner Eliminator 1", venue: "Ground 2", time: "Semi-Final" },
        { stage: "Grand Final", team1Id: "", team1Label: "Winner SF1", team2Id: "", team2Label: "Winner SF2", venue: "Ground 1", time: "Final" }
      ];
    }

    var warnHtml = !qual.allLeagueDone
      ? '<div class="alert-banner alert-warn" style="margin-bottom:10px;"><span>League stage is <strong>' + (qual.leagueCompleted || 0) + "/" + (qual.leagueTotal || 0) + "</strong> completed. Current Top 3 teams are previewed below.</span></div>"
      : '<div class="alert-banner alert-info" style="margin-bottom:10px;"><span>🎉 All league matches are complete! Top 3 teams from each group are officially qualified (<strong>Q</strong>).</span></div>';

    openModal(
      "🏆 Generate Playoff Fixtures (Top 3 per Group)",
      warnHtml +
      '<div class="playoff-qual-grid">' +
      '<div class="playoff-qual-box"><h4>' + esc(gNames.A) + " · Top 3</h4>" + qualListHtml(topA, "A") + "</div>" +
      '<div class="playoff-qual-box"><h4>' + esc(gNames.B) + " · Top 3</h4>" + qualListHtml(topB, "B") + "</div>" +
      "</div>" +
      '<form id="playoffGenForm" class="form-grid">' +
      '<div class="form-field full"><label>Playoff Format</label>' +
      '<select class="form-control" id="pgFormat">' +
      '<option value="six_team">6-Team Playoffs (E1: A2vB3, E2: B2vA3, SF1: A1vWE2, SF2: B1vWE1, Final)</option>' +
      '<option value="eliminators_only">Eliminators Only (E1: A2vB3, E2: B2vA3)</option>' +
      '<option value="top2_semi">Top 2 Cross Semi-Finals + Final (A1vB2, B1vA2, Final)</option>' +
      "</select></div>" +
      '<div class="form-field"><label>Overs Per Playoff Match</label><input class="form-control" id="pgOvers" type="number" min="1" max="50" value="' + esc(ui.state.tournament.defaultOvers || 6) + '" /></div>' +
      '<div class="form-field"><label>Venue (optional)</label><input class="form-control" id="pgVenue" placeholder="Ground 1 · Main Oval" /></div>' +
      "</form>" +
      '<div class="pad-group-label" style="margin-top:10px;">Fixtures Preview (Excluded from League Points/NRR)</div>' +
      '<div class="playoff-preview-list" id="pgPreviewList"></div>',
      '<button class="btn" type="button" id="pgCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="playoffGenForm">Create Playoff Fixtures</button>'
    );

    var fmtSel = document.getElementById("pgFormat");
    var previewEl = document.getElementById("pgPreviewList");

    function renderPreview() {
      var list = buildBracketTemplates(fmtSel.value);
      previewEl.innerHTML = list.map(function (fx) {
        return '<div class="playoff-preview-row">' +
          '<span class="badge badge-playoff">' + esc(fx.stage) + "</span>" +
          '<span style="font-weight:700;">' + esc(fx.team1Label) + ' <span style="color:var(--text-muted);font-weight:500;">vs</span> ' + esc(fx.team2Label) + "</span>" +
          "</div>";
      }).join("");
    }
    fmtSel.onchange = renderPreview;
    renderPreview();

    document.getElementById("pgCancelBtn").onclick = closeModal;
    document.getElementById("playoffGenForm").onsubmit = function (e) {
      e.preventDefault();
      var overs = Math.max(1, Number(document.getElementById("pgOvers").value) || ui.state.tournament.defaultOvers || 6);
      var customVenue = document.getElementById("pgVenue").value.trim();
      var list = buildBracketTemplates(fmtSel.value);
      var nextNo = (ui.state.matches || []).reduce(function (mx, m) { return Math.max(mx, Number(m.matchNo) || 0); }, 0) + 1;

      list.forEach(function (fx) {
        ui.state.matches.push({
          id: E.uid("m"),
          matchNo: nextNo++,
          stage: fx.stage,
          isPlayoff: true,
          countsForTable: false,
          venue: customVenue || fx.venue,
          scheduledTime: fx.time,
          overs: overs,
          team1Id: fx.team1Id,
          team1Label: fx.team1Label,
          team2Id: fx.team2Id,
          team2Label: fx.team2Label,
          status: "upcoming",
          tossWinnerId: null, tossDecision: "bat", currentInningsIndex: 0, innings: [],
          winnerTeamId: null, resultType: null, resultText: ""
        });
      });

      saveState("tournament");
      closeModal();
      ui.matchFilter = "playoffs";
      switchTab("matches");
      showToast("Created " + list.length + " Playoff fixture" + (list.length > 1 ? "s" : "") + "! Slot winners via Edit Fixture.");
      renderAll();
    };
  }

  /* ----- Admin Sub-tab 2: Fixtures & Overs ----- */
  function renderAdminFixtures() {
    var teams = ui.state.teams || [];
    var matches = ui.state.matches || [];
    var tables = E.computePointsTable(ui.state);
    var qual = tables.qualification || {};
    var teamOpts = teams.map(function (t) {
      return '<option value="' + esc(t.id) + '">' + esc(t.name) + " (Group " + esc(t.group) + ")</option>";
    }).join("");

    var formHtml =
      '<div class="card"><div class="card-header"><h3 class="card-header-title">Create New Fixture</h3>' +
      '<button class="btn btn-primary btn-xs" type="button" data-action="generate-playoffs">🏆 Generate Playoffs (Top 3)</button></div>' +
      '<div style="padding:14px;">' +
      (teams.length < 2
        ? '<p style="color:var(--live-red);margin:0;">Please create at least 2 teams under <strong>Teams &amp; Players</strong> first.</p>'
        : '<form id="newFixtureForm" class="form-grid">' +
          '<div class="form-field"><label>Team 1</label><select class="form-control" id="fxTeam1">' + teamOpts + "</select></div>" +
          '<div class="form-field"><label>Team 2</label><select class="form-control" id="fxTeam2">' + teamOpts + "</select></div>" +
          '<div class="form-field"><label>Overs Per Match</label><input class="form-control" id="fxOvers" type="number" min="1" max="50" value="' + esc(ui.state.tournament.defaultOvers || 6) + '" /></div>' +
          '<div class="form-field"><label>Match Type</label><select class="form-control" id="fxType"><option value="league">League Match</option><option value="playoff">Playoff / Knockout</option></select></div>' +
          '<div class="form-field"><label>Stage / Group</label><input class="form-control" id="fxStage" value="Group A" placeholder="Group A / Eliminator 1 / Semi-Final / Final" /></div>' +
          '<div class="form-field"><label>Venue / Ground</label><input class="form-control" id="fxVenue" placeholder="Ground 1 · Main Oval" /></div>' +
          '<div class="form-field full"><label>Scheduled Time</label><input class="form-control" id="fxTime" placeholder="Today, 06:00 PM" /></div>' +
          '<div class="form-field full" style="flex-direction:row;align-items:center;gap:8px;">' +
          '<input id="fxCounts" type="checkbox" checked /> <label for="fxCounts" style="margin:0;">Count toward Points Table &amp; NRR</label>' +
          '<button class="btn btn-primary" style="margin-left:auto;" type="submit">+ Add Fixture</button></div>' +
          "</form>") +
      "</div></div>";

    var qualNote = qual.allLeagueDone
      ? '<div class="qual-status-banner is-done"><span>🎉 <strong>All league matches finished!</strong> Top 3 teams from each group qualified (<span class="q-badge" style="margin:0 2px;">Q</span>). Create Playoff fixtures now!</span><button class="btn btn-primary btn-sm" type="button" data-action="generate-playoffs">🏆 Generate Playoffs</button></div>'
      : "";

    var listHtml = qualNote + '<div class="card"><div class="card-header"><h3 class="card-header-title">All Match Fixtures (' + matches.length + ")</h3></div>" +
      '<div class="table-scroll"><table class="sc-table"><thead><tr><th style="text-align:left">Match</th><th style="text-align:left">Fixture</th><th>Overs</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
      (matches.length ? matches.map(function (m) {
        var ta = E.getTeam(ui.state, m.team1Id);
        var tb = E.getTeam(ui.state, m.team2Id);
        var isPo = E.isPlayoffMatch(m);
        var l1 = ta ? ta.name : (m.team1Label || "TBD");
        var l2 = tb ? tb.name : (m.team2Label || "TBD");
        var badge = m.status === "live" ? '<span class="badge badge-live">Live</span>'
          : m.status === "completed" ? '<span class="badge badge-completed">Done</span>' : '<span class="badge badge-upcoming">Soon</span>';
        return "<tr>" +
          '<td style="text-align:left"><strong>M' + esc(m.matchNo) + '</strong><div class="batter-dismissal">' + (isPo ? '<span class="badge badge-playoff" style="font-size:9.5px;">' + esc(m.stage || "Playoff") + "</span>" : esc(m.stage)) + "</div></td>" +
          '<td style="text-align:left"><strong>' + esc(l1) + " vs " + esc(l2) + '</strong><div class="batter-dismissal">' + esc(m.venue || "") + (m.scheduledTime ? " · " + esc(m.scheduledTime) : "") + "</div></td>" +
          "<td>" + esc(m.overs) + "</td>" +
          "<td>" + badge + "</td>" +
          '<td style="white-space:nowrap;">' +
          (m.status === "upcoming" ? '<button class="btn btn-primary btn-xs" type="button" data-action="start-match" data-id="' + esc(m.id) + '">Start</button> ' : "") +
          (m.status === "live" ? '<button class="btn btn-primary btn-xs" type="button" data-action="go-scorer" data-id="' + esc(m.id) + '">Score</button> ' : "") +
          '<button class="btn btn-xs" type="button" data-action="edit-fixture" data-id="' + esc(m.id) + '">Edit</button> ' +
          (m.status !== "upcoming" ? '<button class="btn btn-xs" type="button" data-action="manual-result" data-id="' + esc(m.id) + '">Result</button> ' : "") +
          (m.status !== "upcoming" ? '<button class="btn btn-xs btn-warning" type="button" data-action="restart-match" data-id="' + esc(m.id) + '">↻ Restart</button> ' : "") +
          '<button class="btn btn-xs btn-danger" type="button" data-action="delete-fixture" data-id="' + esc(m.id) + '">✕</button>' +
          "</td></tr>";
      }).join("") : '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text-muted);">No fixtures added yet.</td></tr>') +
      "</tbody></table></div></div>";

    return formHtml + listHtml;
  }

  function openEditFixtureModal(matchId) {
    var m = ui.state.matches.find(function (x) { return x.id === matchId; });
    if (!m) return;
    var teams = ui.state.teams || [];
    function buildTeamSelect(selId) {
      return '<option value="">-- TBD / Select Team --</option>' +
        teams.map(function (t) {
          return '<option value="' + esc(t.id) + '"' + (t.id === selId ? " selected" : "") + ">" + esc(t.name) + " (Grp " + esc(t.group) + ")</option>";
        }).join("");
    }
    var isStarted = m.status !== "upcoming";

    openModal(
      "Edit Match " + m.matchNo,
      '<form id="editFxForm" class="form-grid">' +
      '<div class="form-field"><label>Team 1' + (isStarted ? " (locked)" : "") + '</label><select class="form-control" id="efxTeam1"' + (isStarted ? " disabled" : "") + '>' + buildTeamSelect(m.team1Id) + "</select></div>" +
      '<div class="form-field"><label>Team 2' + (isStarted ? " (locked)" : "") + '</label><select class="form-control" id="efxTeam2"' + (isStarted ? " disabled" : "") + '>' + buildTeamSelect(m.team2Id) + "</select></div>" +
      '<div class="form-field"><label>Overs Per Match</label><input class="form-control" id="efxOvers" type="number" min="1" max="50" value="' + esc(m.overs) + '" /></div>' +
      '<div class="form-field"><label>Stage / Group</label><input class="form-control" id="efxStage" value="' + esc(m.stage || "") + '" /></div>' +
      '<div class="form-field"><label>Venue / Ground</label><input class="form-control" id="efxVenue" value="' + esc(m.venue || "") + '" /></div>' +
      '<div class="form-field"><label>Scheduled Time</label><input class="form-control" id="efxTime" value="' + esc(m.scheduledTime || "") + '" /></div>' +
      '<div class="form-field full" style="flex-direction:row;align-items:center;gap:14px;flex-wrap:wrap;">' +
      '<label style="display:flex;align-items:center;gap:6px;margin:0;"><input id="efxPlayoff" type="checkbox"' + (E.isPlayoffMatch(m) ? " checked" : "") + ' /> Playoff / Knockout match</label>' +
      '<label style="display:flex;align-items:center;gap:6px;margin:0;"><input id="efxCounts" type="checkbox"' + (m.countsForTable !== false ? " checked" : "") + ' /> Counts toward Points Table &amp; NRR</label>' +
      "</div>" +
      "</form>",
      '<button class="btn" type="button" id="efxCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="editFxForm">Save Changes</button>'
    );
    document.getElementById("efxPlayoff").onchange = function () {
      if (this.checked) document.getElementById("efxCounts").checked = false;
    };
    document.getElementById("efxCancelBtn").onclick = closeModal;
    document.getElementById("editFxForm").onsubmit = function (e) {
      e.preventDefault();
      if (!isStarted) {
        var t1v = document.getElementById("efxTeam1").value;
        var t2v = document.getElementById("efxTeam2").value;
        if (t1v && t2v && t1v === t2v) {
          showToast("Team 1 and Team 2 must be different", "warn");
          return;
        }
        m.team1Id = t1v;
        m.team2Id = t2v;
      }
      m.overs = Math.max(1, Number(document.getElementById("efxOvers").value) || m.overs);
      m.stage = document.getElementById("efxStage").value.trim() || "League";
      m.venue = document.getElementById("efxVenue").value.trim();
      m.scheduledTime = document.getElementById("efxTime").value.trim();
      m.isPlayoff = document.getElementById("efxPlayoff").checked;
      m.countsForTable = document.getElementById("efxCounts").checked;
      saveState("tournament");
      closeModal();
      showToast("Fixture updated!");
      renderAll();
    };
  }

  /* ----- Admin Sub-tab 3: Teams & Players ----- */
  function openManageGroupsModal() {
    var teams = ui.state.teams || [];
    var gNames = E.getGroupNames(ui.state);
    var countA = teams.filter(function (t) { return t.group !== "B"; }).length;
    var countB = teams.filter(function (t) { return t.group === "B"; }).length;

    var rowsHtml = teams.length
      ? teams.map(function (t) {
          var isB = t.group === "B";
          return (
            '<div class="group-alloc-row" data-team-alloc="' + esc(t.id) + '">' +
            '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
            teamChip(t) +
            '<span style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(t.name) + "</span>" +
            "</div>" +
            '<div class="grp-seg">' +
            '<button type="button" class="' + (!isB ? "active" : "") + '" data-pick-grp="A" data-tid="' + esc(t.id) + '">Grp A</button>' +
            '<button type="button" class="' + (isB ? "active" : "") + '" data-pick-grp="B" data-tid="' + esc(t.id) + '">Grp B</button>' +
            "</div></div>"
          );
        }).join("")
      : '<div style="padding:14px;text-align:center;color:var(--text-muted);">No teams created yet.</div>';

    openModal(
      "Manage 2 Groups & Assign Teams",
      '<div class="groups-editor-grid">' +
      '<div class="form-field"><label>Group 1 Name (<span id="mgCountA">' + countA + '</span> teams)</label>' +
      '<input class="form-control" id="mgNameA" value="' + esc(gNames.A) + '" placeholder="GROUP A" /></div>' +
      '<div class="form-field"><label>Group 2 Name (<span id="mgCountB">' + countB + '</span> teams)</label>' +
      '<input class="form-control" id="mgNameB" value="' + esc(gNames.B) + '" placeholder="GROUP B" /></div>' +
      "</div>" +
      '<div class="pad-group-label" style="margin-bottom:6px;">Select which group each team belongs to:</div>' +
      '<div style="border:1px solid var(--border);border-radius:7px;max-height:330px;overflow-y:auto;">' + rowsHtml + "</div>",
      '<button class="btn" type="button" id="mgCancelBtn">Close</button>' +
      '<button class="btn btn-primary" type="button" id="mgSaveBtn">Save Group Names</button>'
    );

    function refreshGroupButtons() {
      var aLabel = (document.getElementById("mgNameA").value || "Grp A").trim();
      var bLabel = (document.getElementById("mgNameB").value || "Grp B").trim();
      document.querySelectorAll("[data-pick-grp='A']").forEach(function (btn) { btn.textContent = aLabel.length > 10 ? "A" : aLabel; });
      document.querySelectorAll("[data-pick-grp='B']").forEach(function (btn) { btn.textContent = bLabel.length > 10 ? "B" : bLabel; });
    }
    refreshGroupButtons();
    document.getElementById("mgNameA").oninput = refreshGroupButtons;
    document.getElementById("mgNameB").oninput = refreshGroupButtons;

    document.querySelectorAll("[data-pick-grp]").forEach(function (btn) {
      btn.onclick = function () {
        var tid = btn.getAttribute("data-tid");
        var grp = btn.getAttribute("data-pick-grp");
        var team = E.getTeam(ui.state, tid);
        if (!team) return;
        team.group = grp;
        var row = btn.closest(".group-alloc-row");
        if (row) {
          row.querySelectorAll("button").forEach(function (b) { b.classList.remove("active"); });
          btn.classList.add("active");
        }
        var cA = ui.state.teams.filter(function (t) { return t.group !== "B"; }).length;
        var cB = ui.state.teams.filter(function (t) { return t.group === "B"; }).length;
        document.getElementById("mgCountA").textContent = cA;
        document.getElementById("mgCountB").textContent = cB;
        saveState();
        renderAll();
      };
    });

    document.getElementById("mgCancelBtn").onclick = closeModal;
    document.getElementById("mgSaveBtn").onclick = function () {
      ui.state.tournament.groupAName = (document.getElementById("mgNameA").value || "").trim() || "GROUP A";
      ui.state.tournament.groupBName = (document.getElementById("mgNameB").value || "").trim() || "GROUP B";
      saveState();
      closeModal();
      showToast("Groups updated!");
      renderAll();
    };
  }

  function renderAdminTeams() {
    var teams = ui.state.teams || [];
    var gNames = E.getGroupNames(ui.state);
    var countA = teams.filter(function (t) { return t.group !== "B"; }).length;
    var countB = teams.filter(function (t) { return t.group === "B"; }).length;
    var groupBar =
      '<div class="card"><div class="card-header">' +
      '<div><h3 class="card-header-title">Points Table Groups</h3>' +
      '<div style="font-size:12px;color:var(--text-secondary);margin-top:2px;"><strong>' + esc(gNames.A) + "</strong>: " + countA + " teams &nbsp;·&nbsp; <strong>" + esc(gNames.B) + "</strong>: " + countB + " teams</div></div>" +
      '<button class="btn btn-primary btn-sm" type="button" data-action="manage-groups">✎ Edit 2 Groups &amp; Pick Teams</button>' +
      "</div></div>";
    var createCard =
      '<div class="card"><div class="card-header"><h3 class="card-header-title">Add New Team</h3></div>' +
      '<div style="padding:14px;"><form id="newTeamForm" class="form-grid">' +
      '<div class="form-field"><label>Team Name</label><input class="form-control" id="ntName" placeholder="e.g. Royal Challengers" required /></div>' +
      '<div class="form-field"><label>Short Code (3-4 chars)</label><input class="form-control" id="ntCode" maxlength="5" placeholder="e.g. RCB" required /></div>' +
      '<div class="form-field"><label>Group (Points Table)</label><select class="form-control" id="ntGroup"><option value="A">' + esc(gNames.A) + '</option><option value="B">' + esc(gNames.B) + '</option></select></div>' +
      '<div class="form-field"><label>Team Color</label><input class="form-control" id="ntColor" type="color" value="#009270" style="height:36px;padding:3px;" /></div>' +
      '<div class="form-field full"><button class="btn btn-primary" type="submit" style="align-self:flex-start;">+ Create Team</button></div>' +
      "</form></div></div>";

    var grid = '<div class="teams-admin-grid">' + teams.map(function (t) {
      return (
        '<div class="team-admin-card">' +
        '<div class="team-admin-head">' +
        '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
        teamChip(t, "lg") +
        '<div style="min-width:0;"><strong style="font-size:14px;">' + esc(t.name) + '</strong> <span class="badge badge-group">Grp ' + esc(t.group) + "</span>" +
        '<div style="font-size:11px;color:var(--text-muted);">' + t.players.length + " players</div></div></div>" +
        '<div style="display:flex;gap:5px;">' +
        '<button class="btn btn-xs" type="button" data-action="edit-team" data-id="' + esc(t.id) + '">Edit</button>' +
        '<button class="btn btn-xs" type="button" data-action="bulk-players" data-id="' + esc(t.id) + '">+ Bulk</button>' +
        '<button class="btn btn-xs btn-danger" type="button" data-action="delete-team" data-id="' + esc(t.id) + '">✕</button>' +
        "</div></div>" +
        '<div style="padding:8px 12px;border-bottom:1px solid var(--border-light);display:flex;gap:6px;">' +
        '<input class="form-control" style="flex:1;padding:5px 8px;" data-add-player-input="' + esc(t.id) + '" placeholder="Add player name..." />' +
        '<button class="btn btn-primary btn-xs" type="button" data-action="add-player" data-id="' + esc(t.id) + '">Add</button>' +
        "</div>" +
        (t.players.length
          ? t.players.map(function (p, idx) {
              return (
                '<div class="player-row-admin">' +
                '<span class="player-sr">' + (idx + 1) + "</span>" +
                renderPlayerPhotoImg(p, "player-mini-avatar") +
                '<span class="player-clickable" data-action="view-player" data-team="' + esc(t.id) + '" data-player="' + esc(p.id) + '" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--player-link);font-weight:600;">' + esc(p.name) + "</span>" +
                '<div style="display:flex;gap:4px;">' +
                '<button class="role-toggle' + (p.isCaptain ? " active-c" : "") + '" title="Set Captain" type="button" data-action="toggle-cap" data-team="' + esc(t.id) + '" data-player="' + esc(p.id) + '">C</button>' +
                '<button class="role-toggle' + (p.isWK ? " active-wk" : "") + '" title="Set Wicketkeeper" type="button" data-action="toggle-wk" data-team="' + esc(t.id) + '" data-player="' + esc(p.id) + '">WK</button>' +
                '<button class="btn btn-xs" style="padding:2px 6px;color:var(--live-red);" title="Remove" type="button" data-action="delete-player" data-team="' + esc(t.id) + '" data-player="' + esc(p.id) + '">✕</button>' +
                "</div></div>"
              );
            }).join("")
          : '<div style="padding:14px;text-align:center;color:var(--text-muted);font-size:12.5px;">No players yet. Add above or use + Bulk.</div>') +
        "</div>"
      );
    }).join("") + "</div>";

    return groupBar + createCard + (teams.length ? grid : '<div class="empty-state"><h3>No teams yet</h3><p>Create your first team above and assign it to a group.</p></div>');
  }

  function openEditTeamModal(teamId) {
    var t = E.getTeam(ui.state, teamId);
    if (!t) return;
    var pendingLogo = t.logo || "";
    openModal(
      "Edit Team",
      '<form id="editTeamForm" class="form-grid">' +
      '<div class="form-field full" style="flex-direction:row;align-items:center;gap:12px;">' +
      '<div id="etLogoPreview">' + teamChip(t, "lg") + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:5px;">' +
      '<label style="margin:0;">Team Logo</label>' +
      '<label class="btn btn-xs" style="cursor:pointer;align-self:flex-start;">Upload / Change Logo<input type="file" id="etLogoInput" accept="image/*" class="hidden" /></label>' +
      "</div></div>" +
      '<div class="form-field"><label>Team Name</label><input class="form-control" id="etName" value="' + esc(t.name) + '" required /></div>' +
      '<div class="form-field"><label>Short Code</label><input class="form-control" id="etCode" maxlength="5" value="' + esc(t.code) + '" required /></div>' +
      '<div class="form-field"><label>Group</label><select class="form-control" id="etGroup">' +
      '<option value="A"' + (t.group === "A" ? " selected" : "") + '>Group A</option>' +
      '<option value="B"' + (t.group === "B" ? " selected" : "") + '>Group B</option></select></div>' +
      '<div class="form-field"><label>Team Color</label><input class="form-control" id="etColor" type="color" value="' + esc(t.color || "#009270") + '" style="height:36px;padding:3px;" /></div>' +
      "</form>",
      '<button class="btn" type="button" id="etCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="editTeamForm">Save Team</button>'
    );
    var logoInp = document.getElementById("etLogoInput");
    if (logoInp) {
      logoInp.onchange = function () {
        var file = logoInp.files && logoInp.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          pendingLogo = reader.result;
          document.getElementById("etLogoPreview").innerHTML = '<img class="team-logo-img team-logo-lg" src="' + esc(pendingLogo) + '" alt="logo" />';
        };
        reader.readAsDataURL(file);
      };
    }
    document.getElementById("etCancelBtn").onclick = closeModal;
    document.getElementById("editTeamForm").onsubmit = function (e) {
      e.preventDefault();
      t.name = document.getElementById("etName").value.trim() || t.name;
      t.code = (document.getElementById("etCode").value.trim() || t.code).toUpperCase();
      t.group = document.getElementById("etGroup").value;
      t.color = document.getElementById("etColor").value;
      t.logo = pendingLogo;
      saveState();
      closeModal();
      showToast("Team updated!");
      renderAll();
    };
  }

  function openBulkPlayersModal(teamId) {
    var t = E.getTeam(ui.state, teamId);
    if (!t) return;
    openModal(
      "Bulk Add Players · " + t.name,
      '<p style="margin-top:0;font-size:13px;color:var(--text-secondary);">Paste one player name per line:</p>' +
      '<textarea class="form-control" id="bulkNames" rows="8" style="width:100%;" placeholder="Player 1&#10;Player 2&#10;Player 3"></textarea>',
      '<button class="btn" type="button" id="bkCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="button" id="bkSaveBtn">Add Players</button>'
    );
    document.getElementById("bkCancelBtn").onclick = closeModal;
    document.getElementById("bkSaveBtn").onclick = function () {
      var lines = (document.getElementById("bulkNames").value || "").split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (!lines.length) { showToast("Enter at least one player name", "warn"); return; }
      lines.forEach(function (name) {
        t.players.push({ id: E.uid("p"), name: name, isCaptain: false, isWK: false });
      });
      saveState();
      closeModal();
      showToast("Added " + lines.length + " players to " + t.code);
      renderAll();
    };
  }

  /* ----- Admin Sub-tab 4: Tournaments & Series Manager ----- */
  function copySeriesShareLink(tid) {
    var url = location.href.split("?")[0].split("#")[0] + "?t=" + encodeURIComponent(tid || ui.activeTournamentId);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        showToast("Tournament link copied!");
      }).catch(function () {
        prompt("Copy this tournament link:", url);
      });
    } else {
      prompt("Copy this tournament link:", url);
    }
  }

  function openNewTournamentModal() {
    openModal(
      "Create New Tournament / Series",
      '<form id="newTourneyForm" class="form-grid">' +
      '<div class="form-field full"><label>Tournament / Series Name</label><input class="form-control" id="ntrName" placeholder="e.g. MDL Season 5 / Night Cup 2026" required /></div>' +
      '<div class="form-field full"><label>Subtitle / Venue / Dates</label><input class="form-control" id="ntrSub" placeholder="e.g. 10 Teams · Group A & Group B" /></div>' +
      '<div class="form-field"><label>Default Overs Per Match</label><input class="form-control" id="ntrOvers" type="number" min="1" max="50" value="6" /></div>' +
      '<div class="form-field"><label>Points Per Win</label><input class="form-control" id="ntrPts" type="number" min="1" max="10" value="2" /></div>' +
      '<div class="form-field full" style="flex-direction:row;align-items:center;gap:8px;">' +
      '<input id="ntrCopyTeams" type="checkbox" checked />' +
      '<label for="ntrCopyTeams" style="margin:0;">Copy the 10 Malad Diamond League teams &amp; player photos into this tournament</label></div>' +
      "</form>",
      '<button class="btn" type="button" id="ntrCancelBtn">Cancel</button>' +
      '<button class="btn btn-primary" type="submit" form="newTourneyForm">Create Tournament</button>'
    );
    document.getElementById("ntrCancelBtn").onclick = closeModal;
    document.getElementById("newTourneyForm").onsubmit = function (e) {
      e.preventDefault();
      var name = document.getElementById("ntrName").value.trim();
      if (!name) return;
      var copyTeams = document.getElementById("ntrCopyTeams").checked;
      var baseTeams = [];
      if (copyTeams) {
        var mdl = (ui.store.tournaments || []).find(function (x) { return x.id === "tr_mdl"; }) || E.createSeedState();
        baseTeams = E.cloneTeamsForTournament(mdl.teams);
      }
      var newTr = E.createEmptyState(name, {
        subtitle: document.getElementById("ntrSub").value.trim() || (copyTeams ? "10 Teams · Group A & Group B" : "Group A & Group B"),
        defaultOvers: Number(document.getElementById("ntrOvers").value) || 6,
        pointsPerWin: Number(document.getElementById("ntrPts").value) || 2,
        teams: baseTeams,
        matches: []
      });
      ui.store.tournaments.push(newTr);
      ui.activeTournamentId = newTr.id;
      try { localStorage.setItem(ACTIVE_TID_KEY, newTr.id); } catch (err) {}
      ui.selectedScorecardMatchId = null;
      ui.activeScorerMatchId = null;
      saveState("store");
      closeModal();
      showToast("Created tournament: " + name);
      renderAll();
    };
  }

  function renderAdminSettings() {
    var tr = ui.state.tournament || {};
    var allTr = (ui.store && ui.store.tournaments) || [];
    var seriesRows = allTr.map(function (item) {
      var info = item.tournament || {};
      var isAct = item.id === ui.activeTournamentId;
      var liveN = (item.matches || []).filter(function (m) { return m.status === "live"; }).length;
      return (
        '<div class="series-card-row' + (isAct ? " is-active" : "") + '">' +
        '<div style="min-width:0;flex:1;">' +
        '<strong>' + esc(info.name || "Tournament") + "</strong> " +
        (isAct ? '<span class="badge badge-completed">Active</span> ' : "") +
        (liveN ? '<span class="badge badge-live">' + liveN + " Live</span>" : "") +
        '<div style="font-size:11.5px;color:var(--text-muted);">' + (item.teams || []).length + " teams · " + (item.matches || []).length + " matches · " + esc(info.defaultOvers || 6) + " ov</div>" +
        "</div>" +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        (!isAct ? '<button class="btn btn-primary btn-xs" type="button" data-action="switch-tournament" data-id="' + esc(item.id) + '">Open &amp; Score</button>' : "") +
        '<button class="btn btn-xs" type="button" data-action="share-tournament" data-id="' + esc(item.id) + '">🔗 Link</button>' +
        (allTr.length > 1 ? '<button class="btn btn-xs btn-danger" type="button" data-action="delete-tournament" data-id="' + esc(item.id) + '">✕</button>' : "") +
        "</div></div>"
      );
    }).join("");

    return (
      '<div class="card"><div class="card-header"><h3 class="card-header-title">All Tournaments &amp; Series (' + allTr.length + ')</h3>' +
      '<button class="btn btn-primary btn-sm" type="button" data-action="new-tournament">+ New Tournament</button></div>' +
      seriesRows +
      "</div>" +
      '<div class="card"><div class="card-header"><h3 class="card-header-title">Active Tournament Settings — ' + esc(tr.name || "") + '</h3></div>' +
      '<div style="padding:14px;"><form id="tourneyForm" class="form-grid">' +
      '<div class="form-field"><label>Tournament Name</label><input class="form-control" id="trName" value="' + esc(tr.name || "") + '" required /></div>' +
      '<div class="form-field"><label>Subtitle / Dates</label><input class="form-control" id="trSub" value="' + esc(tr.subtitle || "") + '" /></div>' +
      '<div class="form-field"><label>Default Overs Per Match</label><input class="form-control" id="trOvers" type="number" min="1" max="50" value="' + esc(tr.defaultOvers || 6) + '" /></div>' +
      '<div class="form-field"><label>Points Per Win</label><input class="form-control" id="trPts" type="number" min="1" max="10" value="' + esc(tr.pointsPerWin || 2) + '" /></div>' +
      '<div class="form-field full"><button class="btn btn-primary" style="align-self:flex-start;" type="submit">Save Tournament Settings</button></div>' +
      "</form></div></div>" +
      '<div class="card"><div class="card-header"><h3 class="card-header-title">Data Backup &amp; Reset</h3></div>' +
      '<div style="padding:14px;display:flex;gap:9px;flex-wrap:wrap;align-items:center;">' +
      '<button class="btn" type="button" id="exportJsonBtn">⬇ Export All Tournaments JSON</button>' +
      '<label class="btn" style="cursor:pointer;">⬆ Import JSON<input type="file" id="importJsonInput" accept=".json" class="hidden" /></label>' +
      '<button class="btn btn-warning" type="button" id="loadDemoBtn">Reload MDL Teams &amp; Squads</button>' +
      '<button class="btn btn-danger" type="button" id="clearAllBtn">Clear Active Tournament</button>' +
      "</div>" +
      '<div style="padding:0 14px 14px;font-size:12px;color:var(--text-muted);">Authorisation password: <strong>2590</strong>. Different devices can score different matches &amp; tournaments simultaneously and sync live!</div></div>'
    );
  }

  function bindAdminEvents() {
    // Scorer dropdowns
    var sSel = document.getElementById("strikerSelect");
    var nsSel = document.getElementById("nonStrikerSelect");
    var bwSel = document.getElementById("bowlerSelect");
    var swapBtn = document.getElementById("swapStrikeBtn");
    var activeMatch = (ui.state.matches || []).find(function (m) { return m.id === ui.activeScorerMatchId; });
    var activeInn = activeMatch && activeMatch.innings && activeMatch.innings[activeMatch.currentInningsIndex];

    if (sSel && activeInn) {
      sSel.onchange = function () { activeInn.strikerId = sSel.value || null; ui.needsNextBatterForMatch = null; saveState("match", activeMatch.id); renderAll(); };
    }
    if (nsSel && activeInn) {
      nsSel.onchange = function () { activeInn.nonStrikerId = nsSel.value || null; ui.needsNextBatterForMatch = null; saveState("match", activeMatch.id); renderAll(); };
    }
    if (bwSel && activeInn) {
      bwSel.onchange = function () {
        if (activeInn.lastBowlerId && activeInn.lastBowlerId === bwSel.value && !activeInn.currentBowlerId) {
          showToast("Note: Same bowler bowling consecutive overs", "warn");
        }
        activeInn.currentBowlerId = bwSel.value || null;
        ui.needsNextBowlerForMatch = null;
        saveState("match", activeMatch.id);
        renderAll();
      };
    }
    if (swapBtn && activeInn) {
      swapBtn.onclick = function () {
        var tmp = activeInn.strikerId;
        activeInn.strikerId = activeInn.nonStrikerId;
        activeInn.nonStrikerId = tmp;
        saveState("match", activeMatch.id);
        renderAll();
      };
    }

    // New Fixture Form
    var fxForm = document.getElementById("newFixtureForm");
    if (fxForm) {
      var t2Sel = document.getElementById("fxTeam2");
      if (t2Sel && t2Sel.options.length > 1) t2Sel.selectedIndex = 1;
      var fxTypeEl = document.getElementById("fxType");
      var fxStageEl = document.getElementById("fxStage");
      var fxCountsEl = document.getElementById("fxCounts");
      if (fxTypeEl) {
        fxTypeEl.onchange = function () {
          var isPo = fxTypeEl.value === "playoff";
          if (fxCountsEl) fxCountsEl.checked = !isPo;
          if (fxStageEl && isPo && /^group\s/i.test(fxStageEl.value)) fxStageEl.value = "Playoff";
          else if (fxStageEl && !isPo && fxStageEl.value === "Playoff") fxStageEl.value = "Group A";
        };
      }
      fxForm.onsubmit = function (e) {
        e.preventDefault();
        var t1Id = document.getElementById("fxTeam1").value;
        var t2Id = document.getElementById("fxTeam2").value;
        if (t1Id === t2Id) { showToast("Please pick two different teams", "warn"); return; }
        var isPo = fxTypeEl ? fxTypeEl.value === "playoff" : false;
        var nextNo = (ui.state.matches || []).reduce(function (mx, m) { return Math.max(mx, Number(m.matchNo) || 0); }, 0) + 1;
        ui.state.matches.push({
          id: E.uid("m"),
          matchNo: nextNo,
          stage: document.getElementById("fxStage").value.trim() || (isPo ? "Playoff" : "League"),
          isPlayoff: isPo,
          venue: document.getElementById("fxVenue").value.trim(),
          scheduledTime: document.getElementById("fxTime").value.trim() || "Upcoming",
          overs: Math.max(1, Number(document.getElementById("fxOvers").value) || ui.state.tournament.defaultOvers || 6),
          team1Id: t1Id,
          team2Id: t2Id,
          status: "upcoming",
          countsForTable: isPo ? false : document.getElementById("fxCounts").checked,
          tossWinnerId: null, tossDecision: "bat", currentInningsIndex: 0, innings: [],
          winnerTeamId: null, resultType: null, resultText: ""
        });
        saveState("tournament");
        showToast((isPo ? "Playoff" : "Fixture") + " Match " + nextNo + " added!");
        renderAll();
      };
    }

    // New Team Form
    var ntForm = document.getElementById("newTeamForm");
    if (ntForm) {
      ntForm.onsubmit = function (e) {
        e.preventDefault();
        var name = document.getElementById("ntName").value.trim();
        var code = document.getElementById("ntCode").value.trim().toUpperCase();
        if (!name || !code) return;
        ui.state.teams.push({
          id: E.uid("t"),
          name: name,
          code: code,
          group: document.getElementById("ntGroup").value,
          color: document.getElementById("ntColor").value,
          players: []
        });
        saveState();
        showToast("Team " + name + " created!");
        renderAll();
      };
    }

    // Enter key on add-player inputs
    document.querySelectorAll("[data-add-player-input]").forEach(function (inp) {
      inp.onkeydown = function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          var teamId = inp.getAttribute("data-add-player-input");
          addSinglePlayer(teamId, inp.value);
        }
      };
    });

    // Tournament Settings Form
    var trForm = document.getElementById("tourneyForm");
    if (trForm) {
      trForm.onsubmit = function (e) {
        e.preventDefault();
        ui.state.tournament.name = document.getElementById("trName").value.trim() || "Cricket Tournament";
        ui.state.tournament.subtitle = document.getElementById("trSub").value.trim();
        ui.state.tournament.defaultOvers = Math.max(1, Number(document.getElementById("trOvers").value) || 5);
        ui.state.tournament.pointsPerWin = Math.max(1, Number(document.getElementById("trPts").value) || 2);
        saveState();
        showToast("Tournament settings saved!");
        renderAll();
      };
    }

    var expBtn = document.getElementById("exportJsonBtn");
    if (expBtn) {
      expBtn.onclick = function () {
        var blob = new Blob([JSON.stringify(ui.store, null, 2)], { type: "application/json" });
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = "criclive-tournaments-" + new Date().toISOString().slice(0, 10) + ".json";
        a.click();
        URL.revokeObjectURL(url);
        showToast("All tournaments backup exported!");
      };
    }
    var impInp = document.getElementById("importJsonInput");
    if (impInp) {
      impInp.onchange = function () {
        var file = impInp.files && impInp.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var data = JSON.parse(reader.result);
            if (!data || (!Array.isArray(data.tournaments) && !data.tournament)) throw new Error("invalid");
            ui.store = E.normalizeStore(data);
            ui.activeTournamentId = ui.store.tournaments[0].id;
            saveState("store");
            ensureDefaultSelections();
            showToast("Tournaments imported successfully!");
            renderAll();
          } catch (err) {
            showToast("Invalid JSON backup file", "error");
          }
        };
        reader.readAsText(file);
      };
    }
    var demoBtn = document.getElementById("loadDemoBtn");
    if (demoBtn) {
      demoBtn.onclick = function () {
        if (!confirm("Reload all 10 Malad Diamond League teams, logos & 100 players into this tournament?")) return;
        var fresh = E.createSeedState();
        fresh.id = ui.state.id;
        ui.state = fresh;
        saveState("tournament");
        ensureDefaultSelections();
        showToast("Malad Diamond League squads loaded!");
        renderAll();
      };
    }
    var clearBtn = document.getElementById("clearAllBtn");
    if (clearBtn) {
      clearBtn.onclick = function () {
        if (!confirm("Clear ALL teams, players, and matches in this tournament?")) return;
        ui.state = E.createEmptyState(ui.state.tournament.name, { id: ui.state.id });
        saveState("tournament");
        ui.selectedScorecardMatchId = null;
        ui.activeScorerMatchId = null;
        showToast("Tournament cleared!");
        renderAll();
      };
    }
  }

  function addSinglePlayer(teamId, rawName) {
    var name = (rawName || "").trim();
    if (!name) return;
    var t = E.getTeam(ui.state, teamId);
    if (!t) return;
    t.players.push({ id: E.uid("p"), name: name, isCaptain: false, isWK: false });
    saveState();
    showToast("Added " + name + " to " + t.code);
    renderAll();
  }

  /* ---------- Global Delegated Event Handler ---------- */
  function onDocumentClick(e) {
    var el = e.target.closest("[data-action]");
    if (!el) return;
    var action = el.getAttribute("data-action");
    var id = el.getAttribute("data-id");

    switch (action) {
      case "filter-matches":
        ui.matchFilter = el.getAttribute("data-filter");
        renderMatchesView();
        break;
      case "open-scorecard":
        ui.selectedScorecardMatchId = id;
        var m = ui.state.matches.find(function (x) { return x.id === id; });
        ui.selectedInningsIdx = (m && m.currentInningsIndex) || 0;
        switchTab("scorecard");
        break;
      case "open-match-summary":
        openMatchSummaryModal(id);
        break;
      case "select-sc-match":
        ui.selectedScorecardMatchId = id;
        var sm = ui.state.matches.find(function (x) { return x.id === id; });
        ui.selectedInningsIdx = (sm && sm.currentInningsIndex) || 0;
        renderScorecardView();
        break;
      case "select-innings":
        ui.selectedInningsIdx = Number(el.getAttribute("data-idx")) || 0;
        renderScorecardView();
        break;
      case "leader-tab":
        ui.leaderTab = el.getAttribute("data-tab");
        renderLeaderboardView();
        break;
      case "toggle-pts-row":
        ui.expandedTeamIds[id] = !ui.expandedTeamIds[id];
        renderPointsView();
        break;
      case "manage-groups":
        openManageGroupsModal();
        break;
      case "generate-playoffs":
        openGeneratePlayoffsModal();
        break;
      case "view-playoffs":
        ui.matchFilter = "playoffs";
        switchTab("matches");
        break;
      case "view-player":
        openPlayerPhotoModal(el.getAttribute("data-team"), el.getAttribute("data-player"));
        break;
      case "new-tournament":
        openNewTournamentModal();
        break;
      case "switch-tournament":
        selectTournament(id);
        showToast("Switched tournament");
        break;
      case "share-tournament":
        copySeriesShareLink(id);
        break;
      case "delete-tournament":
        if (!requireAdmin()) break;
        if (ui.store.tournaments.length <= 1) {
          showToast("Keep at least 1 tournament", "warn");
          break;
        }
        if (confirm("Delete this entire tournament and all its matches?")) {
          ui.store.tournaments = ui.store.tournaments.filter(function (t) { return t.id !== id; });
          if (ui.activeTournamentId === id) {
            selectTournament(ui.store.tournaments[0].id, true);
          }
          saveState("store");
          showToast("Tournament deleted");
          renderAll();
        }
        break;
      case "admin-tab":
        ui.adminTab = el.getAttribute("data-tab");
        renderAdminView();
        break;
      case "go-fixtures":
        ui.adminTab = "fixtures";
        switchTab("admin");
        break;
      case "go-scorer":
        ui.activeScorerMatchId = id;
        ui.adminTab = "scorer";
        switchTab("admin");
        break;
      case "switch-scorer-match":
        ui.activeScorerMatchId = id;
        renderAdminView();
        break;
      case "score-run":
        recordDelivery(ui.activeScorerMatchId, { runsOffBat: Number(el.getAttribute("data-runs")) || 0 });
        break;
      case "score-extra":
        openExtraModal(el.getAttribute("data-extra"));
        break;
      case "open-wicket":
        openWicketModal();
        break;
      case "undo-ball":
        undoLastBall();
        break;
      case "start-match":
        openStartMatchModal(id);
        break;
      case "start-second-inn":
        openSecondInningsModal(id);
        break;
      case "start-super-over":
        openStartSuperOverModal(id, false);
        break;
      case "start-so-second-inn":
        openStartSuperOverModal(id, true);
        break;
      case "auto-complete-match":
        autoCompleteMatch(id);
        break;
      case "manual-result":
        openManualResultModal(id);
        break;
      case "edit-fixture":
        openEditFixtureModal(id);
        break;
      case "restart-match":
        if (!requireAdmin()) break;
        restartMatch(id);
        break;
      case "delete-fixture":
        if (!requireAdmin()) break;
        if (confirm("Delete this match fixture?")) {
          ui.state.matches = ui.state.matches.filter(function (x) { return x.id !== id; });
          saveState("tournament");
          ensureDefaultSelections();
          showToast("Fixture deleted");
          renderAll();
        }
        break;
      case "add-player": {
        var inp = document.querySelector('[data-add-player-input="' + id + '"]');
        if (inp) addSinglePlayer(id, inp.value);
        break;
      }
      case "edit-team":
        openEditTeamModal(id);
        break;
      case "bulk-players":
        openBulkPlayersModal(id);
        break;
      case "delete-team":
        if (!requireAdmin()) break;
        if (confirm("Delete this team and its players?")) {
          ui.state.teams = ui.state.teams.filter(function (t) { return t.id !== id; });
          saveState("tournament");
          showToast("Team deleted");
          renderAll();
        }
        break;
      case "toggle-cap": {
        var tc = E.getTeam(ui.state, el.getAttribute("data-team"));
        var pcId = el.getAttribute("data-player");
        if (tc) {
          tc.players.forEach(function (p) {
            if (p.id === pcId) p.isCaptain = !p.isCaptain;
            else p.isCaptain = false;
          });
          saveState();
          renderAll();
        }
        break;
      }
      case "toggle-wk": {
        var tw = E.getTeam(ui.state, el.getAttribute("data-team"));
        var pwId = el.getAttribute("data-player");
        if (tw) {
          tw.players.forEach(function (p) {
            if (p.id === pwId) p.isWK = !p.isWK;
            else p.isWK = false;
          });
          saveState();
          renderAll();
        }
        break;
      }
      case "delete-player": {
        if (!requireAdmin()) break;
        var td = E.getTeam(ui.state, el.getAttribute("data-team"));
        var pdId = el.getAttribute("data-player");
        if (td) {
          td.players = td.players.filter(function (p) { return p.id !== pdId; });
          saveState("tournament");
          renderAll();
        }
        break;
      }
    }
  }

  function renderAll() {
    renderHeader();
    if (ui.activeTab === "matches") renderMatchesView();
    else if (ui.activeTab === "scorecard") renderScorecardView();
    else if (ui.activeTab === "leaderboard") renderLeaderboardView();
    else if (ui.activeTab === "points") renderPointsView();
    else if (ui.activeTab === "series") renderSeriesView();
    else if (ui.activeTab === "admin") renderAdminView();
  }

  /* ---------- Bootstrap ---------- */
  document.addEventListener("DOMContentLoaded", function () {
    document.getElementById("brandHome").onclick = function () { switchTab("matches"); };
    var tSwitcher = document.getElementById("tournamentSwitcher");
    if (tSwitcher) {
      tSwitcher.onchange = function () { selectTournament(this.value); };
    }
    var copyLinkBtn = document.getElementById("copySeriesLinkBtn");
    if (copyLinkBtn) {
      copyLinkBtn.onclick = function () { copySeriesShareLink(ui.activeTournamentId); };
    }
    var newSeriesQuickBtn = document.getElementById("newSeriesQuickBtn");
    if (newSeriesQuickBtn) {
      newSeriesQuickBtn.onclick = function () { openNewTournamentModal(); };
    }
    var fsBtn = document.getElementById("fullscreenBtn");
    function updateFullscreenBtn() {
      var isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
      var icon = document.getElementById("fullscreenIcon");
      var lbl = document.getElementById("fullscreenLabel");
      if (icon) icon.textContent = isFs ? "✕" : "⛶";
      if (lbl) lbl.textContent = isFs ? "Exit Full" : "Full Screen";
    }
    if (fsBtn) {
      fsBtn.onclick = function () {
        var el = document.documentElement;
        if (document.fullscreenElement || document.webkitFullscreenElement) {
          if (document.exitFullscreen) document.exitFullscreen();
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        } else {
          if (el.requestFullscreen) el.requestFullscreen().catch(function () { showToast("Full screen blocked by browser", "warn"); });
          else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        }
      };
      document.addEventListener("fullscreenchange", updateFullscreenBtn);
      document.addEventListener("webkitfullscreenchange", updateFullscreenBtn);
    }
    document.getElementById("authBtn").onclick = function () {
      if (ui.isAdmin) logoutAdmin();
      else openLoginModal();
    };
    document.querySelectorAll(".nav-tab, .mob-nav-tab").forEach(function (btn) {
      btn.onclick = function () { switchTab(btn.dataset.tab); };
    });
    document.getElementById("modalBackdrop").onclick = function (ev) {
      if (ev.target.id === "modalBackdrop") closeModal();
    };
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") closeModal();
    });
    document.addEventListener("click", onDocumentClick);

    initSync();
  });
})();
