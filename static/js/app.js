/**
 * QuizLive Studio — Main Application Router, Auth, Sidebar & Library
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

  const App = {
    user: null,
    currentView: "home",
    authMode: "login", // login | register
    root: null,

    async init() {
      this.root = document.getElementById("app-root");
      const path = window.location.pathname;
      const params = new URLSearchParams(window.location.search);

      // Check auth status
      try {
        const res = await this.api("/api/auth/me");
        this.user = res.user;
      } catch (_) {
        this.user = null;
      }

      // Direct entry to Part 2 (/play?pin=XXXXXX)
      if (path === "/play" || params.has("pin")) {
        this.navigate("play", { pin: params.get("pin") || "" });
        return;
      }

      if (this.user) {
        this.navigate("library");
      } else {
        this.navigate("auth");
      }
    },

    async api(url, options = {}) {
      const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `เกิดข้อผิดพลาด (${res.status})`);
      }
      return data;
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
      }, 3600);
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
        window.history.replaceState({}, "", "/");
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

      // Dashboard Views (Library / Reports / Report Detail)
      this.renderDashboardShell(view, params);
    },

    startLiveHost(quizId) {
      this.navigate("host", { quizId });
    },

    // ------------------ Auth Screen ------------------

    renderAuth(errorMsg = "") {
      const isReg = this.authMode === "register";
      this.root.innerHTML = `
        <div class="auth-page">
          <div class="auth-bg-shape" style="width:420px;height:420px;top:-120px;left:-100px;"></div>
          <div class="auth-bg-shape" style="width:320px;height:320px;bottom:-80px;right:-60px;"></div>

          <div class="auth-wrapper">
            <!-- Left Hero & Quick Join Part 2 -->
            <div class="auth-hero-card">
              <div>
                <div class="brand-logo">
                  <div class="brand-icon">⚡</div>
                  <span>QuizLive Studio</span>
                </div>
                <h2 style="margin:18px 0 8px;font-size:24px;line-height:1.35;">
                  แพลตฟอร์มสร้างควิซ & เล่นเกมตอบคำถามสดแบบ Kahoot
                </h2>
                <ul class="hero-features">
                  <li><span>🎨</span><span><strong>Part 1 — Quiz Creator Studio:</strong> สร้างคำถามส่วนตัวแยกตามบัญชี รองรับโจทย์ยาว ข้อมูล Clinical สื่อรูป/วิดีโอไม่จำกัด และ Import PDF</span></li>
                  <li><span>📲</span><span><strong>Part 2 — Live PIN & QR Code:</strong> ผู้เรียนสแกน QR หรือกรอก PIN 6 หลัก เลือก Avatar พร้อม Ranking ทุกข้อ & โพเดียม 3 มิติ</span></li>
                  <li><span>📊</span><span><strong>Report ครบวงจร:</strong> วิเคราะห์รายข้อ พร้อมส่งออกรายงาน PDF (A4 ฟอนต์ Kanit) และ Excel (.xlsx)</span></li>
                </ul>
              </div>

              <div class="join-quick-box">
                <h3>📱 สำหรับนักเรียน / ผู้เข้าแข่งขัน (Part 2)</h3>
                <div style="display:flex;gap:8px;">
                  <input class="input" id="quick-pin-input" inputmode="numeric" maxlength="6" placeholder="กรอก Game PIN 6 หลัก..." style="font-weight:700;letter-spacing:2px;" />
                  <button class="btn btn-green" id="btn-quick-join">เข้าเล่นเลย →</button>
                </div>
              </div>
            </div>

            <!-- Right Login / Register Card -->
            <div class="auth-card">
              <div class="auth-tabs">
                <button class="auth-tab ${!isReg ? "active" : ""}" id="tab-login">เข้าสู่ระบบ (Login)</button>
                <button class="auth-tab ${isReg ? "active" : ""}" id="tab-register">สมัครสมาชิกใหม่</button>
              </div>

              <h2 style="margin:0 0 6px;font-size:21px;color:#0f172a;">
                ${isReg ? "สร้างบัญชีผู้สอนใหม่" : "เข้าสู่ระบบผู้สอน (Part 1)"}
              </h2>
              <p style="margin:0 0 18px;font-size:13.5px;color:#64748b;">
                คำถามและรายงานทั้งหมดจะถูกเก็บแยกเฉพาะบัญชีของคุณเท่านั้น ผู้อื่นไม่สามารถมองเห็นได้
              </p>

              ${errorMsg ? `<div class="error-box">⚠️ ${escapeHtml(errorMsg)}</div>` : ""}

              <form id="auth-form">
                ${
                  isReg
                    ? `
                    <div class="form-group">
                      <label>ชื่อที่แสดง (Display Name)</label>
                      <input class="input" id="auth-display" placeholder="เช่น อ.นพ.สมชาย ใจดี" required />
                    </div>`
                    : ""
                }
                <div class="form-group">
                  <label>ชื่อผู้ใช้ (Username)</label>
                  <input class="input" id="auth-username" placeholder="เช่น dr.somchai (อย่างน้อย 3 ตัวอักษร)" autocomplete="username" required />
                </div>
                <div class="form-group">
                  <label>รหัสผ่าน (Password)</label>
                  <input type="password" class="input" id="auth-password" placeholder="อย่างน้อย 4 ตัวอักษร" autocomplete="${isReg ? "new-password" : "current-password"}" required />
                </div>
                <button type="submit" class="btn btn-primary btn-lg" style="width:100%;margin-top:6px;">
                  ${isReg ? "✨ สมัครสมาชิกและเริ่มใช้งาน" : "🔐 เข้าสู่ระบบ"}
                </button>
              </form>
            </div>
          </div>
        </div>`;

      document.getElementById("tab-login").addEventListener("click", () => {
        this.authMode = "login";
        this.renderAuth();
      });
      document.getElementById("tab-register").addEventListener("click", () => {
        this.authMode = "register";
        this.renderAuth();
      });

      const quickJoin = () => {
        const pin = (document.getElementById("quick-pin-input").value || "").replace(/\D/g, "");
        this.navigate("play", { pin });
      };
      document.getElementById("btn-quick-join").addEventListener("click", quickJoin);
      document.getElementById("quick-pin-input").addEventListener("keydown", (e) => {
        if (e.key === "Enter") quickJoin();
      });

      document.getElementById("auth-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const username = document.getElementById("auth-username").value.trim();
        const password = document.getElementById("auth-password").value;
        const display_name = isReg ? document.getElementById("auth-display").value.trim() : "";

        try {
          const endpoint = isReg ? "/api/auth/register" : "/api/auth/login";
          const res = await this.api(endpoint, {
            method: "POST",
            body: JSON.stringify({ username, password, display_name }),
          });
          this.user = res.user;
          this.toast(`ยินดีต้อนรับคุณ ${this.user.display_name}!`, "success");
          this.navigate("library");
        } catch (err) {
          this.renderAuth(err.message);
        }
      });
    },

    async logout() {
      try {
        await this.api("/api/auth/logout", { method: "POST" });
      } catch (_) {}
      this.user = null;
      this.toast("ออกจากระบบเรียบร้อยแล้ว", "info");
      this.navigate("auth");
    },

    // ------------------ Dashboard Shell (Sidebar + Content) ------------------

    renderDashboardShell(view, params = {}) {
      const initial = (this.user.display_name || this.user.username || "U").charAt(0).toUpperCase();
      this.root.innerHTML = `
        <div class="dashboard-layout">
          <aside class="sidebar">
            <div>
              <div class="sidebar-brand">
                <div class="brand-icon">⚡</div>
                <div>
                  <div style="font-weight:800;font-size:18px;line-height:1.1;">QuizLive</div>
                  <div style="font-size:11px;opacity:.7;">Creator Studio</div>
                </div>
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
                  <div style="font-size:11.5px;color:#6e648a;">@${escapeHtml(this.user.username)}</div>
                </div>
              </div>
              <button class="btn btn-outline btn-sm" id="btn-logout" style="width:100%;">
                🚪 ออกจากระบบ
              </button>
            </div>
          </aside>

          <main class="dashboard-main" id="dashboard-content"></main>
        </div>
      `;

      document.getElementById("nav-library").addEventListener("click", () => this.navigate("library"));
      document.getElementById("nav-reports").addEventListener("click", () => this.navigate("reports"));
      document.getElementById("btn-logout").addEventListener("click", () => this.logout());

      const main = document.getElementById("dashboard-content");
      if (view === "library") {
        this.renderLibrary(main);
      } else if (view === "reports") {
        ReportsView.renderList(main);
      } else if (view === "report-detail") {
        ReportsView.renderDetail(main, params.reportId);
      }
    },

    // ------------------ Library View ------------------

    async renderLibrary(container) {
      container.innerHTML = `<div style="padding:36px;text-align:center;color:#64748b;">กำลังโหลดคลังคำถามของคุณ...</div>`;
      try {
        const res = await this.api("/api/quizzes");
        const quizzes = res.quizzes || [];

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
                      <div style="font-size:12px;opacity:.88;">อัปเดตล่าสุด: ${escapeHtml(qz.updated_at)}</div>
                    </div>
                    <div class="quiz-card-body">
                      <h3 class="quiz-card-title">${escapeHtml(qz.title)}</h3>
                      <div class="quiz-card-meta">${escapeHtml(qz.description || "พร้อมสำหรับถ่ายทอดสดผ่าน PIN & QR Code")}</div>
                    </div>
                    <div class="quiz-card-actions">
                      <button class="btn btn-green btn-sm" style="flex:1;" onclick="App.startLiveHost(${qz.id})">▶️ สร้างห้อง (Live)</button>
                      <button class="btn btn-primary btn-sm" onclick="App.navigate('studio', { quizId: ${qz.id} })">✏️ แก้ไข</button>
                      <button class="btn btn-outline btn-sm" title="ทำสำเนา" onclick="App.duplicateQuiz(${qz.id})">📋</button>
                      <button class="btn btn-outline btn-sm" title="ลบ" onclick="App.deleteQuiz(${qz.id})">🗑️</button>
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>`
          }
        `;

        document.getElementById("btn-lib-create").addEventListener("click", () => this.navigate("studio"));
        document.getElementById("btn-lib-pdf").addEventListener("click", () => this.navigate("studio", { openPdf: true }));
      } catch (err) {
        container.innerHTML = `<div class="error-box">${escapeHtml(err.message)}</div>`;
      }
    },

    async createSampleQuiz() {
      try {
        await this.api("/api/quizzes/sample", { method: "POST" });
        this.toast("🩺 เพิ่มควิซตัวอย่างเคสการแพทย์ (3 ข้อ) เข้าสู่คลังของคุณแล้ว!", "success");
        this.navigate("library");
      } catch (err) {
        this.toast(err.message, "error");
      }
    },

    async duplicateQuiz(id) {
      try {
        await this.api(`/api/quizzes/${id}/duplicate`, { method: "POST" });
        this.toast("📋 ทำสำเนาควิซแล้ว", "success");
        this.navigate("library");
      } catch (err) {
        this.toast(err.message, "error");
      }
    },

    async deleteQuiz(id) {
      if (!confirm("ต้องการลบควิซนี้ถาวรหรือไม่?")) return;
      try {
        await this.api(`/api/quizzes/${id}`, { method: "DELETE" });
        this.toast("🗑️ ลบควิซเรียบร้อยแล้ว", "success");
        this.navigate("library");
      } catch (err) {
        this.toast(err.message, "error");
      }
    },
  };

  global.App = App;
  window.addEventListener("DOMContentLoaded", () => App.init());
})(window);
