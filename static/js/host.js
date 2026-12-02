/**
 * Part 1: Live Session Host Screen — Pastel Edition
 * - PIN + QR Code + Cheerful Lobby & Question BGM
 * - Auto-displays Ranking immediately on Reveal screen (no extra button click needed!)
 * - 3D Pastel Podium + Confetti + Victory Fanfare
 */
(function (global) {
  "use strict";

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const HostScreen = {
    pin: null,
    state: null,
    sse: null,
    container: null,
    serverBaseUrl: window.location.origin,
    localTimerId: null,
    displayRemaining: 0,
    lastPlayerCount: 0,
    lastStateName: null,

    async start(container, quizId) {
      this.cleanup();
      this.container = container;
      try {
        try {
          const info = await App.api("/api/server-info");
          if (info && info.base_url && !info.lan_ip.startsWith("127.")) {
            this.serverBaseUrl = info.base_url;
          } else {
            this.serverBaseUrl = window.location.origin;
          }
        } catch (_) {
          this.serverBaseUrl = window.location.origin;
        }

        const sess = await App.api("/api/sessions", {
          method: "POST",
          body: JSON.stringify({ quiz_id: quizId }),
        });
        this.pin = sess.pin;
        this.state = sess;
        this.lastPlayerCount = 0;
        this.lastStateName = sess.state;

        // Start cheerful Lobby BGM
        QuizAudio.startBGM("lobby");

        this.connectSSE();
        this.render();
      } catch (err) {
        App.toast(err.message, "error");
        App.navigate("library");
      }
    },

    connectSSE() {
      if (this.sse) this.sse.close();
      const es = new EventSource(`/api/sessions/${this.pin}/events?role=host`);
      es.addEventListener("state", (ev) => {
        try {
          const nextState = JSON.parse(ev.data);
          this.onStateUpdate(nextState);
        } catch (_) {}
      });
      this.sse = es;
    },

    onStateUpdate(nextState) {
      const prev = this.lastStateName;
      const prevPlayers = this.lastPlayerCount;

      this.state = nextState;
      this.lastStateName = nextState.state;
      this.lastPlayerCount = nextState.player_count || 0;

      if (nextState.state === "lobby") {
        if (this.lastPlayerCount > prevPlayers) QuizAudio.join();
        if (prev !== "lobby") QuizAudio.startBGM("lobby");
      } else if (nextState.state === "slide") {
        if (prev !== "slide") QuizAudio.stopBGM();
      } else if (nextState.state === "question") {
        if (prev !== "question") QuizAudio.startBGM("question");
      } else if (nextState.state === "reveal") {
        if (prev !== "reveal") {
          QuizAudio.stopBGM();
          QuizAudio.reveal();
        }
      } else if (nextState.state === "podium") {
        if (prev !== "podium") {
          QuizAudio.fanfare();
          QuizConfetti.start(8000);
        }
      }

      if (nextState.state === "question") {
        this.syncCountdown(nextState.remaining_time);
      } else {
        this.stopCountdown();
      }
      this.render();
    },

    syncCountdown(rem) {
      this.displayRemaining = Math.ceil(rem);
      this.stopCountdown();
      const started = performance.now();
      const initial = rem;
      this.localTimerId = setInterval(() => {
        const elapsed = (performance.now() - started) / 1000;
        const left = Math.max(0, Math.ceil(initial - elapsed));
        if (left !== this.displayRemaining) {
          this.displayRemaining = left;
          const el = document.getElementById("host-timer-num");
          const ring = document.getElementById("host-timer-ring");
          if (el) el.textContent = left;
          if (ring) ring.classList.toggle("urgent", left <= 5 && left > 0);
          if (left > 0 && left <= 5) QuizAudio.tick();
          if (left === 0) QuizAudio.timeUp();
        }
      }, 150);
    },

    stopCountdown() {
      if (this.localTimerId) {
        clearInterval(this.localTimerId);
        this.localTimerId = null;
      }
    },

    async sendControl(action) {
      try {
        await App.api(`/api/sessions/${this.pin}/control`, {
          method: "POST",
          body: JSON.stringify({ action }),
        });
      } catch (err) {
        App.toast(err.message, "error");
      }
    },

    cleanup() {
      this.stopCountdown();
      QuizAudio.stopBGM();
      QuizConfetti.stop();
      if (this.sse) {
        this.sse.close();
        this.sse = null;
      }
    },

    exitToLibrary() {
      this.cleanup();
      App.navigate("library");
    },

    openReport() {
      const rid = this.state?.report_id;
      this.cleanup();
      if (rid) {
        App.navigate("report-detail", { reportId: rid });
      } else {
        App.navigate("reports");
      }
    },

    renderRankingRows(lb) {
      if (!lb || !lb.length) {
        return `<div style="text-align:center;padding:24px;color:#6e648a;font-size:14px;">ยังไม่มีผู้เล่นในห้อง</div>`;
      }
      return lb
        .slice(0, 8)
        .map(
          (p, idx) => `
          <div class="lb-row ${idx === 0 ? "rank-1" : ""}" style="animation-delay:${idx * 0.05}s">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <div style="font-size:20px;font-weight:900;width:32px;text-align:center;flex-shrink:0;">
                ${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${p.rank}`}
              </div>
              <div style="width:36px;height:36px;border-radius:50%;background:${escapeHtml(p.badge_color)};display:grid;place-items:center;font-size:19px;color:#fff;flex-shrink:0;">
                ${escapeHtml(p.avatar)}
              </div>
              <div style="min-width:0;">
                <div style="font-size:15.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</div>
                <div style="font-size:12px;color:#6e648a;">
                  แม่นยำ ${p.accuracy}%
                  ${p.streak >= 2 ? `<span style="margin-left:5px;background:#fff7ed;color:#ea580c;padding:1px 7px;border-radius:99px;font-weight:700;">🔥 ${p.streak}</span>` : ""}
                </div>
              </div>
            </div>
            <div style="text-align:right;flex-shrink:0;">
              <div style="font-size:19px;font-weight:900;color:#5c469c;">${p.score.toLocaleString()}</div>
              ${p.last_points > 0 ? `<div style="font-size:12px;font-weight:700;color:#16a34a;">+${p.last_points.toLocaleString()}</div>` : `<div style="font-size:11.5px;color:#94a3b8;">+0</div>`}
            </div>
          </div>`
        )
        .join("");
    },

    render() {
      if (!this.container || !this.state) return;
      const s = this.state;
      const muted = QuizAudio.isMuted();
      const bgmOn = QuizAudio.isBgmEnabled();
      const joinUrl = `${this.serverBaseUrl}/play?pin=${s.pin}`;

      let bodyHtml = "";

      // ---------------- LOBBY ----------------
      if (s.state === "lobby") {
        const qrSvg = QuizQR.renderSVG(joinUrl, 188);
        bodyHtml = `
          <div class="lobby-grid">
            <div class="lobby-join-banner">
              <div>
                <div style="font-size:14px;font-weight:700;color:#6e648a;text-transform:uppercase;letter-spacing:1px;">
                  เข้าเล่นบนมือถือหรือเบราว์เซอร์ที่:
                </div>
                <div style="font-size:20px;font-weight:700;color:#5c469c;margin:4px 0 12px;word-break:break-all;">
                  ${escapeHtml(this.serverBaseUrl)}/play
                </div>
                <div style="font-size:14px;font-weight:600;color:#6e648a;">Game PIN:</div>
                <div class="pin-giant">${s.pin.slice(0, 3)} ${s.pin.slice(3)}</div>
                <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap;">
                  <button class="btn btn-outline btn-sm" id="btn-copy-join">📋 คัดลอกลิงก์เข้าเล่น</button>
                  <a class="btn btn-blue btn-sm" href="/play?pin=${s.pin}" target="_blank" rel="noopener">📱 เปิดแท็บผู้เล่นทดสอบ</a>
                </div>
              </div>

              <div class="qr-frame">
                ${qrSvg}
                <div style="font-size:12px;font-weight:700;color:#5c469c;margin-top:4px;">📲 สแกน QR Code เพื่อเข้าเล่นทันที</div>
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:14px;">
              <div style="font-size:22px;font-weight:800;color:#5c469c;">
                👥 ผู้เข้าแข่งขันในห้อง: <span style="background:#fff;padding:4px 14px;border-radius:99px;color:#8b72e8;box-shadow:var(--shadow-sm);">${s.player_count} คน</span>
              </div>
              <button class="btn btn-green btn-lg" id="btn-host-start" ${s.total_questions === 0 ? "disabled" : ""}>
                🚀 เริ่มเกมเลย! (${s.total_questions} ข้อ)
              </button>
            </div>

            <div class="players-roster">
              ${
                (s.players || []).length
                  ? s.players
                      .map(
                        (p) => `
                    <div class="player-pill" style="background:${escapeHtml(p.badge_color)}">
                      <span style="font-size:24px;">${escapeHtml(p.avatar)}</span>
                      <span>${escapeHtml(p.name)}</span>
                    </div>`
                      )
                      .join("")
                  : `<div style="padding:36px;text-align:center;color:#5c469c;font-size:17px;background:rgba(255,255,255,0.65);border-radius:18px;width:100%;">
                      🎵 กำลังรอผู้เรียนสแกน QR Code หรือกรอก PIN <strong>${s.pin}</strong> เพื่อเข้าร่วม...
                    </div>`
              }
            </div>
          </div>`;
      }

      // ---------------- PDF CONTENT SLIDE ----------------
      else if (s.state === "slide") {
        const q = s.question;
        const isFirst = s.current_index <= 0;
        const isLast = s.current_index >= s.total_questions - 1;
        bodyHtml = `
          <div class="host-question-wrap" style="max-width:1320px;">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
              <div style="display:flex;align-items:center;gap:10px;">
                <span style="background:rgba(255,255,255,0.92);color:#5c469c;padding:6px 16px;border-radius:99px;font-weight:800;box-shadow:var(--shadow-sm);">
                  📄 สไลด์ ${q.index + 1} / ${q.total}
                </span>
                ${q.slide_title ? `<span style="font-weight:700;color:#4c3e73;font-size:15px;">${escapeHtml(q.slide_title)}</span>` : ""}
              </div>

              <div style="display:flex;gap:10px;">
                ${!isFirst ? `<button class="btn btn-outline" id="btn-host-prev">⬅️ หน้าก่อนหน้า</button>` : ""}
                <button class="btn btn-green btn-lg" id="btn-host-next">
                  ${isLast ? "🏆 ประกาศผลผู้ชนะ 3 อันดับแรก" : "➡️ ถัดไป"}
                </button>
              </div>
            </div>

            <div style="flex:1;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.92);border:2px solid #fff;border-radius:22px;padding:16px;box-shadow:var(--shadow-lg);">
              <img src="${escapeHtml(q.pdf_image)}" alt="PDF Presentation Slide" style="max-width:100%;max-height:74vh;border-radius:12px;object-fit:contain;display:block;" />
            </div>
          </div>`;
      }

      // ---------------- QUESTION & REVEAL (WITH AUTO-RANKING!) ----------------
      else if (s.state === "question" || s.state === "reveal") {
        const q = s.question;
        const isReveal = s.state === "reveal";
        const sum = s.question_summary;
        const lb = s.leaderboard || [];
        const isLast = s.current_index >= s.total_questions - 1;
        const ptsBadge =
          q.points_mode === "double"
            ? '<span style="background:#ffb84d;color:#fff;padding:4px 12px;border-radius:99px;font-size:12.5px;font-weight:800;">⚡ 2x คะแนน</span>'
            : q.points_mode === "none"
            ? '<span style="background:#94a3b8;color:#fff;padding:4px 12px;border-radius:99px;font-size:12.5px;font-weight:700;">ไม่มีคะแนน</span>'
            : "";

        let chartHtml = "";
        if (isReveal && sum) {
          if (q.type === "short_answer") {
            chartHtml = `
              <div style="background:rgba(255,255,255,0.9);border:2px solid #fff;border-radius:20px;padding:20px;text-align:center;box-shadow:var(--shadow-sm);">
                <div style="font-size:14px;color:#6e648a;margin-bottom:6px;">เฉลยคำตอบที่ถูกต้อง (Short Answer):</div>
                <div style="font-size:26px;font-weight:800;color:#16a34a;">✅ ${escapeHtml((q.accepted_answers || []).join(" / "))}</div>
                <div style="margin-top:8px;font-size:15px;color:#5c469c;">
                  ตอบถูก <strong>${sum.correct_count}/${sum.total_players} คน (${sum.accuracy}%)</strong>
                </div>
              </div>`;
          } else {
            const maxCnt = Math.max(1, ...(sum.option_counts || [0]));
            chartHtml = `
              <div class="reveal-chart">
                ${q.options
                  .map((opt, oi) => {
                    const cnt = (sum.option_counts || [])[oi] || 0;
                    const pct = cnt === 0 ? 18 : Math.max(24, Math.round((cnt / maxCnt) * 100));
                    const meta = OPTION_META[oi] || OPTION_META[0];
                    return `
                    <div class="chart-col">
                      <div style="font-size:15px;font-weight:800;color:#16a34a;margin-bottom:4px;">${opt.is_correct ? "✔️" : "&nbsp;"}</div>
                      <div class="chart-bar" style="height:${pct}%;background:${meta.color};opacity:${opt.is_correct ? 1 : 0.45};">
                        ${cnt}
                      </div>
                      <div style="margin-top:6px;font-weight:800;font-size:16px;color:${meta.color};">${meta.shape}</div>
                    </div>`;
                  })
                  .join("")}
              </div>`;
          }
        }

        const optionsGridHtml =
          q.type !== "short_answer"
            ? `
            <div class="host-options-grid">
              ${q.options
                .map((opt, oi) => {
                  const meta = OPTION_META[oi] || OPTION_META[0];
                  const cls = isReveal ? (opt.is_correct ? "correct-highlight" : "dimmed") : "";
                  return `
                  <div class="host-opt-card ${cls}" style="background:${meta.color}">
                    <span style="font-size:26px;flex-shrink:0;">${meta.shape}</span>
                    <span style="flex:1;">${escapeHtml(opt.text || "-")}</span>
                    ${isReveal && opt.is_correct ? '<span style="font-size:26px;">✔️</span>' : ""}
                  </div>`;
                })
                .join("")}
            </div>`
            : "";

        bodyHtml = `
          <div class="host-question-wrap">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
              <div style="display:flex;align-items:center;gap:10px;">
                <span style="background:rgba(255,255,255,0.9);color:#5c469c;padding:5px 14px;border-radius:99px;font-weight:800;box-shadow:var(--shadow-sm);">
                  ข้อที่ ${q.index + 1} / ${q.total}
                </span>
                ${ptsBadge}
                ${q.type === "multiple_answer" || q.answer_mode === "multiple" ? '<span style="background:#5ea8ff;color:#fff;padding:4px 12px;border-radius:99px;font-size:12.5px;font-weight:700;">เลือกได้หลายคำตอบ</span>' : ""}
              </div>

              <div style="display:flex;gap:10px;">
                ${
                  !isReveal
                    ? `<button class="btn btn-orange" id="btn-host-reveal">⏭️ เฉลยคำตอบทันที</button>`
                    : `<button class="btn btn-green btn-lg" id="btn-host-next">${isLast ? "🏆 ประกาศผลผู้ชนะ 3 อันดับแรก" : "➡️ คำถามข้อถัดไป"}</button>`
                }
              </div>
            </div>

            <div class="host-question-box">
              <p class="host-question-text">${escapeHtml(q.question || "(ไม่มีข้อความคำถาม)")}</p>
              ${
                q.clinical_info
                  ? `<div class="host-clinical-box"><strong>🩺 ข้อมูลทางคลินิก (Clinical Info):</strong>\n${escapeHtml(q.clinical_info)}</div>`
                  : ""
              }
            </div>

            ${
              !isReveal
                ? `
                <div class="host-mid-bar">
                  <div class="timer-ring ${this.displayRemaining <= 5 ? "urgent" : ""}" id="host-timer-ring">
                    <span id="host-timer-num">${this.displayRemaining}</span>
                  </div>
                  <div class="host-media-strip">
                    ${(q.media || [])
                      .map((m) =>
                        m.kind === "video"
                          ? `<video src="${escapeHtml(m.url)}" controls playsinline></video>`
                          : `<img src="${escapeHtml(m.url)}" alt="media" />`
                      )
                      .join("")}
                  </div>
                  <div class="answer-counter-box">
                    <div class="answer-counter-num">${s.answered_count} / ${s.player_count}</div>
                    <div style="font-size:13px;color:#6e648a;margin-top:4px;">ตอบแล้ว</div>
                  </div>
                </div>
                ${optionsGridHtml}`
                : `
                <!-- Reveal + Auto Ranking Side-by-Side (No click needed!) -->
                <div class="reveal-split-grid">
                  <div style="display:flex;flex-direction:column;gap:14px;">
                    ${chartHtml}
                    ${optionsGridHtml}
                  </div>
                  <div class="auto-ranking-panel">
                    <h3 class="auto-ranking-title">
                      <span>🏆 อันดับคะแนนล่าสุด (Ranking)</span>
                      <span style="font-size:12.5px;font-weight:700;background:#efeaff;color:#5c469c;padding:3px 10px;border-radius:99px;">
                        ถูก ${sum ? `${sum.accuracy}% (${sum.correct_count}/${sum.total_players})` : "-"}
                      </span>
                    </h3>
                    <div class="leaderboard-list">
                      ${this.renderRankingRows(lb)}
                    </div>
                  </div>
                </div>`
            }
          </div>`;
      }

      // ---------------- LEADERBOARD (Fallback if triggered directly) ----------------
      else if (s.state === "leaderboard") {
        const lb = s.leaderboard || [];
        const isLast = s.current_index >= s.total_questions - 1;
        bodyHtml = `
          <div class="host-question-wrap">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
              <h1 style="margin:0;font-size:28px;color:#5c469c;">🏆 อันดับคะแนนหลังจบข้อที่ ${s.current_index + 1}</h1>
              <button class="btn btn-green btn-lg" id="btn-host-next">
                ${isLast ? "🎉 ประกาศผลผู้ชนะ 3 อันดับแรก (3D Podium)" : "➡️ คำถามข้อถัดไป"}
              </button>
            </div>
            <div class="auto-ranking-panel" style="max-width:760px;width:100%;margin:8px auto 0;">
              <div class="leaderboard-list">
                ${this.renderRankingRows(lb)}
              </div>
            </div>
          </div>`;
      }

      // ---------------- 3D PODIUM ----------------
      else if (s.state === "podium") {
        const lb = s.leaderboard || [];
        const p1 = lb[0];
        const p2 = lb[1];
        const p3 = lb[2];

        const renderSlot = (player, place) => {
          if (!player) {
            return `<div class="podium-slot place-${place}"><div class="podium-block-3d"><div class="podium-medal">${place}</div></div></div>`;
          }
          return `
            <div class="podium-slot place-${place}">
              <div class="podium-winner-info">
                ${place === 1 ? '<div class="podium-crown">👑</div>' : ""}
                <div class="podium-avatar" style="background:${escapeHtml(player.badge_color)}">
                  ${escapeHtml(player.avatar)}
                </div>
                <div style="font-size:20px;font-weight:800;color:#2d234a;">${escapeHtml(player.name)}</div>
                <div style="font-size:17px;font-weight:800;color:#8b72e8;">${player.score.toLocaleString()} คะแนน</div>
                <div style="font-size:12.5px;color:#6e648a;">ถูก ${player.correct_count}/${s.total_questions} (${player.accuracy}%)</div>
              </div>
              <div class="podium-block-3d">
                <div class="podium-medal">${place === 1 ? "🥇" : place === 2 ? "🥈" : "🥉"}</div>
                <div style="font-size:15px;font-weight:800;margin-top:4px;">อันดับ ${place}</div>
              </div>
            </div>`;
        };

        bodyHtml = `
          <div class="podium-scene">
            <h1 class="podium-title">🏆 ประกาศผลผู้ชนะเลิศ 🏆</h1>
            <div class="podium-stage-3d">
              ${renderSlot(p2, 2)}
              ${renderSlot(p1, 1)}
              ${renderSlot(p3, 3)}
            </div>

            <div style="display:flex;gap:12px;margin-top:34px;flex-wrap:wrap;justify-content:center;">
              <button class="btn btn-orange btn-lg" id="btn-replay-confetti">🎉 ยิงพลุ & เสียง Fanfare อีกครั้ง</button>
              <button class="btn btn-green btn-lg" id="btn-view-full-report">📊 ดูรายงานผล & ส่งออก PDF / Excel</button>
              <button class="btn btn-outline btn-lg" id="btn-podium-library">📚 กลับหน้า Library</button>
            </div>
          </div>`;
      }

      this.container.innerHTML = `
        <div class="live-stage">
          <header class="live-topbar">
            <div class="live-pin-header">
              <span style="font-weight:800;font-size:18px;">🎮 ${escapeHtml(s.quiz_title)}</span>
              <span class="live-pin-chip">PIN: ${s.pin}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-outline btn-sm" id="btn-host-bgm" title="เปิด/ปิดเพลงประกอบสนุกๆ">
                ${bgmOn ? "🎵 เพลงประกอบ: เปิด" : "🎵 เพลงประกอบ: ปิด"}
              </button>
              <button class="btn btn-outline btn-sm" id="btn-host-mute">
                ${muted ? "🔇 ปิดเสียงทั้งหมด" : "🔊 เสียง: เปิด"}
              </button>
              ${
                s.state !== "lobby" && s.state !== "podium"
                  ? `<button class="btn btn-danger btn-sm" id="btn-host-finish">⏹️ จบเกม & สรุปผล</button>`
                  : ""
              }
              <button class="btn btn-outline btn-sm" id="btn-host-exit">
                ✕ ออกจากห้อง
              </button>
            </div>
          </header>
          ${bodyHtml}
        </div>
      `;

      this.bindEvents(joinUrl);
    },

    bindEvents(joinUrl) {
      const bgmBtn = document.getElementById("btn-host-bgm");
      if (bgmBtn) {
        bgmBtn.addEventListener("click", () => {
          QuizAudio.toggleBGM();
          this.render();
        });
      }
      const muteBtn = document.getElementById("btn-host-mute");
      if (muteBtn) {
        muteBtn.addEventListener("click", () => {
          QuizAudio.toggleMute();
          this.render();
        });
      }
      const exitBtn = document.getElementById("btn-host-exit");
      if (exitBtn) exitBtn.addEventListener("click", () => this.exitToLibrary());

      const finishBtn = document.getElementById("btn-host-finish");
      if (finishBtn) {
        finishBtn.addEventListener("click", () => {
          if (confirm("ต้องการจบเกมและบันทึกผลรายงานทันทีหรือไม่?")) {
            this.sendControl("finish");
          }
        });
      }

      const copyBtn = document.getElementById("btn-copy-join");
      if (copyBtn) {
        copyBtn.addEventListener("click", () => {
          navigator.clipboard?.writeText(joinUrl).then(() => {
            App.toast("คัดลอกลิงก์เข้าเล่นแล้ว: " + joinUrl, "success");
          });
        });
      }

      const startBtn = document.getElementById("btn-host-start");
      if (startBtn) startBtn.addEventListener("click", () => this.sendControl("start"));

      const revealBtn = document.getElementById("btn-host-reveal");
      if (revealBtn) revealBtn.addEventListener("click", () => this.sendControl("reveal"));

      const prevBtn = document.getElementById("btn-host-prev");
      if (prevBtn) prevBtn.addEventListener("click", () => this.sendControl("prev"));

      const nextBtn = document.getElementById("btn-host-next");
      if (nextBtn) nextBtn.addEventListener("click", () => this.sendControl("next"));

      const confBtn = document.getElementById("btn-replay-confetti");
      if (confBtn) {
        confBtn.addEventListener("click", () => {
          QuizAudio.fanfare();
          QuizConfetti.start(7000);
        });
      }
      const repBtn = document.getElementById("btn-view-full-report");
      if (repBtn) repBtn.addEventListener("click", () => this.openReport());
      const libBtn = document.getElementById("btn-podium-library");
      if (libBtn) libBtn.addEventListener("click", () => this.exitToLibrary());
    },
  };

  global.HostScreen = HostScreen;
})(window);
