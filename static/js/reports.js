/**
 * Part 1: Reports List & Detailed Question-by-Question Analysis
 * Includes One-Click A4 PDF Print (Kanit Thai Font), Native Excel (.xlsx), and CSV Export.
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

  function accuracyColor(acc) {
    if (acc >= 70) return "#16a34a";
    if (acc >= 40) return "#eab308";
    return "#dc2626";
  }

  const ReportsView = {
    async renderList(container) {
      container.innerHTML = `<div style="padding:36px;text-align:center;color:#64748b;">กำลังโหลดรายงาน...</div>`;
      try {
        const res = await App.api("/api/reports");
        const reports = res.reports || [];

        container.innerHTML = `
          <div class="page-header">
            <div>
              <h1>📊 รายงานผลการเล่น (Live Session Reports)</h1>
              <p class="page-subtitle">วิเคราะห์คะแนนรายบุคคล วิเคราะห์รายข้อ พร้อมส่งออกเป็น PDF (A4), Excel (.xlsx) และ CSV</p>
            </div>
          </div>

          ${
            reports.length === 0
              ? `<div class="empty-state">
                  <div style="font-size:48px;margin-bottom:10px;">📊</div>
                  <h2 style="margin:0 0 8px;">ยังไม่มีประวัติการเล่น Live Session</h2>
                  <p style="color:#64748b;margin-bottom:20px;">เมื่อคุณกด "สร้างห้อง (Host Screen)" และเล่นควิซจนจบ รายงานผลจะถูกบันทึกไว้ที่นี่อัตโนมัติ</p>
                  <button class="btn btn-primary" onclick="App.navigate('library')">📚 ไปที่คลังคำถาม (Library)</button>
                </div>`
              : `
              <table class="report-table">
                <thead>
                  <tr>
                    <th>ชื่อควิซ</th>
                    <th>Game PIN</th>
                    <th>วันที่จัดเล่น</th>
                    <th>ผู้เข้าแข่งขัน</th>
                    <th>จำนวนข้อ</th>
                    <th>ความแม่นยำเฉลี่ย</th>
                    <th style="text-align:right;">จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  ${reports
                    .map(
                      (r) => `
                    <tr>
                      <td><strong>${escapeHtml(r.quiz_title)}</strong></td>
                      <td><span style="background:#ede9fe;color:#46178f;padding:3px 10px;border-radius:99px;font-weight:700;">${escapeHtml(r.pin)}</span></td>
                      <td style="color:#64748b;font-size:13px;">${escapeHtml(r.started_at)}</td>
                      <td>👥 ${r.player_count} คน</td>
                      <td>${r.question_count} ข้อ</td>
                      <td>
                        <span style="font-weight:700;color:${accuracyColor(r.avg_accuracy)};">${r.avg_accuracy}%</span>
                      </td>
                      <td style="text-align:right;white-space:nowrap;">
                        <button class="btn btn-primary btn-sm" onclick="App.navigate('report-detail', { reportId: ${r.id} })">📊 ดูรายงาน</button>
                        <a class="btn btn-green btn-sm" href="/api/reports/${r.id}/export.xlsx">Excel</a>
                        <button class="btn btn-outline btn-sm" onclick="ReportsView.deleteReport(${r.id})">🗑️</button>
                      </td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>`
          }
        `;
      } catch (err) {
        container.innerHTML = `<div class="error-box">${escapeHtml(err.message)}</div>`;
      }
    },

    async deleteReport(id) {
      if (!confirm("ต้องการลบรายงานนี้ถาวรหรือไม่?")) return;
      try {
        await App.api(`/api/reports/${id}`, { method: "DELETE" });
        App.toast("ลบรายงานแล้ว", "success");
        App.navigate("reports");
      } catch (err) {
        App.toast(err.message, "error");
      }
    },

    async renderDetail(container, reportId) {
      container.innerHTML = `<div style="padding:36px;text-align:center;color:#64748b;">กำลังโหลดรายละเอียดรายงาน...</div>`;
      try {
        const res = await App.api(`/api/reports/${reportId}`);
        const rep = res.report;
        const lb = rep.leaderboard || [];
        const qs = rep.questions || [];
        const topScore = lb.length ? lb[0].score : 0;

        container.innerHTML = `
          <!-- Print-Only Formal A4 Header -->
          <div class="print-only-header">
            <div style="display:flex;justify-content:space-between;align-items:flex-end;">
              <div>
                <div style="font-size:12px;color:#46178f;font-weight:700;">QUIZLIVE STUDIO — OFFICIAL SESSION REPORT</div>
                <h1 style="margin:2px 0 0;font-size:22px;color:#0f172a;">${escapeHtml(rep.quiz_title)}</h1>
              </div>
              <div style="text-align:right;font-size:12px;color:#475569;">
                <div>Game PIN: <strong>${escapeHtml(rep.pin)}</strong></div>
                <div>วันที่: ${escapeHtml(rep.started_at)}</div>
              </div>
            </div>
          </div>

          <!-- Top Action Bar (Hidden in PDF Print) -->
          <div class="page-header no-print">
            <div>
              <button class="btn btn-outline btn-sm" onclick="App.navigate('reports')" style="margin-bottom:8px;">← กลับหน้ารายงานทั้งหมด</button>
              <h1>📊 ${escapeHtml(rep.quiz_title)}</h1>
              <p class="page-subtitle">Game PIN: ${escapeHtml(rep.pin)} • เล่นเมื่อ ${escapeHtml(rep.started_at)} – ${escapeHtml(rep.ended_at)}</p>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button class="btn btn-primary" id="btn-export-pdf">📄 ส่งออกผลเป็น PDF</button>
              <a class="btn btn-green" href="/api/reports/${reportId}/export.xlsx">📊 ดาวน์โหลด Excel (.xlsx)</a>
              <a class="btn btn-outline" href="/api/reports/${reportId}/export.csv">📑 ดาวน์โหลด CSV</a>
            </div>
          </div>

          <!-- Overview Summary Stats -->
          <div class="report-summary-cards">
            <div class="stat-card">
              <div class="stat-lbl">ผู้เข้าแข่งขันทั้งหมด</div>
              <div class="stat-val">${rep.player_count} คน</div>
            </div>
            <div class="stat-card">
              <div class="stat-lbl">จำนวนคำถามที่เล่น</div>
              <div class="stat-val">${rep.question_count} ข้อ</div>
            </div>
            <div class="stat-card">
              <div class="stat-lbl">ความแม่นยำเฉลี่ยรวม</div>
              <div class="stat-val" style="color:${accuracyColor(rep.avg_accuracy)};">${rep.avg_accuracy}%</div>
            </div>
            <div class="stat-card">
              <div class="stat-lbl">คะแนนสูงสุด</div>
              <div class="stat-val">${topScore.toLocaleString()}</div>
            </div>
          </div>

          <!-- 1. Full Leaderboard Table -->
          <h2 style="font-size:19px;margin:0 0 12px;color:#0f172a;">🏆 รายงานสรุปคะแนนผู้เข้าแข่งขันทุกคน (Leaderboard)</h2>
          <table class="report-table">
            <thead>
              <tr>
                <th style="width:72px;">Rank</th>
                <th>ชื่อผู้เข้าแข่งขัน (Name)</th>
                <th>คะแนนรวม (Score)</th>
                <th>ตอบถูก</th>
                <th>ความแม่นยำ (Accuracy %)</th>
                <th>คอมโบสูงสุด</th>
              </tr>
            </thead>
            <tbody>
              ${
                lb.length
                  ? lb
                      .map(
                        (p) => `
                    <tr>
                      <td><strong>${p.rank === 1 ? "🥇 1" : p.rank === 2 ? "🥈 2" : p.rank === 3 ? "🥉 3" : `#${p.rank}`}</strong></td>
                      <td>
                        <span style="display:inline-flex;align-items:center;gap:8px;">
                          <span style="width:26px;height:26px;border-radius:50%;background:${escapeHtml(p.badge_color || "#7c3aed")};color:#fff;display:inline-grid;place-items:center;font-size:14px;">${escapeHtml(p.avatar || "👤")}</span>
                          <strong>${escapeHtml(p.name)}</strong>
                        </span>
                      </td>
                      <td><strong style="color:#5c469c;">${(p.score || 0).toLocaleString()}</strong></td>
                      <td>${p.correct_count} / ${rep.question_count}</td>
                      <td>
                        <span style="font-weight:700;color:${accuracyColor(p.accuracy)};">${p.accuracy}%</span>
                      </td>
                      <td>${p.max_streak >= 2 ? `🔥 ${p.max_streak}` : p.max_streak || 0}</td>
                    </tr>`
                      )
                      .join("")
                  : `<tr><td colspan="6" style="text-align:center;color:#94a3b8;">ไม่มีข้อมูลผู้เข้าแข่งขัน</td></tr>`
              }
            </tbody>
          </table>

          <!-- 2. Question-by-Question Analysis -->
          <h2 style="font-size:19px;margin:24px 0 14px;color:#0f172a;">🔍 วิเคราะห์รายข้อ (Question-by-Question Analysis)</h2>
          ${qs
            .map((q) => {
              const barColor = accuracyColor(q.accuracy);
              const correctList = q.correct_players || [];
              const wrongList = q.wrong_players || [];
              return `
              <div class="report-q-card">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
                  <div style="font-size:16px;font-weight:700;color:#0f172a;flex:1;">
                    <span style="background:#8b72e8;color:#fff;padding:2px 10px;border-radius:99px;font-size:12.5px;margin-right:8px;">ข้อที่ ${q.index}</span>
                    ${escapeHtml(q.question)}
                  </div>
                  <div style="font-size:14px;font-weight:800;color:${barColor};white-space:nowrap;">
                    ตอบถูก ${q.accuracy}% (${q.correct_count}/${q.total_players} คน)
                  </div>
                </div>

                ${
                  q.clinical_info
                    ? `<div style="margin-top:10px;background:#f0fdfa;border-left:4px solid #0d9488;padding:10px 14px;border-radius:8px;font-size:13.5px;color:#115e59;white-space:pre-wrap;"><strong>🩺 ข้อมูลทางคลินิก:</strong>\n${escapeHtml(q.clinical_info)}</div>`
                    : ""
                }

                <div style="margin-top:10px;padding:8px 12px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-size:13.5px;color:#166534;">
                  <strong>✔️ คำตอบที่ถูกต้อง:</strong> ${escapeHtml(q.correct_answer_text || "-")}
                </div>

                <!-- Accuracy Progress Bar -->
                <div class="accuracy-bar-track">
                  <div class="accuracy-bar-fill" style="width:${Math.max(0, Math.min(100, q.accuracy))}%;background:${barColor};"></div>
                </div>

                <!-- Correct Students -->
                <div style="margin-top:10px;">
                  <div style="font-size:13px;font-weight:700;color:#166534;">✅ ผู้ตอบถูก (${correctList.length} คน):</div>
                  <div class="badge-list">
                    ${
                      correctList.length
                        ? correctList
                            .map(
                              (p) =>
                                `<span class="student-badge correct">✅ ${escapeHtml(p.name)} <span style="opacity:.75;font-size:11.5px;">(+${(p.points || 0).toLocaleString()})</span></span>`
                            )
                            .join("")
                        : `<span style="font-size:12.5px;color:#94a3b8;">ไม่มีผู้ตอบถูก</span>`
                    }
                  </div>
                </div>

                <!-- Wrong Students with their chosen answer -->
                <div style="margin-top:12px;">
                  <div style="font-size:13px;font-weight:700;color:#991b1b;">❌ ผู้ตอบผิด / ไม่ทันเวลา (${wrongList.length} คน):</div>
                  <div class="badge-list">
                    ${
                      wrongList.length
                        ? wrongList
                            .map(
                              (p) =>
                                `<span class="student-badge wrong">❌ ${escapeHtml(p.name)} <span style="opacity:.85;">(เลือก: ${escapeHtml(p.chosen_label || "-")})</span></span>`
                            )
                            .join("")
                        : `<span style="font-size:12.5px;color:#16a34a;">เยี่ยมมาก! ไม่มีผู้ตอบผิดเลย</span>`
                    }
                  </div>
                </div>
              </div>`;
            })
            .join("")}
        `;

        document.getElementById("btn-export-pdf").addEventListener("click", () => {
          window.print();
        });
      } catch (err) {
        container.innerHTML = `<div class="error-box">${escapeHtml(err.message)}</div>`;
      }
    },
  };

  global.ReportsView = ReportsView;
})(window);
