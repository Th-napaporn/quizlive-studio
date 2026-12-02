/**
 * QuizLive Studio — Main App Router (GitHub Pages + Firebase Edition)
 * Works seamlessly on https://<user>.github.io/<repo>/ using query parameters (?pin=XXXXXX).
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

  function formatThaiDate(iso) {
    if (!iso) return "-";
    try {
      return new Date(iso).toLocaleString("th-TH", {
        year: "numeric", month: "short", day: "numeric",
        hour: "2-digit", minute: "2-digit",
      });
    } catch (_) {
      return iso;
    }
  }

  const App = {
    user: null,
    currentView: "home",
    authMode: "login",
    root: null,
    initialized: false,

    start() {
      if (this.initialized) return;
      this.initialized = true;
      this.root = document.getElementById("app-root");

      if (!window.FB || !window.FB.isConfigured) {
        this.renderFirebaseSetupGuide();
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const isPlayerEntry = params.has("pin") || params.get("mode") === "play";

      if (isPlayerEntry) {
        this.navigate("play", { pin: params.get("pin") || "" });
        return;
      }

      this.root.innerHTML = `<div class="auth-page"><div style="font-size:18px;font-weight:700;color:#5c469c;">⚡ กำลังเชื่อมต่อ Firebase...</div></div>`;

      let firstResolved = false;
      window.FB.onAuthChange((user) => {
        this.user = user;
        if (!firstResolved) {
          firstResolved = true;
          if (this.user) this.navigate("library");
          else this.navigate("auth");
        } else if (!this.user && this.currentView !== "play" && this.currentView !== "auth") {
          this.navigate("auth");
        }
      });
    },

    toast(message, type = "info") {
      const wrap = document.getElementById("toast-container");
      if (!wrap) return;
      const el = document.createElement("div");
      el.className = `toast ${type}`;
      el.textContent = message;
      wrap.appendChild(el);
      setTimeout(() => {
        el.style.opacity = "0";
        el.style.transform = "translateX(20px)";
        el.style.transition = "all 0.25s";
        setTimeout(() => el.remove(), 260);
      }, 3800);
    },

    navigate(view, params = {}) {
      if (this.currentView === "host" && view !== "host") HostScreen.cleanup();
      if (this.currentView === "play" && view !== "play") PlayerScreen.cleanup();

      this.currentView = view;

      if (view === "play") {
        PlayerScreen.open(this.root, params.pin || "");
        return;
      }

      if (view === "home") {
        const cleanUrl = window.location.origin + window.location.pathname;
        window.history.replaceState({}, "", cleanUrl);
        if (this.user) this.navigate("library");
        else this.navigate("auth");
        return;
      }

      if (!this.user) {
        this.renderAuth();
        return;
      }

      if (view === "studio") {
        Studio.open(this.root, params.quizId || null, Boolean(params.openPdf));
        return;
      }

      if (view === "host") {
        HostScreen.start(this.root, params.quizId);
        return;
      }

      this.renderDashboardShell(view, params);
    },

    startLiveHost(quizId) {
      this.navigate("host", { quizId });
    },

    renderFirebaseSetupGuide() {
      this.root.innerHTML = `
        <div class="auth-page">
          <div class="auth-card" style="max-width:680px;width:100%;">
            <div class="brand-logo" style="margin-bottom:14px;">
              <div class="brand-icon">⚡</div>
              <span>QuizLive Studio — ตั้งค่า Firebase ก่อนใช้งาน</span>
            </div>
            <p style="color:#4c3e73;line-height:1.6;">
              ระบบพร้อมทำงานบน <strong>GitHub Pages</strong> แล้วครับ แต่ยังไม่ได้ใส่ค่า <code>FIREBASE_CONFIG</code> ของโปรเจกต์คุณในไฟล์ <code>docs/js/firebase-config.js</code>
            </p>
            <ol style="color:#2d234a;line-height:1.75;padding-left:20px;font-size:14.5px;">
              <li>ไปที่ <a href="https://console.firebase.google.com/" target="_blank" rel="noopener">Firebase Console</a> → สร้างโปรเจกต์ (ฟรี Spark Plan)</li>
              <li>เปิดใช้งาน <strong>Authentication</strong> (Email/Password + Anonymous + Google)</li>
              <li>สร้าง <strong>Cloud Firestore</strong> และคัดลอกกฎจากไฟล์ <code>firestore.rules</code> ไปวางในแท็บ Rules</li>
              <li>ไปที่ <strong>Project Settings → Your apps → Web (&lt;/&gt;)</strong> คัดลอก <code>firebaseConfig</code> มาวางในไฟล์ <code>docs/js/firebase-config.js</code></li>
              <li>Push ขึ้น GitHub และเปิด <strong>Settings → Pages → Branch: main / Folder: /docs</strong></li>
            </ol>
          </div>
        </div>`;
    },

    renderAuth(errorMsg = "", openModal = false) {
      const isReg = this.authMode === "register";
      this.root.innerHTML = `
        <div class="auth-page">
          <div class="kahoot-geo-circle"></div>
          <div class="kahoot-geo-square"></div>

          <!-- Top Bar: Sign in / Sign up -->
          <header class="kahoot-topbar">
            <div class="kahoot-topbar-brand">
              <img src="./img/hatyai-logo.png?v=4" alt="โรงพยาบาลหาดใหญ่" />
              <span>Emergency Hatyai Quiz</span>
            </div>
            <div class="kahoot-topbar-actions">
              <button type="button" class="btn btn-outline btn-sm" id="btn-open-signin" style="border-radius:99px;padding:8px 18px;">
                🔐 Sign in
              </button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-open-signup" style="border-radius:99px;padding:8px 18px;">
                ✨ Sign up
              </button>
            </div>
          </header>

          <!-- Kahoot-Style Centered PIN Entry Stage -->
          <main class="kahoot-center-stage">
            <img src="./img/hatyai-logo.png?v=4" alt="ตราโรงพยาบาลหาดใหญ่" class="hospital-hero-logo" />
            <div class="cute-dept-pill">🩺 กลุ่มงานเวชศาสตร์ฉุกเฉิน โรงพยาบาลหาดใหญ่</div>
            <h1 class="cute-app-title">Emergency Hatyai Quiz</h1>

            <div class="kahoot-pin-card">
              <div class="kahoot-pin-label">รหัส PIN</div>
              <input
                class="kahoot-pin-input"
                id="quick-pin-input"
                inputmode="numeric"
                maxlength="6"
                placeholder="กรอกรหัส PIN 6 หลัก"
                autocomplete="off"
              />
              <button type="button" class="kahoot-join-btn" id="btn-quick-join">
                🚀 เข้าร่วม
              </button>
            </div>
          </main>

          <footer class="kahoot-footer">
            กลุ่มงานเวชศาสตร์ฉุกเฉิน โรงพยาบาลหาดใหญ่ • Emergency Hatyai Quiz
          </footer>

          <!-- Sign in / Sign up Modal Dialog (for Instructors) -->
          <dialog id="auth-dialog" class="ql-modal auth-modal-dialog">
            <div class="modal-header">
              <h2>${isReg ? "✨ สมัครสมาชิกผู้สอน (Sign up)" : "🔐 เข้าสู่ระบบผู้สอน (Sign in)"}</h2>
              <button type="button" id="btn-close-auth-dialog" style="color:#fff;font-size:20px;padding:4px 8px;">✕</button>
            </div>
            <div class="modal-body">
              <div class="auth-tabs">
                <button type="button" class="auth-tab ${!isReg ? "active" : ""}" id="tab-login">Sign in (เข้าสู่ระบบ)</button>
                <button type="button" class="auth-tab ${isReg ? "active" : ""}" id="tab-register">Sign up (สมัครใหม่)</button>
              </div>

              <p style="margin:0 0 16px;font-size:13.5px;color:#6c8489;text-align:center;">
                คำถามและรายงานทั้งหมดเก็บแยกเฉพาะบัญชีของคุณเท่านั้น
              </p>

              ${errorMsg ? `<div class="error-box">⚠️ ${escapeHtml(errorMsg)}</div>` : ""}

              <button type="button" class="btn btn-outline btn-lg" id="btn-google-login" style="width:100%;margin-bottom:14px;">
                <span>🔵</span><span>เข้าสู่ระบบด้วย Google</span>
              </button>

              <div style="text-align:center;font-size:12.5px;color:#8ea5a9;margin-bottom:14px;">— หรือใช้ Email & Password —</div>

              <form id="auth-form">
                ${
                  isReg
                    ? `<div class="form-group">
                        <label>ชื่อที่แสดง (Display Name)</label>
                        <input class="input" id="auth-display" placeholder="เช่น อ.นพ.สมชาย ใจดี" required />
                      </div>`
                    : ""
                }
                <div class="form-group">
                  <label>อีเมล (Email)</label>
                  <input type="email" class="input" id="auth-email" placeholder="example@email.com" autocomplete="email" required />
                </div>
                <div class="form-group">
                  <label>รหัสผ่าน (Password)</label>
                  <input type="password" class="input" id="auth-password" placeholder="อย่างน้อย 6 ตัวอักษร" autocomplete="${isReg ? "new-password" : "current-password"}" required />
                </div>
                <button type="submit" class="btn btn-primary btn-lg" style="width:100%;margin-top:6px;">
                  ${isReg ? "✨ สมัครสมาชิกและเริ่มใช้งาน" : "🔐 เข้าสู่ระบบ"}
                </button>
              </form>
            </div>
          </dialog>
        </div>`;

      const dlg = document.getElementById("auth-dialog");
      const showAuthDialog = (mode) => {
        if (this.authMode !== mode) {
          this.authMode = mode;
          this.renderAuth("", true);
          return;
        }
        if (dlg && !dlg.open) dlg.showModal();
      };

      document.getElementById("btn-open-signin").addEventListener("click", () => showAuthDialog("login"));
      document.getElementById("btn-open-signup").addEventListener("click", () => showAuthDialog("register"));
      document.getElementById("btn-close-auth-dialog").addEventListener("click", () => dlg.close());
      dlg.addEventListener("click", (e) => {
        if (e.target === dlg) dlg.close();
      });

      document.getElementById("tab-login").addEventListener("click", () => { this.authMode = "login"; this.renderAuth("", true); });
      document.getElementById("tab-register").addEventListener("click", () => { this.authMode = "register"; this.renderAuth("", true); });

      const quickJoin = () => {
        const pin = (document.getElementById("quick-pin-input").value || "").replace(/\D/g, "");
        this.navigate("play", { pin });
      };
      document.getElementById("btn-quick-join").addEventListener("click", quickJoin);
      document.getElementById("quick-pin-input").addEventListener("input", (e) => {
        e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6);
      });
      document.getElementById("quick-pin-input").addEventListener("keydown", (e) => { if (e.key === "Enter") quickJoin(); });

      document.getElementById("btn-google-login").addEventListener("click", async () => {
        try {
          this.user = await window.FB.loginWithGoogle();
          if (dlg.open) dlg.close();
          this.toast(`ยินดีต้อนรับคุณ ${this.user.display_name}!`, "success");
          this.navigate("library");
        } catch (err) {
          this.renderAuth(err.message, true);
        }
      });

      document.getElementById("auth-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = document.getElementById("auth-email").value.trim();
        const password = document.getElementById("auth-password").value;
        const display_name = isReg ? document.getElementById("auth-display").value.trim() : "";

        try {
          this.user = isReg
            ? await window.FB.register(email, password, display_name)
            : await window.FB.login(email, password);
          if (dlg.open) dlg.close();
          this.toast(`ยินดีต้อนรับคุณ ${this.user.display_name}!`, "success");
          this.navigate("library");
        } catch (err) {
          this.renderAuth(err.message, true);
        }
      });

      if ((openModal || errorMsg) && dlg && !dlg.open) {
        dlg.showModal();
      }
    },

    async logout() {
      await window.FB.logout();
      this.user = null;
      this.toast("ออกจากระบบเรียบร้อยแล้ว", "info");
      this.navigate("auth");
    },

    renderDashboardShell(view, params = {}) {
      const initial = (this.user.display_name || this.user.email || "U").charAt(0).toUpperCase();
      this.root.innerHTML = `
        <div class="dashboard-layout">
          <aside class="sidebar">
            <div>
              <div class="sidebar-brand" style="flex-direction:column;align-items:center;text-align:center;gap:6px;">
                <img src="./img/hatyai-logo.png" alt="โรงพยาบาลหาดใหญ่" style="height:46px;width:auto;object-fit:contain;" />
                <div style="font-weight:800;font-size:15.5px;line-height:1.2;color:#1f6f6a;">Emergency Hatyai Quiz</div>
              </div>

              <nav class="sidebar-nav">
                <button class="nav-item ${view === "library" ? "active" : ""}" id="nav-library">
                  <span>📚</span><span>Library (คลังคำถาม)</span>
                </button>
                <button class="nav-item ${view === "reports" || view === "report-detail" ? "active" : ""}" id="nav-reports">
                  <span>📊</span><span>Report (รายงานผล)</span>
                </button>
              </nav>
            </div>

            <div class="sidebar-user">
              <div class="user-chip">
                <div class="user-avatar-circle">${escapeHtml(initial)}</div>
                <div style="min-width:0;">
                  <div style="font-weight:700;font-size:14px;color:#2d234a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(this.user.display_name)}</div>
                  <div style="font-size:11.5px;color:#6e648a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(this.user.email)}</div>
                </div>
              </div>
              <button class="btn btn-outline btn-sm" id="btn-logout" style="width:100%;">
                🚪 ออกจากระบบ
              </button>
            </div>
          </aside>

          <main class="dashboard-main" id="dashboard-content"></main>
        </div>`;

      document.getElementById("nav-library").addEventListener("click", () => this.navigate("library"));
      document.getElementById("nav-reports").addEventListener("click", () => this.navigate("reports"));
      document.getElementById("btn-logout").addEventListener("click", () => this.logout());

      const main = document.getElementById("dashboard-content");
      if (view === "library") this.renderLibrary(main);
      else if (view === "reports") ReportsView.renderList(main);
      else if (view === "report-detail") ReportsView.renderDetail(main, params.reportId);
    },

    async renderLibrary(container) {
      container.innerHTML = `<div style="padding:36px;text-align:center;color:#6e648a;">กำลังโหลดคลังคำถามของคุณ...</div>`;
      try {
        const quizzes = await window.FB.listQuizzes();

        container.innerHTML = `
          <div class="page-header">
            <div>
              <h1>📚 Library — คลังคำถามของฉัน</h1>
              <p class="page-subtitle">จัดเก็บเฉพาะควิซที่คุณสร้างเอง (${quizzes.length} ชุด) ไม่มีผู้อื่นมองเห็น</p>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button class="btn btn-orange" id="btn-lib-pdf">📄 Import PDF</button>
              <button class="btn btn-primary" id="btn-lib-create">➕ สร้างคำถามใหม่</button>
            </div>
          </div>

          ${
            quizzes.length === 0
              ? `
              <div class="empty-state">
                <div style="font-size:52px;margin-bottom:10px;">✨</div>
                <h2 style="margin:0 0 8px;">ยังไม่มีชุดคำถามในคลังของคุณ</h2>
                <p style="color:#6e648a;margin-bottom:22px;">เริ่มสร้างคำถามแรกใน Quiz Creator Studio หรือนำเข้าสไลด์ PDF แล้วแทรกคำถามระหว่างหน้าได้ทันที</p>
                <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
                  <button class="btn btn-primary btn-lg" onclick="App.navigate('studio')">➕ สร้างคำถามแรกเลย</button>
                  <button class="btn btn-orange btn-lg" onclick="App.navigate('studio', { openPdf: true })">📄 นำเข้าไฟล์ PDF เป็นหน้าสไลด์</button>
                </div>
              </div>`
              : `
              <div class="quiz-grid">
                ${quizzes
                  .map(
                    (qz) => `
                  <div class="quiz-card">
                    <div class="quiz-card-banner">
                      <span class="quiz-card-count">${qz.pdf_slide_count ? `📄 ${qz.pdf_slide_count} หน้า PDF • ` : ""}${qz.question_count} คำถาม</span>
                      <div style="font-size:12px;opacity:.88;">อัปเดตล่าสุด: ${escapeHtml(formatThaiDate(qz.updated_at))}</div>
                    </div>
                    <div class="quiz-card-body">
                      <h3 class="quiz-card-title">${escapeHtml(qz.title)}</h3>
                      <div class="quiz-card-meta">${escapeHtml(qz.description || "พร้อมสำหรับถ่ายทอดสดผ่าน PIN & QR Code")}</div>
                    </div>
                    <div class="quiz-card-actions">
                      <button class="btn btn-green btn-sm" style="flex:1;" onclick="App.startLiveHost('${escapeHtml(qz.id)}')">▶️ สร้างห้อง (Live)</button>
                      <button class="btn btn-primary btn-sm" onclick="App.navigate('studio', { quizId: '${escapeHtml(qz.id)}' })">✏️ แก้ไข</button>
                      <button class="btn btn-outline btn-sm" title="ทำสำเนา" onclick="App.duplicateQuiz('${escapeHtml(qz.id)}')">📋</button>
                      <button class="btn btn-outline btn-sm" title="ลบ" onclick="App.deleteQuiz('${escapeHtml(qz.id)}')">🗑️</button>
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>`
          }`;

        document.getElementById("btn-lib-create").addEventListener("click", () => this.navigate("studio"));
        document.getElementById("btn-lib-pdf").addEventListener("click", () => this.navigate("studio", { openPdf: true }));
      } catch (err) {
        container.innerHTML = `<div class="error-box">${escapeHtml(err.message)}</div>`;
      }
    },

    async duplicateQuiz(id) {
      try {
        await window.FB.duplicateQuiz(id);
        this.toast("📋 ทำสำเนาควิซแล้ว", "success");
        this.navigate("library");
      } catch (err) {
        this.toast(err.message, "error");
      }
    },

    async deleteQuiz(id) {
      if (!confirm("ต้องการลบควิซนี้ถาวรหรือไม่?")) return;
      try {
        await window.FB.deleteQuiz(id);
        this.toast("🗑️ ลบควิซเรียบร้อยแล้ว", "success");
        this.navigate("library");
      } catch (err) {
        this.toast(err.message, "error");
      }
    },
  };

  global.App = App;
  function boot() {
    if (window.FB) App.start();
    else window.addEventListener("fb-ready", () => App.start(), { once: true });
  }
  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
