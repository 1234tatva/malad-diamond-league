/* ==========================================================================
   CricLive — Data Model, Cricket Engine, NRR Calculator & MDL Squad Data
   Tournament: Malad Diamond League (10 Teams · 100 Players)
   Password for Authorised Scorer / Admin: 2590
   ========================================================================== */

window.CRIC_ADMIN_PASSWORD = "2590";

(function () {
  "use strict";

  function uid(prefix) {
    return (prefix || "id") + "_" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function formatOvers(legalBalls) {
    var b = Math.max(0, Number(legalBalls) || 0);
    return Math.floor(b / 6) + "." + (b % 6);
  }

  function formatBallNumber(legalBallsBefore) {
    var b = Math.max(0, Number(legalBallsBefore) || 0);
    return Math.floor(b / 6) + "." + ((b % 6) + 1);
  }

  function isLegalDelivery(ball) {
    if (ball.extraType === "other") return !!ball.isLegal;
    return ball.extraType !== "wide" && ball.extraType !== "noball";
  }

  function ballTotalRuns(ball) {
    var bat = Number(ball.runsOffBat) || 0;
    var extra = Number(ball.extraRuns) || 0;
    var penalty = ball.extraType === "wide" || ball.extraType === "noball" ? 1 : 0;
    return bat + extra + penalty;
  }

  function ballBowlerRuns(ball) {
    var bat = Number(ball.runsOffBat) || 0;
    if (ball.extraType === "wide") return 1 + (Number(ball.extraRuns) || 0);
    if (ball.extraType === "noball") return 1 + bat + (Number(ball.extraRuns) || 0);
    if (ball.extraType === "bye" || ball.extraType === "legbye" || ball.extraType === "other") return 0;
    return bat;
  }

  function isBowlerWicket(ball) {
    if (!ball.wicket) return false;
    return ball.wicket.type !== "runout";
  }

  function ballBadgeLabel(ball) {
    if (ball.wicket) {
      if (ball.extraType === "wide") return "W+WD";
      if (ball.extraType === "noball") return "W+NB";
      var r = (Number(ball.runsOffBat) || 0) + (Number(ball.extraRuns) || 0);
      return r > 0 ? "W+" + r : "W";
    }
    if (ball.extraType === "wide") {
      var we = Number(ball.extraRuns) || 0;
      return we > 0 ? we + 1 + "WD" : "WD";
    }
    if (ball.extraType === "noball") {
      var total = (Number(ball.runsOffBat) || 0) + (Number(ball.extraRuns) || 0);
      return total > 0 ? "NB+" + total : "NB";
    }
    if (ball.extraType === "bye") {
      return (Number(ball.extraRuns) || 0) + "B";
    }
    if (ball.extraType === "legbye") {
      return (Number(ball.extraRuns) || 0) + "LB";
    }
    if (ball.extraType === "other") {
      return "+" + (Number(ball.extraRuns) || 0) + "EX";
    }
    var runs = Number(ball.runsOffBat) || 0;
    return runs === 0 ? "•" : String(runs);
  }

  function ballBadgeClass(ball) {
    var label = ballBadgeLabel(ball);
    var wideCls = label.length > 2 ? " ball-wide-pill" : "";
    if (ball.wicket) return "b-W" + wideCls;
    if (ball.extraType) return "b-EX" + wideCls;
    var runs = Number(ball.runsOffBat) || 0;
    if (runs === 4) return "b-4";
    if (runs === 6) return "b-6";
    if (runs === 0) return "b-0";
    return "b-" + Math.min(3, runs);
  }

  function getTeam(state, teamId) {
    return (state.teams || []).find(function (t) { return t.id === teamId; }) || null;
  }

  function getPlayer(team, playerId) {
    if (!team || !playerId) return null;
    return (team.players || []).find(function (p) { return p.id === playerId; }) || null;
  }

  function getPlayerDisplay(team, playerId, withTags) {
    var p = getPlayer(team, playerId);
    if (!p) return "Unknown";
    if (!withTags) return p.name;
    var tags = [];
    if (p.isCaptain) tags.push("c");
    if (p.isWK) tags.push("wk");
    return tags.length ? p.name + " (" + tags.join(", ") + ")" : p.name;
  }

  function formatDismissal(wicket, bowlingTeam) {
    if (!wicket) return "not out";
    var bowlerName = getPlayerDisplay(bowlingTeam, wicket.bowlerId, false);
    var f1 = wicket.fielderId ? getPlayerDisplay(bowlingTeam, wicket.fielderId, false) : "";
    var f2 = wicket.assistFielderId ? getPlayerDisplay(bowlingTeam, wicket.assistFielderId, false) : "";
    switch (wicket.type) {
      case "bowled":
        return "b " + bowlerName;
      case "caught":
        return f1 ? "c " + f1 + " b " + bowlerName : "c sub b " + bowlerName;
      case "caughtandbowled":
        return "c & b " + bowlerName;
      case "stumped":
        return f1 ? "st " + f1 + " b " + bowlerName : "st wk b " + bowlerName;
      case "lbw":
        return "lbw b " + bowlerName;
      case "hitwicket":
        return "hit wicket b " + bowlerName;
      case "runout":
        if (f1 && f2 && f2 !== f1) return "run out (" + f1 + "/" + f2 + ")";
        if (f1) return "run out (" + f1 + ")";
        return "run out";
      default:
        return "out b " + bowlerName;
    }
  }

  function isPowerBallDelivery(ball, legalBallsBefore) {
    if (legalBallsBefore % 6 !== 2) return false;
    if (ball && ball.extraType === "other" && !ball.isLegal) return false;
    return true;
  }

  function generateCommentary(ball, batTeam, bowlTeam, legalBallsBefore) {
    var overRef = formatBallNumber(legalBallsBefore);
    var bowler = getPlayerDisplay(bowlTeam, ball.bowlerId, false);
    var batter = getPlayerDisplay(batTeam, ball.strikerId, false);
    var isPB = isPowerBallDelivery(ball, legalBallsBefore);
    var baseTotal = ballTotalRuns(ball);
    var pbTag = "";
    if (isPB) {
      if (ball.wicket) {
        pbTag = " [⚡ POWER BALL WICKET: -5 team runs" + (baseTotal > 0 ? ", +" + (baseTotal * 2) + " ball runs" : "") + "]";
      } else if (baseTotal > 0) {
        pbTag = " [⚡ POWER BALL x2: +" + (baseTotal * 2) + " team runs]";
      } else {
        pbTag = " [⚡ POWER BALL]";
      }
    }
    var prefix = overRef + " " + bowler + " to " + batter + ", ";

    if (ball.wicket) {
      var outPlayer = getPlayerDisplay(batTeam, ball.wicket.outPlayerId, false);
      var how = formatDismissal(ball.wicket, bowlTeam);
      var runSuffix = "";
      var extraR = (Number(ball.runsOffBat) || 0) + (Number(ball.extraRuns) || 0);
      if (ball.extraType === "wide") runSuffix = " (Wide)";
      if (ball.extraType === "noball") runSuffix = " (No Ball)";
      if (extraR > 0) runSuffix += " +" + extraR + " run" + (extraR > 1 ? "s" : "");
      return prefix + "OUT! " + outPlayer + " " + how + runSuffix + pbTag;
    }
    if (ball.extraType === "wide") {
      var we = Number(ball.extraRuns) || 0;
      return prefix + "WIDE" + (we > 0 ? " + " + we + " run" + (we > 1 ? "s" : "") : "") + "!" + pbTag;
    }
    if (ball.extraType === "noball") {
      var batR = Number(ball.runsOffBat) || 0;
      var exR = Number(ball.extraRuns) || 0;
      if (batR === 6) return prefix + "NO BALL! SIX off the free hit ball!" + pbTag;
      if (batR === 4) return prefix + "NO BALL! FOUR off the bat!" + pbTag;
      var desc = "NO BALL";
      if (batR > 0) desc += ", " + batR + " run" + (batR > 1 ? "s" : "") + " off the bat";
      else if (exR > 0) desc += ", " + exR + " extra" + (exR > 1 ? "s" : "");
      return prefix + desc + "!" + pbTag;
    }
    if (ball.extraType === "bye") {
      var br = Number(ball.extraRuns) || 0;
      return prefix + br + " bye" + (br > 1 ? "s" : "") + pbTag;
    }
    if (ball.extraType === "legbye") {
      var lbr = Number(ball.extraRuns) || 0;
      return prefix + lbr + " leg bye" + (lbr > 1 ? "s" : "") + pbTag;
    }
    if (ball.extraType === "other") {
      var ox = Number(ball.extraRuns) || 0;
      var note = ball.note ? " (" + ball.note + ")" : "";
      return prefix + "+" + ox + " extra run" + (ox === 1 ? "" : "s") + note + pbTag;
    }
    var r = Number(ball.runsOffBat) || 0;
    if (r === 6) return prefix + "SIX! Launched cleanly over the rope!" + pbTag;
    if (r === 4) return prefix + "FOUR! Timed crisply to the boundary!" + pbTag;
    if (r === 0) return prefix + "no run, dot ball." + pbTag;
    return prefix + r + " run" + (r > 1 ? "s" : "") + "." + pbTag;
  }

  /* ---------- Compute complete innings stats from ball log ---------- */
  function computeInnings(innings, state) {
    if (!innings) {
      return {
        runs: 0, wickets: 0, legalBalls: 0, oversText: "0.0", runRate: "0.00",
        extras: { total: 0, wide: 0, noball: 0, bye: 0, legbye: 0, other: 0, power: 0 },
        batters: [], bowlers: [], yetToBat: [], fow: [], overs: [], currentOverBalls: [],
        batterMap: {}, bowlerMap: {}, batTeam: null, bowlTeam: null
      };
    }

    var batTeam = getTeam(state, innings.battingTeamId);
    var bowlTeam = getTeam(state, innings.bowlingTeamId);
    var balls = innings.balls || [];

    var runs = 0;
    var wickets = 0;
    var legalBalls = 0;
    var extras = { total: 0, wide: 0, noball: 0, bye: 0, legbye: 0, other: 0, power: 0 };

    var batterOrder = [];
    var batterMap = {};
    var bowlerOrder = [];
    var bowlerMap = {};
    var fow = [];
    var overs = [];
    var currentOver = { number: 1, bowlerId: null, runs: 0, bowlerRuns: 0, wickets: 0, legalCount: 0, balls: [] };

    function ensureBatter(pid) {
      if (!pid) return null;
      if (!batterMap[pid]) {
        var p = getPlayer(batTeam, pid);
        batterMap[pid] = {
          id: pid,
          name: p ? p.name : "Unknown",
          isCaptain: !!(p && p.isCaptain),
          isWK: !!(p && p.isWK),
          runs: 0, balls: 0, fours: 0, sixes: 0,
          isOut: false, dismissal: "not out", atCrease: false, onStrike: false, didBat: false
        };
        batterOrder.push(pid);
      }
      batterMap[pid].didBat = true;
      return batterMap[pid];
    }

    function ensureBowler(pid) {
      if (!pid) return null;
      if (!bowlerMap[pid]) {
        var p = getPlayer(bowlTeam, pid);
        bowlerMap[pid] = {
          id: pid,
          name: p ? p.name : "Unknown",
          legalBalls: 0, maidens: 0, runs: 0, wickets: 0, noballs: 0, wides: 0
        };
        bowlerOrder.push(pid);
      }
      return bowlerMap[pid];
    }

    if (innings.strikerId) ensureBatter(innings.strikerId);
    if (innings.nonStrikerId) ensureBatter(innings.nonStrikerId);

    for (var i = 0; i < balls.length; i++) {
      var ball = balls[i];
      var legalBefore = legalBalls;
      var legal = isLegalDelivery(ball);
      var baseTotal = ballTotalRuns(ball);
      var isPB = isPowerBallDelivery(ball, legalBefore);
      var powerBonus = isPB ? baseTotal : 0;
      var powerPenalty = (isPB && ball.wicket) ? -5 : 0;
      var tot = baseTotal + powerBonus + powerPenalty;
      var bowlR = ballBowlerRuns(ball);

      var btr = ensureBatter(ball.strikerId);
      if (ball.nonStrikerId) ensureBatter(ball.nonStrikerId);
      var bwl = ensureBowler(ball.bowlerId);

      if (!currentOver.bowlerId) currentOver.bowlerId = ball.bowlerId;

      runs = Math.max(0, runs + tot);
      currentOver.runs += tot;
      currentOver.bowlerRuns += bowlR;

      if (powerBonus !== 0 || powerPenalty !== 0) {
        extras.power += (powerBonus + powerPenalty);
        extras.total += (powerBonus + powerPenalty);
      }

      if (ball.extraType === "wide") {
        var wr = 1 + (Number(ball.extraRuns) || 0);
        extras.wide += wr;
        extras.total += wr;
        if (bwl) bwl.wides += 1;
      } else if (ball.extraType === "noball") {
        var nr = 1 + (Number(ball.extraRuns) || 0);
        extras.noball += nr;
        extras.total += nr;
        if (bwl) bwl.noballs += 1;
      } else if (ball.extraType === "bye") {
        var br = Number(ball.extraRuns) || 0;
        extras.bye += br;
        extras.total += br;
      } else if (ball.extraType === "legbye") {
        var lbr = Number(ball.extraRuns) || 0;
        extras.legbye += lbr;
        extras.total += lbr;
      } else if (ball.extraType === "other") {
        var oxr = Number(ball.extraRuns) || 0;
        extras.other += oxr;
        extras.total += oxr;
      }

      if (btr) {
        if (ball.extraType !== "wide" && (ball.extraType !== "other" || ball.isLegal)) {
          btr.balls += 1;
        }
        var batRuns = Number(ball.runsOffBat) || 0;
        btr.runs += batRuns;
        if (batRuns === 4) btr.fours += 1;
        if (batRuns === 6) btr.sixes += 1;
      }

      if (bwl) {
        bwl.runs += bowlR;
        if (legal) bwl.legalBalls += 1;
      }

      if (legal) {
        legalBalls += 1;
        currentOver.legalCount += 1;
      }

      var enrichedBall = Object.assign({}, ball, {
        overRef: formatBallNumber(legalBefore),
        badgeLabel: ballBadgeLabel(ball),
        badgeClass: ballBadgeClass(ball) + (isPB ? " is-power" : ""),
        isPowerBall: isPB,
        powerBonus: powerBonus,
        teamRuns: tot,
        commentary: generateCommentary(ball, batTeam, bowlTeam, legalBefore)
      });
      currentOver.balls.push(enrichedBall);

      if (ball.wicket) {
        wickets += 1;
        currentOver.wickets += 1;
        var outBtr = ensureBatter(ball.wicket.outPlayerId);
        if (outBtr) {
          outBtr.isOut = true;
          outBtr.dismissal = formatDismissal(ball.wicket, bowlTeam);
        }
        if (bwl && isBowlerWicket(ball)) {
          bwl.wickets += 1;
        }
        fow.push({
          wicketNum: wickets,
          runs: runs,
          over: formatOvers(legalBalls),
          playerName: outBtr ? outBtr.name : "Batter",
          playerId: ball.wicket.outPlayerId
        });
      }

      if (currentOver.legalCount === 6) {
        if (currentOver.bowlerRuns === 0 && bwl) {
          bwl.maidens += 1;
        }
        currentOver.totalRunsAfter = runs;
        currentOver.totalWicketsAfter = wickets;
        overs.push(currentOver);
        currentOver = {
          number: overs.length + 1,
          bowlerId: null,
          runs: 0, bowlerRuns: 0, wickets: 0, legalCount: 0, balls: []
        };
      }
    }

    var currentOverBalls = currentOver.balls.slice();
    if (currentOver.balls.length > 0) {
      currentOver.totalRunsAfter = runs;
      currentOver.totalWicketsAfter = wickets;
      currentOver.inProgress = true;
      overs.push(currentOver);
    }

    if (innings.strikerId && batterMap[innings.strikerId] && !batterMap[innings.strikerId].isOut) {
      batterMap[innings.strikerId].atCrease = true;
      batterMap[innings.strikerId].onStrike = true;
    }
    if (innings.nonStrikerId && batterMap[innings.nonStrikerId] && !batterMap[innings.nonStrikerId].isOut) {
      batterMap[innings.nonStrikerId].atCrease = true;
    }

    var batters = batterOrder.map(function (pid) {
      var b = batterMap[pid];
      b.strikeRate = b.balls > 0 ? ((b.runs / b.balls) * 100) : 0;
      return b;
    });

    var bowlers = bowlerOrder.map(function (pid) {
      var bw = bowlerMap[pid];
      bw.oversText = formatOvers(bw.legalBalls);
      bw.economy = bw.legalBalls > 0 ? (bw.runs / (bw.legalBalls / 6)) : 0;
      return bw;
    });

    var yetToBat = ((batTeam && batTeam.players) || []).filter(function (p) {
      return !batterMap[p.id];
    });

    var runRate = legalBalls > 0 ? (runs / (legalBalls / 6)).toFixed(2) : "0.00";

    return {
      runs: runs,
      wickets: wickets,
      legalBalls: legalBalls,
      oversText: formatOvers(legalBalls),
      runRate: runRate,
      extras: extras,
      batters: batters,
      bowlers: bowlers,
      yetToBat: yetToBat,
      fow: fow,
      overs: overs,
      currentOverBalls: currentOverBalls,
      batterMap: batterMap,
      bowlerMap: bowlerMap,
      batTeam: batTeam,
      bowlTeam: bowlTeam
    };
  }

  function maxWicketsForTeam(team) {
    var count = (team && team.players ? team.players.length : 10);
    return Math.min(10, Math.max(1, count - 1));
  }

  function getMatchStatusText(match, state) {
    var t1 = getTeam(state, match.team1Id);
    var t2 = getTeam(state, match.team2Id);
    var name1 = t1 ? t1.code : "T1";
    var name2 = t2 ? t2.code : "T2";

    if (match.status === "upcoming") {
      return match.scheduledTime ? "Starts " + match.scheduledTime : "Upcoming · " + match.overs + " overs";
    }
    if (match.status === "completed") {
      return match.resultText || "Match completed";
    }
    var inn1 = match.innings && match.innings[0];
    var inn2 = match.innings && match.innings[1];
    if (match.currentInningsIndex >= 2) {
      var soPairIdx = match.currentInningsIndex % 2 === 0 ? match.currentInningsIndex : match.currentInningsIndex - 1;
      var so1 = match.innings[soPairIdx];
      var so2 = match.innings[soPairIdx + 1];
      if (match.currentInningsIndex % 2 === 1 && so2 && so1) {
        var ss1 = computeInnings(so1, state);
        var ss2 = computeInnings(so2, state);
        var soTarget = ss1.runs + 1;
        var soNeeded = soTarget - ss2.runs;
        var soBallsLeft = Math.max(0, 6 - ss2.legalBalls);
        var sbt2 = getTeam(state, so2.battingTeamId);
        if (soNeeded <= 0) return "⚡ Super Over: " + (sbt2 ? sbt2.code : name2) + " won!";
        return "⚡ Super Over: " + (sbt2 ? sbt2.code : name2) + " need " + soNeeded + " run" + (soNeeded === 1 ? "" : "s") + " in " + soBallsLeft + " ball" + (soBallsLeft === 1 ? "" : "s");
      }
      if (so1) {
        var sbt1 = getTeam(state, so1.battingTeamId);
        return "⚡ Super Over (1 Over): " + (sbt1 ? sbt1.code : name1) + " batting";
      }
    }
    if (match.currentInningsIndex === 1 && inn2 && inn1) {
      var s1 = computeInnings(inn1, state);
      var s2 = computeInnings(inn2, state);
      var target = s1.runs + 1;
      var needed = target - s2.runs;
      var ballsLeft = Math.max(0, match.overs * 6 - s2.legalBalls);
      var bt2 = getTeam(state, inn2.battingTeamId);
      var maxW = maxWicketsForTeam(bt2);
      var wktsLeft = Math.max(0, maxW - s2.wickets);
      if (needed <= 0) return (bt2 ? bt2.code : name2) + " won by " + wktsLeft + " wicket" + (wktsLeft === 1 ? "" : "s");
      return (bt2 ? bt2.code : name2) + " need " + needed + " run" + (needed === 1 ? "" : "s") + " in " + ballsLeft + " ball" + (ballsLeft === 1 ? "" : "s");
    }
    if (inn1) {
      var bt1 = getTeam(state, inn1.battingTeamId);
      var tossWinner = getTeam(state, match.tossWinnerId);
      if (tossWinner) {
        return tossWinner.name + " elected to " + (match.tossDecision || "bat") + " · " + (bt1 ? bt1.code : name1) + " batting";
      }
      return (bt1 ? bt1.code : name1) + " batting · " + match.overs + " overs match";
    }
    return name1 + " vs " + name2;
  }

  /* ---------- Tournament-wide Leaderboard Computation ---------- */
  function computeLeaderboard(state) {
    var players = {};

    (state.teams || []).forEach(function (team) {
      (team.players || []).forEach(function (p) {
        players[p.id] = {
          id: p.id,
          name: p.name,
          isCaptain: !!p.isCaptain,
          isWK: !!p.isWK,
          teamId: team.id,
          teamName: team.name,
          teamCode: team.code,
          teamColor: team.color,
          teamLogo: team.logo || "",
          matchesSet: {},
          innings: 0, notOuts: 0, runs: 0, ballsFaced: 0, fours: 0, sixes: 0, highScore: 0, highScoreNO: false,
          legalBallsBowled: 0, runsConceded: 0, wickets: 0, maidens: 0, bestW: 0, bestR: 999,
          catches: 0, runOuts: 0, stumpings: 0,
          totalImpact: 0, motmCount: 0
        };
      });
    });

    (state.matches || []).forEach(function (match) {
      if (match.status === "upcoming") return;
      var awards = computeMatchAwards(match, state);
      if (awards && awards.allPlayers) {
        awards.allPlayers.forEach(function (ap) {
          var rec = players[ap.id];
          if (rec) {
            rec.totalImpact = Math.round((rec.totalImpact + ap.impactScore) * 10) / 10;
          }
        });
        if (match.status === "completed" && awards.motm && players[awards.motm.id]) {
          players[awards.motm.id].motmCount += 1;
        }
      }
      (match.innings || []).forEach(function (inn) {
        if (!inn) return;
        var summary = computeInnings(inn, state);
        var hasBalls = (inn.balls || []).length > 0;

        summary.batters.forEach(function (b) {
          var rec = players[b.id];
          if (!rec) return;
          if (b.balls > 0 || b.isOut || hasBalls) {
            rec.matchesSet[match.id] = true;
            rec.innings += 1;
            if (!b.isOut) rec.notOuts += 1;
            rec.runs += b.runs;
            rec.ballsFaced += b.balls;
            rec.fours += b.fours;
            rec.sixes += b.sixes;
            if (b.runs > rec.highScore || (b.runs === rec.highScore && !b.isOut && rec.highScoreNO === false)) {
              rec.highScore = b.runs;
              rec.highScoreNO = !b.isOut;
            }
          }
        });

        summary.bowlers.forEach(function (bw) {
          var rec = players[bw.id];
          if (!rec) return;
          rec.matchesSet[match.id] = true;
          rec.legalBallsBowled += bw.legalBalls;
          rec.runsConceded += bw.runs;
          rec.wickets += bw.wickets;
          rec.maidens += bw.maidens;
          if (bw.wickets > rec.bestW || (bw.wickets === rec.bestW && bw.wickets > 0 && bw.runs < rec.bestR)) {
            rec.bestW = bw.wickets;
            rec.bestR = bw.runs;
          }
        });

        (inn.balls || []).forEach(function (ball) {
          if (!ball.wicket) return;
          var w = ball.wicket;
          if (w.type === "caught" && w.fielderId && players[w.fielderId]) {
            players[w.fielderId].catches += 1;
            players[w.fielderId].matchesSet[match.id] = true;
          } else if (w.type === "caughtandbowled" && ball.bowlerId && players[ball.bowlerId]) {
            players[ball.bowlerId].catches += 1;
            players[ball.bowlerId].matchesSet[match.id] = true;
          } else if (w.type === "stumped" && w.fielderId && players[w.fielderId]) {
            players[w.fielderId].stumpings += 1;
            players[w.fielderId].matchesSet[match.id] = true;
          } else if (w.type === "runout") {
            if (w.fielderId && players[w.fielderId]) {
              players[w.fielderId].runOuts += 1;
              players[w.fielderId].matchesSet[match.id] = true;
            }
            if (w.assistFielderId && w.assistFielderId !== w.fielderId && players[w.assistFielderId]) {
              players[w.assistFielderId].runOuts += 1;
              players[w.assistFielderId].matchesSet[match.id] = true;
            }
          }
        });
      });
    });

    var list = Object.keys(players).map(function (id) {
      var r = players[id];
      r.matches = Object.keys(r.matchesSet).length;
      var outs = r.innings - r.notOuts;
      r.batAvg = outs > 0 ? (r.runs / outs) : (r.runs > 0 ? r.runs : 0);
      r.batSR = r.ballsFaced > 0 ? (r.runs / r.ballsFaced) * 100 : 0;
      r.oversText = formatOvers(r.legalBallsBowled);
      r.bowlEco = r.legalBallsBowled > 0 ? (r.runsConceded / (r.legalBallsBowled / 6)) : 0;
      r.bowlAvg = r.wickets > 0 ? (r.runsConceded / r.wickets) : 0;
      r.bestBowling = r.bestW > 0 ? (r.bestW + "/" + r.bestR) : "—";
      r.fieldingTotal = r.catches + r.runOuts + r.stumpings;
      r.hsText = r.innings > 0 ? (r.highScore + (r.highScoreNO ? "*" : "")) : "—";
      return r;
    });

    var mostRuns = list.slice().sort(function (a, b) {
      return (b.runs - a.runs) || (b.batSR - a.batSR) || (b.sixes - a.sixes) || a.name.localeCompare(b.name);
    });

    var mostWickets = list.slice().sort(function (a, b) {
      return (b.wickets - a.wickets) || (a.bowlEco - b.bowlEco) || (b.legalBallsBowled - a.legalBallsBowled) || a.name.localeCompare(b.name);
    });

    var mostFielding = list.slice().sort(function (a, b) {
      return (b.fieldingTotal - a.fieldingTotal) || (b.catches - a.catches) || (b.runOuts - a.runOuts) || a.name.localeCompare(b.name);
    });

    var mvp = list.slice().sort(function (a, b) {
      return (b.totalImpact - a.totalImpact) || (b.motmCount - a.motmCount) || (b.runs - a.runs) || (b.wickets - a.wickets) || a.name.localeCompare(b.name);
    });

    return {
      all: list,
      mostRuns: mostRuns,
      mostWickets: mostWickets,
      mostFielding: mostFielding,
      mvp: mvp
    };
  }

  /* ---------- League vs Playoff Detection ---------- */
  function isPlayoffMatch(match) {
    if (!match) return false;
    if (match.isPlayoff === true) return true;
    if (match.countsForTable === false) return true;
    var stage = String(match.stage || "");
    return /playoff|eliminator|qualifier|quarter|semi|final/i.test(stage);
  }

  /* ---------- Tournament Points Table & ICC NRR Computation ---------- */
  function computePointsTable(state) {
    var winPts = Number(state.tournament.pointsPerWin) || 2;
    var rows = {};

    (state.teams || []).forEach(function (team) {
      rows[team.id] = {
        team: team,
        group: team.group === "B" ? "B" : "A",
        p: 0, w: 0, l: 0, nr: 0, pts: 0,
        runsFor: 0, oversFor: 0,
        runsAgainst: 0, oversAgainst: 0,
        nrr: 0,
        qualified: false,
        eliminated: false,
        history: []
      };
    });

    var allMatches = state.matches || [];
    var leagueMatches = allMatches.filter(function (m) { return !isPlayoffMatch(m); });
    var playoffMatches = allMatches.filter(function (m) { return isPlayoffMatch(m); });

    leagueMatches.forEach(function (match) {
      if (match.status !== "completed") return;
      var r1 = rows[match.team1Id];
      var r2 = rows[match.team2Id];
      if (!r1 || !r2) return;

      r1.p += 1;
      r2.p += 1;

      if (match.resultType === "nr") {
        r1.nr += 1; r1.pts += 1;
        r2.nr += 1; r2.pts += 1;
        r1.history.push({ opp: r2.team.code, res: "NR", text: match.resultText || "No result", stage: match.stage });
        r2.history.push({ opp: r1.team.code, res: "NR", text: match.resultText || "No result", stage: match.stage });
        return;
      }

      if (match.resultType === "tie") {
        r1.nr += 1; r1.pts += 1;
        r2.nr += 1; r2.pts += 1;
      } else if (match.winnerTeamId === match.team1Id) {
        r1.w += 1; r1.pts += winPts;
        r2.l += 1;
      } else if (match.winnerTeamId === match.team2Id) {
        r2.w += 1; r2.pts += winPts;
        r1.l += 1;
      }

      var inn1 = match.innings && match.innings[0];
      var inn2 = match.innings && match.innings[1];
      if (inn1 && inn2) {
        var s1 = computeInnings(inn1, state);
        var s2 = computeInnings(inn2, state);
        var bt1 = getTeam(state, inn1.battingTeamId);
        var bt2 = getTeam(state, inn2.battingTeamId);
        var isAllOut1 = !!inn1.allOut || s1.wickets >= maxWicketsForTeam(bt1);
        var isAllOut2 = !!inn2.allOut || s2.wickets >= maxWicketsForTeam(bt2);

        var maxOvers = Number(match.overs) || 10;
        var overs1 = isAllOut1 ? maxOvers : (s1.legalBalls / 6);
        var overs2 = isAllOut2 ? maxOvers : (s2.legalBalls / 6);

        var rowBat1 = rows[inn1.battingTeamId];
        var rowBat2 = rows[inn2.battingTeamId];
        if (rowBat1 && rowBat2 && overs1 > 0 && overs2 > 0) {
          rowBat1.runsFor += s1.runs;
          rowBat1.oversFor += overs1;
          rowBat1.runsAgainst += s2.runs;
          rowBat1.oversAgainst += overs2;

          rowBat2.runsFor += s2.runs;
          rowBat2.oversFor += overs2;
          rowBat2.runsAgainst += s1.runs;
          rowBat2.oversAgainst += overs1;
        }

        var res1 = match.resultType === "tie" ? "T" : (match.winnerTeamId === match.team1Id ? "W" : "L");
        var res2 = match.resultType === "tie" ? "T" : (match.winnerTeamId === match.team2Id ? "W" : "L");
        r1.history.push({ opp: r2.team.code, res: res1, text: match.resultText || "", stage: match.stage });
        r2.history.push({ opp: r1.team.code, res: res2, text: match.resultText || "", stage: match.stage });
      }
    });

    Object.keys(rows).forEach(function (id) {
      var r = rows[id];
      if (r.oversFor > 0 && r.oversAgainst > 0) {
        r.nrr = (r.runsFor / r.oversFor) - (r.runsAgainst / r.oversAgainst);
      } else {
        r.nrr = 0;
      }
    });

    function sortGroup(arr) {
      return arr.sort(function (a, b) {
        return (b.pts - a.pts) || (b.nrr - a.nrr) || (b.w - a.w) || a.team.name.localeCompare(b.team.name);
      });
    }

    var all = Object.keys(rows).map(function (id) { return rows[id]; });
    var grpA = sortGroup(all.filter(function (r) { return r.group === "A"; }));
    var grpB = sortGroup(all.filter(function (r) { return r.group === "B"; }));

    var leagueTotal = leagueMatches.length;
    var leagueCompleted = leagueMatches.filter(function (m) { return m.status === "completed"; }).length;
    var allLeagueDone = leagueTotal > 0 && leagueCompleted === leagueTotal;

    var grpAMatches = leagueMatches.filter(function (m) {
      var t1 = rows[m.team1Id]; var t2 = rows[m.team2Id];
      return (t1 && t1.group === "A") || (t2 && t2.group === "A");
    });
    var grpBMatches = leagueMatches.filter(function (m) {
      var t1 = rows[m.team1Id]; var t2 = rows[m.team2Id];
      return (t1 && t1.group === "B") || (t2 && t2.group === "B");
    });

    var groupADone = allLeagueDone || (grpAMatches.length > 0 && grpAMatches.every(function (m) { return m.status === "completed"; }));
    var groupBDone = allLeagueDone || (grpBMatches.length > 0 && grpBMatches.every(function (m) { return m.status === "completed"; }));

    grpA.forEach(function (r, idx) {
      if (groupADone) {
        if (idx < 3) r.qualified = true;
        else r.eliminated = true;
      }
    });
    grpB.forEach(function (r, idx) {
      if (groupBDone) {
        if (idx < 3) r.qualified = true;
        else r.eliminated = true;
      }
    });

    return {
      A: grpA,
      B: grpB,
      qualification: {
        leagueTotal: leagueTotal,
        leagueCompleted: leagueCompleted,
        allLeagueDone: allLeagueDone,
        groupADone: groupADone,
        groupBDone: groupBDone,
        topA: grpA.slice(0, 3),
        topB: grpB.slice(0, 3),
        playoffCount: playoffMatches.length
      }
    };
  }

  function formatNRR(nrr) {
    var val = Number(nrr) || 0;
    if (Math.abs(val) < 0.0005) return "0.000";
    return (val > 0 ? "+" : "") + val.toFixed(3);
  }

  var PLAYER_PROFILES = {
    'aarya sangani': { age: 19, role: 'BATSMAN', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1lwDjNioQBWNjNeTZQzb9d5SUq4BGsoYt&sz=w400' },
    'abhishek unjha': { age: 44, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1mQtimUJXJ0C2mpCrCx-Nd0YPBvmDeWFY&sz=w400' },
    'akshay roliya': { age: 31, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1nUktVh-nU7seJQSw6uK15OC2hU3-oUKP&sz=w400' },
    'amit rathod': { age: 40, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=15ZkCmtqyg7WbeUruFsZQ4HcFrFsw41Sd&sz=w400' },
    'amit sanghavi': { age: 44, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1EkdhtHcTn13ZHqrRKhxVE71u_1EFDzk5&sz=w400' },
    'amit shah': { age: 43, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1X4iJ41RIy2-3DP_dvyG09nXRHEb1zDxF&sz=w400' },
    'anand thakkar': { age: 51, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1Fz___hzZCPIZfNF1cjKtVEw2jR37XFkU&sz=w400' },
    'anand thakkar': { age: 51, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1vsod19CEluW7YCFOl86PfEFuLKaeY4um&sz=w400' },
    'ankit patrl': { age: 35, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1LpwRhVx1Fwt9Uoagt24Tb8kVeJArFFWB&sz=w400' },
    'bhavin m shah': { age: 44, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1XMs1ss10P9lJYaCN5Wo1y4dWfY8IJW2b&sz=w400' },
    'bhavin ratadia': { age: 40, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1ZDrWECThB2VphbZv7tNXSt_qJuzVjNye&sz=w400' },
    'bhavya shah': { age: 26, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1ywOlLMht1bZb1v5gXxtvcrkVmXSILFJN&sz=w400' },
    'brijesh shah': { age: 50, role: 'BOWLER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=19z3krq-DwSzCn9vSYBVyuHxsioOiSUCt&sz=w400' },
    'chirag shah': { age: 43, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1IpwZM0cBfrDsbjwhC4A7Jt8zr5YlH1ZH&sz=w400' },
    'darshan shah': { age: 37, role: 'BOWLER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1PjzK2fExsuiWlUYGemgN_Fq93AWCMc7O&sz=w400' },
    'darshit sangani': { age: 24, role: 'BATSMAN', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1CGZfI8ONSlicms_rE4MWhQaCccyYkQb0&sz=w400' },
    'deep doshi': { age: 23, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1lo4vp6MnVOMcjU4S0iCiuwgSYmiynwd5&sz=w400' },
    'dehil shah': { age: 35, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1L_j6T_rmn8Gw1V3xfk3ln6MuAuFPZG1R&sz=w400' },
    'devang': { age: 44, role: 'BOWLER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1-QeGi_hq3_86JnuYAu8suJWvNi_6R2NO&sz=w400' },
    'dhruvil doshi': { age: 32, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1QJqfkAxhqyUR4DGUmRApLo-yWzTEIdSH&sz=w400' },
    'dikshit': { age: 27, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=19b-0y4wy6GTUEtLXUjyrjUNNu_5RsYSb&sz=w400' },
    'divya fofani': { age: 18, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1qRmBQl5dls-ZP8-oUWyoPVD_rFX23aJw&sz=w400' },
    'gaurav shah': { age: 46, role: 'BOWLER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1OvatGRWapsZtzLtfmvJkQx3ynFG2Ivs-&sz=w400' },
    'girish oza': { age: 39, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1tAvkm5bJKTtunpBxg-3PqZ14C08h8cxn&sz=w400' },
    'hardik sheth': { age: 37, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1gxOCxwYsqMwuwb5vpaTjPwkjM1nMYkoV&sz=w400' },
    'harsh shah': { age: 39, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=195sjltfNjKWMUL5TqT5qsBtalLy-p7ob&sz=w400' },
    'harshil': { age: 26, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=16YVcY-QTU42rQ-5PDQvdcUX0T47jWc5I&sz=w400' },
    'harshit sheth': { age: 23, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1hUe6OJoR7RHZeMBa5vsZ-9iB6zWxkm8q&sz=w400' },
    'hemal rathod': { age: 42, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1cUEiCUv-SqrFb5p_Yffa2LiZe9wRp7RV&sz=w400' },
    'hetal parekh': { age: 46, role: 'BATSMAN', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=10k38aCurRUmigPnIOy-aJ_I7iS5fy6QP&sz=w400' },
    'heth': { age: 25, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1Ohr4rxkESaJg5faeZPPQHv9Y2_FfOAs_&sz=w400' },
    'jainam shah': { age: 25, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1-ELvt5f1SFeeHtR-oqM-7mx3Vf3Wclkl&sz=w400' },
    'jas abhay fofani': { age: 24, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1xb4A85FK5NGjubgKteR4sYUg7GcXsd_q&sz=w400' },
    'jash fofani': { age: 19, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1awcyvufj2qerLKJZZ8vZ4mltpijRBFbe&sz=w400' },
    'jay sangani': { age: 29, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1nb46VApMp2FlYkfoiR_CycR513auwPlu&sz=w400' },
    'jeet fofani': { age: 26, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1QVp4uhWf5mWUB48LOaPrMC5Cwmma-1JH&sz=w400' },
    'jeet sanghavi': { age: 24, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1azcnFYNqNP0lqgaNy4zdiKBlJf9e9yV4&sz=w400' },
    'jigar': { age: 39, role: 'BOWLER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1iA4ktf0JVQCsQW5BotbmbCHunwBTrJ1e&sz=w400' },
    'jigar mehta': { age: 46, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1MlQMeU2Bt2Sb3p99Uab8X77I8Ixbk6YS&sz=w400' },
    'jimi shah': { age: 39, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1u157VwT9_PDBpQwvYvK0qzGLefu24QCT&sz=w400' },
    'jitubhai chaudhary': { age: 45, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1Ih8fwdxL0DKj-7A1P-_yH9BFG4GSOHY9&sz=w400' },
    'karan sanghavi': { age: 32, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1pFTkfpXPpPQTEiHnTl4U2iXA7em2eWhY&sz=w400' },
    'karan vastupal maniyar': { age: 27, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1RTg891WdNh5Q8sn5ygw_BmTPcO2Y-Q1w&sz=w400' },
    'kavan modi': { age: 25, role: 'BATSMAN', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1lqUZfzN7vj4-lEOlxyg86N2G_f2HZxeX&sz=w400' },
    'kayvann rolia': { age: 21, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1n-GNYAv9xVH2crzDdVjBaBQmdZmBsCiQ&sz=w400' },
    'kenil': { age: 34, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1tSJRQuznZGkxMRhpXdkWRaYAmyBEPn17&sz=w400' },
    'kevin sanghavi': { age: 30, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1I9phjCgKoL-xhZncT-pr5JCo1jQzLNte&sz=w400' },
    'kushal shah': { age: 23, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1r26kriU5WXjUV-LNz2UmfnV4qABjZ3JP&sz=w400' },
    'mahendra jain': { age: 43, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1JR4PsNfqvFyP1velPj0TRlIYGJ_9DkDz&sz=w400' },
    'mahesh patel': { age: 37, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1hT18UIZemuJqV0OIPPYRA82odEiyKmi8&sz=w400' },
    'malav pethani': { age: 23, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1xyZCBD5GCasrt1GkivqHWYv-ETaf3SAp&sz=w400' },
    'mann chaudhary': { age: 19, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1UyfujL0H08zEWjorSuQBbgCM2l0eNd9P&sz=w400' },
    'manthan sheth': { age: 18, role: 'BATSMAN', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=10qroDv8wLNPOEJFXEuVa7MgvVHjtBY-9&sz=w400' },
    'meet sanghavi': { age: 27, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1sw8wqcP--Tu7_qOkiwCrxnt7JlUUlaz0&sz=w400' },
    'mohit doshi': { age: 38, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1eLFX7lTypGVlElBATpo5nldUvvv9ZJ3W&sz=w400' },
    'moksh rajesh shah': { age: 28, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1RKbxbux1UGhMxBKb_KPF_rIGc6iaOUDo&sz=w400' },
    'mokshesh mujpura': { age: 18, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1ehnbGewEDPYNiJs-XBHCXRDs8kAJLMVT&sz=w400' },
    'mukesh a chaudhary': { age: 36, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1gngElJR7FJeV4AAkFBz2K2K-vmU_5v2Y&sz=w400' },
    'mukesh patel': { age: 39, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1pqOw-Sn36QjbhMS-QL9zhNqD4TOGKs4D&sz=w400' },
    'nikesh shah': { age: 43, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1b2_cRLDYIE28lYjcuccFmyNJgBMKtcgJ&sz=w400' },
    'nikhil shah': { age: 32, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1vxL-tEjgdbCZx4jMXoPRs5j09pvDYXxX&sz=w400' },
    'nirav shah': { age: 37, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1P1X2AZSnUPrDdZF7MNX91bhJ8upzeyBy&sz=w400' },
    'nirved': { age: 32, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1Su0zDFBnFZmSRvMnCXetjehyXEPWYufF&sz=w400' },
    'nirved (2)': { age: 32, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1BI9W-U5YnVzVMutnbBVdmu13VaBemIDL&sz=w400' },
    'nitin patel': { age: 40, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1QkPPKiRuAlVIYUYiBhNdSAwMIyGMFrrE&sz=w400' },
    'nitin s doshi': { age: 45, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1f3y4c4HL9ra2PVmov7B9KAwxEBGZSXqc&sz=w400' },
    'paraskumar rolia': { age: 21, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1tvgcpSz9z5R8mW91mcC_Sln0Q_WIu0Kp&sz=w400' },
    'parva roliya': { age: 21, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1RJiu9RmRm1Es--N2j5oCgJwqda_E6MA3&sz=w400' },
    'prakash chaudhary': { age: 40, role: 'BOWLER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1g1_ngt_954nIBlX1NUr4JNQHu7yjGiHG&sz=w400' },
    'pranav shah': { age: 56, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1z4bTwil2JODrk7UIhCAjh4ZdJGyJBnRT&sz=w400' },
    'prashant patil': { age: 48, role: 'BOWLER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1tar0PxiiMLKsJ7jIB7h5j6h4fhg3Qdwp&sz=w400' },
    'pratham ashok thakkar': { age: 24, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1W1PM1_aYBQciEKyJCPpRAGmpJkvIH_6F&sz=w400' },
    'pratik shah': { age: 35, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1AuzXTP-0BD5gr9mL9lBV9s7EJBAGjGN6&sz=w400' },
    'priyank': { age: 34, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1Lf3L8UKHvzEaVSAutmOgQBuHxiqO0Xds&sz=w400' },
    'priyanksh shah': { age: 21, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1btP84numGAjaSzKWZSh7FLKFia61Unqh&sz=w400' },
    'purva shah': { age: 30, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1fp0FDkA8i1RlOryNHXjeqwyS4_8jJPEX&sz=w400' },
    'rahul shah': { age: 37, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1X4df-lTcCK-P0nUhhfID6Pw0wk6B7uHd&sz=w400' },
    'rajendra hasmukhlal shah': { age: 56, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1yxI_-IjQlH5PtTOgABw80qgdZM0d9Ykh&sz=w400' },
    'raju salvi': { age: 46, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1NNq4vC-1V7xUSNi4NkQyARmYSdT4_mdA&sz=w400' },
    'rakesh patel': { age: 41, role: 'BOWLER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1sK_XrCj3E66r_cGwhFoB7ZgLIgHv8Ugf&sz=w400' },
    'ravibhai zombalia': { age: 51, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1L4aGRiUNQLUCk_rA8Z6YCy0U_uPK80co&sz=w400' },
    'rishaab khandelwal': { age: 28, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=18g7Qh0VDvmL5thb2labmYMbUSoh3HlQH&sz=w400' },
    'rohan shah': { age: 37, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1WeIpx3WheeZnxD8bf807RnH1Mf6YbDOD&sz=w400' },
    'sagar shah': { age: 26, role: 'ALL-ROUNDER', hand: 'Left Handed', bowl: 'Left-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1GM8Rm7YW5XDSjj47qc4uVOCA65p-byOI&sz=w400' },
    'saiyam': { age: 28, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1jsM3Zm6Kv88UOgByEM7Pa5ysTFaPilaE&sz=w400' },
    'sambhav shah': { age: 41, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1yqmqmEUJMNqmWqp7_dOvNcP3TpIiRXo6&sz=w400' },
    'sanju chaudhary': { age: 38, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1u1a8-gcWzIzYkQgCrN6nyBUc3paeS935&sz=w400' },
    'saurin shah': { age: 38, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1t2InTRzrqKfDmjTr3trhBvBMmZw2vjfe&sz=w400' },
    'shailesh patel': { age: 40, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1OkfThA_Huool62hZ9v1UrKRct1zhMIUf&sz=w400' },
    'smit pethani': { age: 21, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1GA1BTPgp2R0vABhbeuOnv9Itz_dl7XFv&sz=w400' },
    'smit thakkar': { age: 27, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1Iz1pCM178zwc0lJ0ih0KpqnX8h0EHrrt&sz=w400' },
    'smit vora': { age: 24, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1KKNjNefjXPP42NQovNAndP2rW7et7r0F&sz=w400' },
    'sunny shah': { age: 40, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1omBC1ooZFZPwckJNMXbGMSfmLUKn-EJq&sz=w400' },
    'tatva shah': { age: 16, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1FHcOqN1Y7yqXYL4-tTk241pgnH6g3obW&sz=w400' },
    'vipul pethani': { age: 51, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1dFXF1oIZ4UvDIcZ8wr9e1zl1ec_wseZO&sz=w400' },
    'vir mujpura': { age: 23, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1DYVW-kK0hOwyYXoxvqCKhr2FYfAo9p8Q&sz=w400' },
    'viral patel': { age: 46, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1FvGqpLES4sSoIcsjVSwIfSgIYETtbB0l&sz=w400' },
    'vishal shah': { age: 40, role: 'BATSMAN', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1yG_ZDonL05MO6kBGPnwbymPO7-R1imWj&sz=w400' },
    'yatin popat': { age: 58, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1sE9FJ8DastPbGsm1mYTbBwQ0DYdrxOVh&sz=w400' },
    'yug sanghavi': { age: 20, role: 'ALL-ROUNDER', hand: 'Right Handed', bowl: 'Right-Arm Medium', photo: 'https://drive.google.com/thumbnail?id=1hXkvccJO610b7R4XACIBAzjxf0G9hmv1&sz=w400' }
  };
  function getPlayerProfile(name) {
    var key = String(name || "").trim().toLowerCase();
    return PLAYER_PROFILES[key] || null;
  }

  function getPlayerAvatarSvg(name) {
    var parts = String(name || "P").trim().split(/\s+/);
    var initials = ((parts[0] ? parts[0][0] : "P") + (parts[1] ? parts[1][0] : "")).toUpperCase();
    var hash = 0;
    for (var i = 0; i < String(name).length; i++) hash = (hash * 31 + String(name).charCodeAt(i)) % 360;
    var bg1 = "hsl(" + hash + ", 62%, 34%)";
    var bg2 = "hsl(" + ((hash + 35) % 360) + ", 68%, 22%)";
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="' + bg1 + '"/><stop offset="100%" stop-color="' + bg2 + '"/></linearGradient></defs>' +
      '<rect width="200" height="200" fill="url(#g)"/>' +
      '<circle cx="100" cy="76" r="34" fill="rgba(255,255,255,0.22)"/>' +
      '<path d="M40 185 C40 135 160 135 160 185" fill="rgba(255,255,255,0.18)"/>' +
      '<text x="100" y="92" text-anchor="middle" font-family="Arial,sans-serif" font-size="42" font-weight="800" fill="#ffffff">' + initials + '</text>' +
      '</svg>';
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
  }

  function getPlayerPhoto(playerOrName) {
    if (playerOrName && typeof playerOrName === "object") {
      if (playerOrName.photo) return playerOrName.photo;
      var prof = getPlayerProfile(playerOrName.name);
      if (prof && prof.photo) return prof.photo;
      return getPlayerAvatarSvg(playerOrName.name);
    }
    var p = getPlayerProfile(playerOrName);
    return (p && p.photo) ? p.photo : getPlayerAvatarSvg(playerOrName);
  }

  function makePlayers(teamPrefix, names) {
    return names.map(function (name, idx) {
      var prof = getPlayerProfile(name);
      return {
        id: teamPrefix + "_p" + (idx + 1),
        name: name,
        isCaptain: false,
        isWK: false,
        photo: prof ? prof.photo : "",
        age: prof ? prof.age : null,
        role: prof ? prof.role : "",
        handedness: prof ? prof.hand : "",
        bowlingStyle: prof ? prof.bowl : ""
      };
    });
  }

  /* ==========================================================================
     MALAD DIAMOND LEAGUE — 10 Teams · 100 Players (Exact PDF Squads & Logos)
     ========================================================================== */
  function createSeedState() {
    var teams = [
      {
        id: "t_crestora",
        name: "Crestora Jewels",
        code: "CRJ",
        color: "#1f2937",
        logo: "logos/team_01.png",
        group: "A",
        players: makePlayers("crj", [
          "Jay Sangani",
          "Ravibhai zombalia",
          "Nikhil shah",
          "Bhavin Ratadia",
          "Girish oza",
          "Nitin S Doshi",
          "Mukesh patel",
          "Darshit Sangani",
          "CHIRAG SHAH",
          "Harsh Shah"
        ])
      },
      {
        id: "t_premiere",
        name: "Premier Super Kings",
        code: "PSK",
        color: "#d97706",
        logo: "logos/team_02.png",
        group: "A",
        players: makePlayers("psk", [
          "Pratik Shah",
          "Jimi Shah",
          "Nitin patel",
          "Dhruvil doshi",
          "Akshay roliya",
          "Dehil shah",
          "Mokshesh Mujpura",
          "Raju Salvi",
          "Rajendra Hasmukhlal Shah",
          "DEVANG"
        ])
      },
      {
        id: "t_hktitans",
        name: "HK Titans",
        code: "HKT",
        color: "#0f294a",
        logo: "logos/team_03.png",
        group: "A",
        players: makePlayers("hkt", [
          "KARAN VASTUPAL MANIYAR",
          "Bhavya Shah",
          "Deep doshi",
          "Priyanksh shah",
          "Jeet Sanghavi",
          "Hardik Sheth",
          "Kenil",
          "Anand Thakkar",
          "Sambhav shah",
          "Manish Matler"
        ])
      },
      {
        id: "t_laxmi",
        name: "Laxmi Jewels Stars",
        code: "LJS",
        color: "#155e4c",
        logo: "logos/team_04.png",
        group: "A",
        players: makePlayers("ljs", [
          "Heth",
          "Divya fofani",
          "Rishaab Khandelwal",
          "Mohit doshi",
          "Nirved",
          "Harshil",
          "Amit shah",
          "Hemal Rathod",
          "Meet Sanghavi",
          "Jash Fofani"
        ])
      },
      {
        id: "t_chaudhary",
        name: "Chaudhary Brother",
        code: "CHB",
        color: "#1d4ed8",
        logo: "logos/team_05.png",
        group: "A",
        players: makePlayers("chb", [
          "Sanju Chaudhary",
          "Smit pethani",
          "Priyank",
          "Gaurav shah",
          "Saiyam",
          "Mukesh A Chaudhary",
          "Mann Chaudhary",
          "Prakash Chaudhary",
          "Viral Patel",
          "Shailesh patel"
        ])
      },
      {
        id: "t_prerna",
        name: "Prerna Warriors",
        code: "PRW",
        color: "#334155",
        logo: "logos/team_06.png",
        group: "B",
        players: makePlayers("prw", [
          "Ruchit Shah",
          "Jainam Shah",
          "Kevin Sanghavi",
          "Aarya Sangani",
          "Rakesh patel",
          "Abhishek unjha",
          "Mahendra jain",
          "Prashant patil",
          "Pranav shah",
          "Vir mujpura"
        ])
      },
      {
        id: "t_vnd",
        name: "VND Brothers",
        code: "VND",
        color: "#7f1d1d",
        logo: "logos/team_07.png",
        group: "B",
        players: makePlayers("vnd", [
          "Malav Pethani",
          "Jitubhai Chaudhary",
          "Sanjay Thakkar",
          "Pratham Ashok Thakkar",
          "Nikesh shah",
          "Rahul shah",
          "Vipul pethani",
          "Amit rathod",
          "Nirav Shah",
          "Smit Thakkar"
        ])
      },
      {
        id: "t_nishka",
        name: "Nishka Jewels",
        code: "NSK",
        color: "#9f6b53",
        logo: "logos/team_08.png",
        group: "B",
        players: makePlayers("nsk", [
          "Nirav shah",
          "Sunny shah",
          "Kushal Shah",
          "Darshan shah",
          "Bhavik Sheth",
          "Smit vora",
          "Tatva shah",
          "Bhavin M Shah",
          "Saurin shah",
          "Jigar mehta"
        ])
      },
      {
        id: "t_sanghvi",
        name: "Sanghvi Brothers",
        code: "SGB",
        color: "#b45309",
        logo: "logos/team_09.png",
        group: "B",
        players: makePlayers("sgb", [
          "Karan sanghavi",
          "Paraskumar rolia",
          "Kayvann rolia",
          "Rohan shah",
          "Jigar",
          "Purva shah",
          "Kumar Patel",
          "AMIT SANGHAVI",
          "Vishal shah",
          "Hetal parekh"
        ])
      },
      {
        id: "t_jj",
        name: "JJ Brothers",
        code: "JJB",
        color: "#3f3f46",
        logo: "logos/team_10.png",
        group: "B",
        players: makePlayers("jjb", [
          "Moksh Rajesh shah",
          "Ankit Patrl",
          "Parva roliya",
          "KAVAN MODI",
          "Dikshit",
          "Jeet Fofani",
          "Sagar shah",
          "JAS ABHAY FOFANI",
          "Yatin popat",
          "Brijesh Shah"
        ])
      }
    ];

    var matches = [
      {
        id: "m_1", matchNo: 1, stage: "Group A", venue: "Ground 1",
        scheduledTime: "Ready to Start", overs: 6,
        team1Id: "t_crestora", team2Id: "t_premiere",
        status: "upcoming", countsForTable: true,
        tossWinnerId: null, tossDecision: "bat",
        currentInningsIndex: 0, innings: [],
        winnerTeamId: null, resultType: null, resultText: ""
      },
      {
        id: "m_2", matchNo: 2, stage: "Group B", venue: "Ground 2",
        scheduledTime: "Ready to Start", overs: 6,
        team1Id: "t_prerna", team2Id: "t_vnd",
        status: "upcoming", countsForTable: true,
        tossWinnerId: null, tossDecision: "bat",
        currentInningsIndex: 0, innings: [],
        winnerTeamId: null, resultType: null, resultText: ""
      }
    ];

    return {
      id: "tr_mdl",
      version: 3,
      updatedAt: Date.now(),
      tournament: {
        name: "Malad Diamond League",
        subtitle: "10 Teams · 100 Players · Group A & Group B",
        defaultOvers: 6,
        pointsPerWin: 2,
        groupAName: "GROUP A",
        groupBName: "GROUP B"
      },
      teams: teams,
      matches: matches
    };
  }

  function createEmptyState(name, opts) {
    var o = opts || {};
    return {
      id: o.id || uid("tr"),
      version: 3,
      updatedAt: Date.now(),
      tournament: {
        name: name || "New Cricket Tournament",
        subtitle: o.subtitle || "Group A & Group B",
        defaultOvers: Number(o.defaultOvers) || 6,
        pointsPerWin: Number(o.pointsPerWin) || 2,
        groupAName: o.groupAName || "GROUP A",
        groupBName: o.groupBName || "GROUP B"
      },
      teams: Array.isArray(o.teams) ? o.teams : [],
      matches: Array.isArray(o.matches) ? o.matches : []
    };
  }

  function cloneTeamsForTournament(teams) {
    return JSON.parse(JSON.stringify(teams || []));
  }

  function createMultiSeedStore() {
    var first = createSeedState();
    return {
      version: 3,
      updatedAt: Date.now(),
      activeTournamentId: first.id,
      tournaments: [first]
    };
  }

  function normalizeStore(raw) {
    if (!raw || typeof raw !== "object") return createMultiSeedStore();
    if (Array.isArray(raw.tournaments) && raw.tournaments.length > 0) {
      var list = raw.tournaments.map(function (tr, idx) {
        return {
          id: tr.id || ("tr_" + (idx + 1)),
          version: 3,
          updatedAt: tr.updatedAt || raw.updatedAt || Date.now(),
          tournament: Object.assign({
            name: "Tournament " + (idx + 1),
            subtitle: "Group A & Group B",
            defaultOvers: 6,
            pointsPerWin: 2,
            groupAName: "GROUP A",
            groupBName: "GROUP B"
          }, tr.tournament || {}),
          teams: Array.isArray(tr.teams) ? tr.teams : [],
          matches: Array.isArray(tr.matches) ? tr.matches : []
        };
      });
      return {
        version: 3,
        updatedAt: raw.updatedAt || Date.now(),
        activeTournamentId: raw.activeTournamentId || list[0].id,
        tournaments: list
      };
    }
    if (raw.tournament && Array.isArray(raw.teams) && Array.isArray(raw.matches)) {
      var single = Object.assign({ id: raw.id || "tr_mdl", version: 3 }, raw);
      return {
        version: 3,
        updatedAt: raw.updatedAt || Date.now(),
        activeTournamentId: single.id,
        tournaments: [single]
      };
    }
    return createMultiSeedStore();
  }

  /* ---------- AI Match Awards (MOTM, Best Batsman, Best Bowler, Best Fielder) ---------- */
  function computeMatchAwards(match, state) {
    if (!match || !match.innings || !match.innings.length) return null;

    var playerStats = {};
    var totalMatchRuns = 0;
    var totalMatchBalls = 0;

    function ensureRec(team, pid) {
      if (!pid) return null;
      if (!playerStats[pid]) {
        var p = getPlayer(team, pid);
        playerStats[pid] = {
          id: pid,
          name: p ? p.name : "Unknown",
          isCaptain: !!(p && p.isCaptain),
          isWK: !!(p && p.isWK),
          teamId: team ? team.id : "",
          teamName: team ? team.name : "",
          teamCode: team ? team.code : "",
          teamColor: team ? team.color : "#009270",
          teamLogo: team ? (team.logo || "") : "",
          runs: 0, balls: 0, fours: 0, sixes: 0, notOut: false, didBat: false,
          wickets: 0, legalBalls: 0, runsConceded: 0, maidens: 0, didBowl: false,
          catches: 0, runOuts: 0, stumpings: 0, dismissals: 0,
          impactScore: 0, reasonParts: []
        };
      }
      return playerStats[pid];
    }

    match.innings.forEach(function (inn) {
      if (!inn) return;
      var sc = computeInnings(inn, state);
      totalMatchRuns += sc.runs;
      totalMatchBalls += sc.legalBalls;

      sc.batters.forEach(function (b) {
        var rec = ensureRec(sc.batTeam, b.id);
        if (!rec) return;
        rec.didBat = true;
        rec.runs += b.runs;
        rec.balls += b.balls;
        rec.fours += b.fours;
        rec.sixes += b.sixes;
        rec.notOut = !b.isOut;
      });

      sc.bowlers.forEach(function (bw) {
        var rec = ensureRec(sc.bowlTeam, bw.id);
        if (!rec) return;
        rec.didBowl = true;
        rec.wickets += bw.wickets;
        rec.legalBalls += bw.legalBalls;
        rec.runsConceded += bw.runs;
        rec.maidens += bw.maidens;
      });

      (inn.balls || []).forEach(function (ball) {
        if (!ball.wicket) return;
        var w = ball.wicket;
        if (w.type === "caught" && w.fielderId) {
          var fc = ensureRec(sc.bowlTeam, w.fielderId);
          if (fc) { fc.catches += 1; fc.dismissals += 1; }
        } else if (w.type === "caughtandbowled" && ball.bowlerId) {
          var fcb = ensureRec(sc.bowlTeam, ball.bowlerId);
          if (fcb) { fcb.catches += 1; fcb.dismissals += 1; }
        } else if (w.type === "stumped" && w.fielderId) {
          var fs = ensureRec(sc.bowlTeam, w.fielderId);
          if (fs) { fs.stumpings += 1; fs.dismissals += 1; }
        } else if (w.type === "runout") {
          if (w.fielderId) {
            var fr1 = ensureRec(sc.bowlTeam, w.fielderId);
            if (fr1) { fr1.runOuts += 1; fr1.dismissals += 1; }
          }
          if (w.assistFielderId && w.assistFielderId !== w.fielderId) {
            var fr2 = ensureRec(sc.bowlTeam, w.assistFielderId);
            if (fr2) { fr2.runOuts += 1; fr2.dismissals += 1; }
          }
        }
      });
    });

    var matchAvgRR = totalMatchBalls > 0 ? (totalMatchRuns / (totalMatchBalls / 6)) : 7.5;
    var list = Object.keys(playerStats).map(function (id) {
      var r = playerStats[id];
      r.strikeRate = r.balls > 0 ? (r.runs / r.balls) * 100 : 0;
      r.oversText = formatOvers(r.legalBalls);
      r.economy = r.legalBalls > 0 ? (r.runsConceded / (r.legalBalls / 6)) : 0;

      // AI-weighted Match Impact Score
      var batImpact = 0;
      if (r.didBat) {
        batImpact = (r.runs * 1.25) + (r.fours * 1.5) + (r.sixes * 3.0);
        if (r.balls >= 6 && r.strikeRate >= 160) batImpact += 10;
        else if (r.balls >= 6 && r.strikeRate >= 130) batImpact += 5;
        if (r.runs >= 25) batImpact += 8;
        if (r.runs >= 50) batImpact += 15;
        if (r.notOut && r.runs >= 15) batImpact += 4;
      }

      var bowlImpact = 0;
      if (r.didBowl) {
        bowlImpact = (r.wickets * 22) + (r.maidens * 6);
        if (r.legalBalls >= 6) {
          var ecoBonus = (matchAvgRR - r.economy) * 2.5;
          bowlImpact += Math.max(-8, Math.min(18, ecoBonus));
        }
        if (r.wickets >= 3) bowlImpact += 12;
      }

      var fieldImpact = (r.catches * 8) + (r.runOuts * 10) + (r.stumpings * 9);
      var totalImpact = batImpact + bowlImpact + fieldImpact;
      if (match.winnerTeamId && r.teamId === match.winnerTeamId && totalImpact > 0) {
        totalImpact = totalImpact * 1.12 + 4;
      }
      r.impactScore = Math.round(totalImpact * 10) / 10;

      var parts = [];
      if (r.didBat && (r.runs > 0 || r.balls > 0)) {
        parts.push(r.runs + (r.notOut ? "*" : "") + "(" + r.balls + ")");
      }
      if (r.didBowl && r.legalBalls > 0) {
        parts.push(r.wickets + "/" + r.runsConceded + " (" + r.oversText + " ov)");
      }
      if (r.dismissals > 0) {
        var fParts = [];
        if (r.catches) fParts.push(r.catches + "C");
        if (r.runOuts) fParts.push(r.runOuts + "RO");
        if (r.stumpings) fParts.push(r.stumpings + "ST");
        parts.push(fParts.join(" "));
      }
      r.summaryLine = parts.join(" · ");
      return r;
    });

    if (!list.length) return null;

    var motm = list.slice().sort(function (a, b) {
      return (b.impactScore - a.impactScore) || (b.runs - a.runs) || (b.wickets - a.wickets);
    })[0];

    var batters = list.filter(function (r) { return r.didBat; }).sort(function (a, b) {
      return (b.runs - a.runs) || (b.strikeRate - a.strikeRate) || (a.balls - b.balls);
    });
    var bestBatsman = batters.length ? batters[0] : null;

    var bowlers = list.filter(function (r) { return r.didBowl && r.legalBalls > 0; }).sort(function (a, b) {
      return (b.wickets - a.wickets) || (a.economy - b.economy) || (a.runsConceded - b.runsConceded) || (b.legalBalls - a.legalBalls);
    });
    var bestBowler = bowlers.length ? bowlers[0] : null;

    var fielders = list.filter(function (r) { return r.dismissals > 0; }).sort(function (a, b) {
      return (b.dismissals - a.dismissals) || (b.catches - a.catches) || (b.runOuts - a.runOuts);
    });
    var bestFielder = fielders.length ? fielders[0] : null;

    return {
      motm: motm,
      bestBatsman: bestBatsman,
      bestBowler: bestBowler,
      bestFielder: bestFielder,
      allPlayers: list
    };
  }

  function getGroupNames(state) {
    var t = (state && state.tournament) || {};
    return {
      A: (t.groupAName && String(t.groupAName).trim()) || "GROUP A",
      B: (t.groupBName && String(t.groupBName).trim()) || "GROUP B"
    };
  }

  window.CricEngine = {
    uid: uid,
    getGroupNames: getGroupNames,
    getPlayerProfile: getPlayerProfile,
    getPlayerAvatarSvg: getPlayerAvatarSvg,
    getPlayerPhoto: getPlayerPhoto,
    isPowerBallDelivery: isPowerBallDelivery,
    formatOvers: formatOvers,
    formatBallNumber: formatBallNumber,
    isLegalDelivery: isLegalDelivery,
    ballTotalRuns: ballTotalRuns,
    ballBowlerRuns: ballBowlerRuns,
    isBowlerWicket: isBowlerWicket,
    ballBadgeLabel: ballBadgeLabel,
    ballBadgeClass: ballBadgeClass,
    getTeam: getTeam,
    getPlayer: getPlayer,
    getPlayerDisplay: getPlayerDisplay,
    formatDismissal: formatDismissal,
    generateCommentary: generateCommentary,
    computeInnings: computeInnings,
    maxWicketsForTeam: maxWicketsForTeam,
    getMatchStatusText: getMatchStatusText,
    computeLeaderboard: computeLeaderboard,
    computePointsTable: computePointsTable,
    isPlayoffMatch: isPlayoffMatch,
    computeMatchAwards: computeMatchAwards,
    formatNRR: formatNRR,
    createSeedState: createSeedState,
    createEmptyState: createEmptyState,
    cloneTeamsForTournament: cloneTeamsForTournament,
    createMultiSeedStore: createMultiSeedStore,
    normalizeStore: normalizeStore
  };
})();
