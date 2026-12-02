/**
 * Part 2: Player Live Screen (/play) — Pastel Edition
 * - Join via 6-digit Game PIN (or QR Code), Pick Nickname + Avatar + Pastel Badge Color
 * - Question text / Clinical info / Media are hidden on player device (shown on Host screen only)
 * - Single choice: tap to submit immediately
 * - Multiple answer & Short answer: confirm submit button
 */
(function (global) {
  "use strict";

  const AVATARS = ["🩺", "🫀", "🦁", "👑", "🚀", "🧠", "💊", "🧬", "🦊", "🦄", "⚡", "🎯", "🏆", "🔬", "🐼", "🦉", "🐱", "🌟"];
  const BADGE_COLORS = [
    "#9d85f2",
    "#ff7b89",
    "#5ea8ff",
    "#4ec98b",
    "#ffb84d",
    "#f48fb1",
    "#4bc7c7",
    "#8e99f3",
  ];

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const PlayerScreen = {
    container: null,
    pin: "",
    name: "",
    avatar: "🩺",
    badgeColor: "#9d85f2",
    playerId: null,
    state: null,
    sse: null,
    errorMsg: "",
    selectedMulti: [],
    shortInput: "",
    localTimerId: null,
    displayRemaining: 0,
    lastQuestionIdx: -1,
    lastStateName: null,

    open(container, prefilledPin = "") {
      this.cleanup();
      this.container = container;
      this.pin = (prefilledPin || "").replace(/\D/g, "").slice(0, 6);
      this.playerId = null;
      this.state = null;
      this.errorMsg = "";
      this.selectedMulti = [];
      this.shortInput = "";
      this.lastQuestionIdx = -1;
      this.lastStateName = null;
      this.render();
    },

    cleanup() {
      if (this.localTimerId) {
        clearInterval(this.localTimerId);
        this.localTimerId = null;
      }
      QuizConfetti.stop();
      if (this.sse) {
        this.sse.close();
        this.sse = null;
      }
    },

    async joinRoom(ev) {
      if (ev) ev.preventDefault();
      this.errorMsg = "";
      const cleanPin = (this.pin || "").replace(/\D/g, "");
      if (cleanPin.length !== 6) {
        this.errorMsg = "กรุณากรอก Game PIN ตัวเลข 6 หลัก";
        this.render();
        return;
      }
      if (!this.name.trim()) {
        this.errorMsg = "กรุณาตั้งชื่อเล่นของคุณ";
        this.render();
        return;
      }

      try {
        const res = await App.api(`/api/sessions/${cleanPin}/join`, {
          method: "POST",
          body: JSON.stringify({
            name: this.name.trim(),
            avatar: this.avatar,
            badge_color: this.badgeColor,
          }),
        });
        this.pin = cleanPin;
        this.playerId = res.player.id;
        this.name = res.player.name;
        this.state = res.session;
        this.lastStateName = res.session.state;
        QuizAudio.join();
        this.connectSSE();
        this.render();
      } catch (err) {
        this.errorMsg = err.message;
        this.render();
      }
    },

    connectSSE() {
      if (this.sse) this.sse.close();
      const es = new EventSource(`/api/sessions/${this.pin}/events?role=player&player_id=${encodeURIComponent(this.playerId)}`);
      es.addEventListener("state", (ev) => {
        try {
          const next = JSON.parse(ev.data);
          this.onStateUpdate(next);
        } catch (_) {}
      });
      this.sse = es;
    },

    onStateUpdate(next) {
      const prevState = this.lastStateName;
      this.state = next;
      this.lastStateName = next.state;

      if (next.state === "question" && next.current_index !== this.lastQuestionIdx) {
        this.lastQuestionIdx = next.current_index;
        this.selectedMulti = [];
        this.shortInput = "";
      }

      if (prevState !== "reveal" && next.state === "reveal") {
        const myAns = next.me?.my_answer;
        if (myAns && myAns.is_correct) QuizAudio.correct();
        else QuizAudio.wrong();
      }

      if (prevState !== "podium" && next.state === "podium") {
        QuizAudio.fanfare();
        QuizConfetti.start(7000);
      }

      if (next.state === "question") {
        this.syncCountdown(next.remaining_time);
      } else if (this.localTimerId) {
        clearInterval(this.localTimerId);
        this.localTimerId = null;
      }
      this.render();
    },

    syncCountdown(rem) {
      this.displayRemaining = Math.ceil(rem);
      if (this.localTimerId) clearInterval(this.localTimerId);
      const started = performance.now();
      const initial = rem;
      this.localTimerId = setInterval(() => {
        const elapsed = (performance.now() - started) / 1000;
        const left = Math.max(0, Math.ceil(initial - elapsed));
        if (left !== this.displayRemaining) {
          this.displayRemaining = left;
          const el = document.getElementById("player-timer-badge");
          if (el) el.textContent = `⏱️ ${left}s`;
        }
      }, 200);
    },

    async submitAnswer(selectedIndices, answerText = "") {
      if (!this.playerId || !this.pin) return;
      try {
        const res = await App.api(`/api/sessions/${this.pin}/answer`, {
          method: "POST",
          body: JSON.stringify({
            player_id: this.playerId,
            selected_indices: selectedIndices,
            answer_text: answerText,
          }),
        });
        this.state = res.session;
        this.render();
      } catch (err) {
        App.toast(err.message, "warning");
      }
    },

    toggleMultiOption(idx) {
      const pos = this.selectedMulti.indexOf(idx);
      if (pos >= 0) this.selectedMulti.splice(pos, 1);
      else this.selectedMulti.push(idx);
      this.render();
    },

    render() {
      if (!this.container) return;

      // ---------- STEP 1: JOIN FORM (Enter PIN + Nickname + Avatar + Badge Color) ----------
      if (!this.playerId || !this.state) {
        this.container.innerHTML = `
          <div class="player-stage" style="padding:20px;">
            <div style="display:flex;justify-content:space-between;align-items:center;max-width:460px;width:100%;margin:0 auto 14px;">
              <span style="font-size:18px;font-weight:800;color:#1f6f6a;display:inline-flex;align-items:center;gap:8px;">
                <img src="/img/hatyai-logo.png" alt="" style="height:30px;width:auto;" />
                Emergency Hatyai Quiz
              </span>
              <button class="btn btn-outline btn-sm" id="btn-player-home">
                ← หน้าหลัก
              </button>
            </div>

            <form class="player-card" id="player-join-form">
              <div style="text-align:center;margin-bottom:18px;">
                <div class="player-pill" style="background:${this.badgeColor};margin:0 auto 10px;font-size:18px;">
                  <span style="font-size:26px;">${this.avatar}</span>
                  <span>${escapeHtml(this.name || "ชื่อเล่นของคุณ")}</span>
                </div>
                <div style="font-size:13px;color:#6e648a;">ตัวอย่างป้ายชื่อที่จะแสดงบนหน้าจอเกม</div>
              </div>

              ${this.errorMsg ? `<div class="error-box">⚠️ ${escapeHtml(this.errorMsg)}</div>` : ""}

              <div class="form-group">
                <label>🔢 Game PIN (ตัวเลข 6 หลักจากหน้าจอผู้สอน)</label>
                <input class="pin-input-huge" id="inp-player-pin" inputmode="numeric" maxlength="6" placeholder="000000" value="${escapeHtml(this.pin)}" required />
              </div>

              <div class="form-group">
                <label>👤 ชื่อเล่น (Nickname)</label>
                <input class="input" id="inp-player-name" maxlength="30" placeholder="เช่น นพ.ต้นกล้า, ฟ้าใส..." value="${escapeHtml(this.name)}" required />
              </div>

              <div class="form-group">
                <label>✨ เลือกสัญลักษณ์ประจำตัว (Avatar)</label>
                <div class="avatar-grid">
                  ${AVATARS.map(
                    (av) => `
                    <button type="button" class="avatar-choice ${av === this.avatar ? "active" : ""}" data-avatar="${av}">
                      ${av}
                    </button>`
                  ).join("")}
                </div>
              </div>

              <div class="form-group">
                <label>🎨 เลือกสีป้าย Badge ประจำตัว</label>
                <div class="color-dots">
                  ${BADGE_COLORS.map(
                    (col) => `
                    <button type="button" class="color-dot ${col === this.badgeColor ? "active" : ""}" data-color="${col}" style="background:${col};"></button>`
                  ).join("")}
                </div>
              </div>

              <button type="submit" class="btn btn-green btn-lg" style="width:100%;margin-top:8px;">
                🚀 เข้าห้องเกมเลย!
              </button>
            </form>
          </div>`;

        document.getElementById("btn-player-home").addEventListener("click", () => {
          this.cleanup();
          App.navigate("home");
        });
        document.getElementById("inp-player-pin").addEventListener("input", (e) => {
          this.pin = e.target.value.replace(/\D/g, "").slice(0, 6);
          e.target.value = this.pin;
        });
        document.getElementById("inp-player-name").addEventListener("input", (e) => {
          this.name = e.target.value;
          const preview = this.container.querySelector(".player-pill span:last-child");
          if (preview) preview.textContent = this.name || "ชื่อเล่นของคุณ";
        });
        document.querySelectorAll(".avatar-choice").forEach((btn) => {
          btn.addEventListener("click", () => {
            this.avatar = btn.dataset.avatar;
            this.render();
          });
        });
        document.querySelectorAll(".color-dot").forEach((btn) => {
          btn.addEventListener("click", () => {
            this.badgeColor = btn.dataset.color;
            this.render();
          });
        });
        document.getElementById("player-join-form").addEventListener("submit", (e) => this.joinRoom(e));
        return;
      }

      // ---------- STEP 2+: IN-GAME LIVE PLAYER VIEWS ----------
      const s = this.state;
      const me = s.me || { name: this.name, avatar: this.avatar, badge_color: this.badgeColor, score: 0, streak: 0, rank: "-" };
      let content = "";

      // LOBBY
      if (s.state === "lobby") {
        content = `
          <div style="margin:auto;text-align:center;padding:24px;max-width:460px;">
            <div style="background:rgba(255,255,255,0.88);border:2px solid #fff;border-radius:26px;padding:32px 24px;box-shadow:var(--shadow-lg);">
              <div style="font-size:64px;margin-bottom:10px;">${escapeHtml(me.avatar)}</div>
              <div class="player-pill" style="background:${escapeHtml(me.badge_color)};font-size:20px;margin-bottom:16px;">
                ${escapeHtml(me.name)}
              </div>
              <h1 style="margin:0 0 8px;font-size:26px;color:#5c469c;">คุณเข้าห้องสำเร็จแล้ว! 🎉</h1>
              <p style="color:#6e648a;font-size:15.5px;margin:0;">ดูชื่อของคุณบนหน้าจอหลัก แล้วรอผู้สอนกดเริ่มเกมสักครู่...</p>
              <div style="margin-top:18px;background:#f8f5ff;border:1.5px solid #e9e2f8;padding:12px 16px;border-radius:14px;font-size:14px;color:#4c3e73;">
                ควิซ: <strong>${escapeHtml(s.quiz_title)}</strong> (${s.total_questions} ข้อ) • ผู้เล่น ${s.player_count} คน
              </div>
            </div>
          </div>`;
      }

      // PDF CONTENT SLIDE (Presenter is lecturing)
      else if (s.state === "slide") {
        content = `
          <div style="margin:auto;text-align:center;padding:24px;max-width:460px;">
            <div style="background:rgba(255,255,255,0.92);border:2px solid #fff;border-radius:26px;padding:34px 24px;box-shadow:var(--shadow-lg);">
              <div style="font-size:62px;margin-bottom:8px;">👀📄</div>
              <h2 style="margin:0 0 8px;font-size:24px;color:#5c469c;">รับชมสไลด์บนหน้าจอหลัก</h2>
              <p style="color:#6e648a;font-size:15px;margin:0;">ผู้สอนกำลังนำเสนอเนื้อหา — เตรียมพร้อมตอบคำถามข้อถัดไปได้เลย!</p>
              <div style="margin-top:18px;background:#efeaff;color:#5c469c;padding:10px 16px;border-radius:14px;font-size:15px;font-weight:700;">
                คะแนนของคุณ: ${me.score.toLocaleString()} • อันดับ #${me.rank || "-"}
              </div>
            </div>
          </div>`;
      }

      // ACTIVE QUESTION — CHOICES ONLY (No Question Text, No Clinical Info, No Attached Media)
      else if (s.state === "question") {
        const q = s.question;
        if (me.has_answered) {
          content = `
            <div style="margin:auto;text-align:center;padding:24px;max-width:440px;">
              <div style="background:rgba(255,255,255,0.9);border:2px solid #fff;border-radius:26px;padding:34px 24px;box-shadow:var(--shadow-lg);">
                <div style="font-size:64px;margin-bottom:10px;">⏳</div>
                <h2 style="margin:0 0 8px;font-size:26px;color:#5c469c;">ส่งคำตอบเรียบร้อยแล้ว!</h2>
                <p style="color:#6e648a;font-size:15.5px;">รอผู้เข้าแข่งขันคนอื่นหรือรอหมดเวลา เพื่อดูเฉลยและอันดับบนหน้าจอ...</p>
                <div style="margin-top:16px;font-size:15px;font-weight:700;background:#efeaff;color:#5c469c;display:inline-block;padding:8px 18px;border-radius:99px;">
                  ตอบแล้ว ${s.answered_count} / ${s.player_count} คน
                </div>
              </div>
            </div>`;
        } else {
          const isMulti = q.type === "multiple_answer" || q.answer_mode === "multiple";
          const isShort = q.type === "short_answer";
          const modeHint = isShort
            ? "✍️ พิมพ์คำตอบแล้วกดปุ่มยืนยัน"
            : isMulti
            ? "☑️ เลือกได้หลายคำตอบ แล้วกดปุ่มยืนยัน"
            : "👆 กดเลือกคำตอบที่ถูกต้อง (ส่งคำตอบทันที)";

          content = `
            <div style="flex:1;display:flex;flex-direction:column;gap:14px;padding:16px;max-width:780px;width:100%;margin:0 auto;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <span style="background:rgba(255,255,255,0.88);color:#5c469c;padding:6px 14px;border-radius:99px;font-weight:800;font-size:14px;box-shadow:var(--shadow-sm);">
                  ข้อ ${q.index + 1} / ${q.total}
                </span>
                <span style="background:rgba(255,255,255,0.82);color:#4c3e73;padding:6px 14px;border-radius:99px;font-weight:600;font-size:13px;">
                  ${modeHint}
                </span>
                <span id="player-timer-badge" style="background:#ffe082;color:#5c469c;padding:6px 16px;border-radius:99px;font-weight:800;font-size:16px;box-shadow:var(--shadow-sm);">
                  ⏱️ ${this.displayRemaining}s
                </span>
              </div>

              ${
                isShort
                  ? `
                  <form id="player-short-form" style="margin:auto;width:100%;max-width:520px;background:rgba(255,255,255,0.94);border:2px solid #fff;border-radius:22px;padding:26px 22px;box-shadow:var(--shadow-lg);">
                    <label style="font-weight:800;font-size:17px;color:#5c469c;display:block;margin-bottom:10px;text-align:center;">
                      ✍️ พิมพ์คำตอบของคุณ
                    </label>
                    <input class="input" id="inp-player-short" style="font-size:20px;padding:16px;text-align:center;font-weight:600;" placeholder="พิมพ์คำตอบที่นี่..." value="${escapeHtml(this.shortInput)}" autocomplete="off" required />
                    <button type="submit" class="btn btn-green btn-lg" style="width:100%;margin-top:16px;font-size:18px;">
                      ✅ ยืนยันคำตอบ
                    </button>
                  </form>`
                  : `
                  <div class="player-answer-grid">
                    ${q.options
                      .map((opt, oi) => {
                        const meta = OPTION_META[oi] || OPTION_META[0];
                        const isSel = this.selectedMulti.includes(oi);
                        return `
                        <button type="button" class="player-ans-btn ${isSel ? "selected" : ""}" data-opt-idx="${oi}" style="background:${meta.color};">
                          <span style="font-size:32px;flex-shrink:0;">${meta.shape}</span>
                          <span style="flex:1;line-height:1.35;">${escapeHtml(opt.text || `ตัวเลือก ${oi + 1}`)}</span>
                          ${isMulti ? `<span style="font-size:24px;">${isSel ? "☑️" : "⬜"}</span>` : ""}
                        </button>`;
                      })
                      .join("")}
                  </div>
                  ${
                    isMulti
                      ? `<button type="button" class="btn btn-green btn-lg" id="btn-submit-multi" style="font-size:18px;padding:16px;" ${this.selectedMulti.length === 0 ? "disabled" : ""}>
                          ✅ ยืนยันคำตอบ (เลือกแล้ว ${this.selectedMulti.length} ข้อ)
                        </button>`
                      : ""
                  }`
              }
            </div>`;
        }
      }

      // REVEAL FEEDBACK
      else if (s.state === "reveal") {
        const myAns = me.my_answer;
        const ok = myAns && myAns.is_correct;
        content = `
          <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;background:${ok ? "linear-gradient(155deg,#b8f2d6,#7be0b0)" : "linear-gradient(155deg,#ffd0d8,#ff9eb0)"};">
            <div style="background:rgba(255,255,255,0.92);border-radius:26px;padding:30px 26px;max-width:460px;width:100%;box-shadow:var(--shadow-lg);">
              <div style="font-size:68px;margin-bottom:6px;">${ok ? "✅" : "❌"}</div>
              <h1 style="margin:0 0 8px;font-size:30px;color:${ok ? "#15803d" : "#be123c"};">${ok ? "ถูกต้อง! เยี่ยมมาก!" : myAns ? "ยังไม่ถูกต้อง" : "หมดเวลาแล้ว!"}</h1>
              <div style="font-size:32px;font-weight:900;color:#5c469c;margin:6px 0;">
                +${(myAns?.points || 0).toLocaleString()} คะแนน
              </div>
              ${
                ok && myAns
                  ? `<div style="background:#f8f5ff;border:1px solid #e9e2f8;padding:10px 14px;border-radius:12px;font-size:13.5px;color:#4c3e73;margin-top:8px;">
                      คะแนนฐาน ${myAns.base_points} + ความเร็ว +${myAns.speed_bonus} ${myAns.streak_bonus ? `+ คอมโบ 🔥 +${myAns.streak_bonus}` : ""}
                    </div>`
                  : ""
              }
              ${
                me.streak >= 2
                  ? `<div style="margin-top:12px;font-size:17px;font-weight:800;color:#ea580c;">🔥 Answer Streak: ${me.streak} ข้อติด!</div>`
                  : ""
              }
              <div style="margin-top:18px;background:#efeaff;color:#5c469c;padding:12px 18px;border-radius:14px;font-size:16px;font-weight:600;">
                คะแนนรวม: <strong>${me.score.toLocaleString()}</strong> • อันดับปัจจุบัน: <strong>#${me.rank || "-"}</strong>
              </div>
            </div>
          </div>`;
      }

      // LEADERBOARD
      else if (s.state === "leaderboard") {
        content = `
          <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;">
            <div style="background:rgba(255,255,255,0.92);border-radius:26px;padding:34px 28px;max-width:440px;width:100%;box-shadow:var(--shadow-lg);">
              <div style="font-size:56px;">🏆</div>
              <h1 style="margin:8px 0;color:#5c469c;">อันดับของคุณตอนนี้</h1>
              <div style="font-size:54px;font-weight:900;color:#8b72e8;line-height:1.1;">#${me.rank || "-"}</div>
              <div style="font-size:24px;font-weight:700;margin-top:8px;color:#2d234a;">${me.score.toLocaleString()} คะแนน</div>
              ${me.streak >= 2 ? `<div style="margin-top:8px;font-size:17px;font-weight:700;color:#ea580c;">🔥 Streak ${me.streak}</div>` : ""}
              <p style="color:#6e648a;margin-top:16px;">เตรียมพร้อมสำหรับข้อถัดไป...</p>
            </div>
          </div>`;
      }

      // PODIUM
      else if (s.state === "podium") {
        const medal = me.rank === 1 ? "🥇 ชนะเลิศอันดับ 1!" : me.rank === 2 ? "🥈 รองชนะเลิศอันดับ 2!" : me.rank === 3 ? "🥉 รองชนะเลิศอันดับ 3!" : `จบเกม! อันดับที่ #${me.rank}`;
        content = `
          <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;">
            <div style="background:rgba(255,255,255,0.94);border:2px solid #fff;border-radius:28px;padding:34px 26px;max-width:460px;width:100%;box-shadow:var(--shadow-lg);">
              <div style="font-size:70px;">${me.rank <= 3 ? "🏆" : "🎉"}</div>
              <h1 style="margin:10px 0;font-size:30px;color:#5c469c;">${medal}</h1>
              <div class="player-pill" style="background:${escapeHtml(me.badge_color)};font-size:20px;margin:10px 0;">
                <span>${escapeHtml(me.avatar)}</span>
                <span>${escapeHtml(me.name)}</span>
              </div>
              <div style="font-size:34px;font-weight:900;margin-top:8px;color:#8b72e8;">${me.score.toLocaleString()} คะแนน</div>
              <button class="btn btn-primary btn-lg" id="btn-player-play-again" style="margin-top:24px;width:100%;">
                🔄 เข้าห้องเกมอื่น
              </button>
            </div>
          </div>`;
      }

      this.container.innerHTML = `
        <div class="player-stage">
          <header style="padding:10px 16px;background:rgba(255,255,255,0.82);backdrop-filter:blur(10px);border-bottom:1.5px solid #fff;display:flex;justify-content:space-between;align-items:center;font-size:14px;">
            <div style="display:flex;align-items:center;gap:8px;font-weight:700;color:#2d234a;">
              <span style="width:30px;height:30px;border-radius:50%;background:${escapeHtml(me.badge_color)};color:#fff;display:grid;place-items:center;">${escapeHtml(me.avatar)}</span>
              <span>${escapeHtml(me.name)}</span>
            </div>
            <div style="font-weight:800;background:#efeaff;color:#5c469c;padding:4px 14px;border-radius:99px;">
              ${me.score.toLocaleString()} คะแนน
            </div>
          </header>
          ${content}
        </div>`;

      this.bindInGameEvents();
    },

    bindInGameEvents() {
      const s = this.state;
      if (!s) return;
      if (s.state === "question" && !s.me?.has_answered) {
        const q = s.question;
        if (q.type === "short_answer") {
          const form = document.getElementById("player-short-form");
          const inp = document.getElementById("inp-player-short");
          if (inp) inp.addEventListener("input", (e) => (this.shortInput = e.target.value));
          if (form) {
            form.addEventListener("submit", (e) => {
              e.preventDefault();
              this.submitAnswer([], this.shortInput);
            });
          }
        } else {
          const isMulti = q.type === "multiple_answer" || q.answer_mode === "multiple";
          document.querySelectorAll(".player-ans-btn").forEach((btn) => {
            btn.addEventListener("click", () => {
              const oi = Number(btn.dataset.optIdx);
              if (isMulti) {
                this.toggleMultiOption(oi);
              } else {
                // Single choice: tap immediately submits!
                this.submitAnswer([oi], "");
              }
            });
          });
          const submitMulti = document.getElementById("btn-submit-multi");
          if (submitMulti) {
            submitMulti.addEventListener("click", () => {
              if (this.selectedMulti.length > 0) {
                this.submitAnswer(this.selectedMulti, "");
              }
            });
          }
        }
      }

      const playAgain = document.getElementById("btn-player-play-again");
      if (playAgain) {
        playAgain.addEventListener("click", () => this.open(this.container, ""));
      }
    },
  };

  global.PlayerScreen = PlayerScreen;
})(window);
