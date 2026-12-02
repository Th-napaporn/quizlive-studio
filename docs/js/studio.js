/**
 * Part 1: Quiz Creator Studio — Pastel Edition + Page-by-Page PDF Slides
 * - Import .pdf as individual presentation pages
 * - Insert Quiz Questions right after any PDF page (or reorder slides freely)
 * - Strict Orange Validation Guard on Quiz Question slides
 */
(function (global) {
  "use strict";

  const OPTION_META = [
    { shape: "▲", color: "#ff7b89", label: "คำตอบที่ 1 (ชมพู)" },
    { shape: "◆", color: "#5ea8ff", label: "คำตอบที่ 2 (ฟ้า)" },
    { shape: "●", color: "#ffb84d", label: "คำตอบที่ 3 (เหลืองส้ม)" },
    { shape: "■", color: "#4ec98b", label: "คำตอบที่ 4 (เขียวมิ้นต์)" },
    { shape: "★", color: "#a77bf3", label: "คำตอบที่ 5 (ลาเวนเดอร์)" },
    { shape: "⬟", color: "#4bc7c7", label: "คำตอบที่ 6 (อควา)" },
  ];

  const TIME_OPTIONS = [
    { val: 5, label: "5 วินาที", short: "5" },
    { val: 10, label: "10 วินาที", short: "10" },
    { val: 20, label: "20 วินาที", short: "20" },
    { val: 30, label: "30 วินาที", short: "30" },
    { val: 45, label: "45 วินาที", short: "45" },
    { val: 60, label: "1 นาที", short: "1m" },
    { val: 90, label: "1.5 นาที", short: "1.5m" },
    { val: 120, label: "2 นาที", short: "2m" },
    { val: 180, label: "3 นาที", short: "3m" },
    { val: 240, label: "4 นาที", short: "4m" },
    { val: 300, label: "5 นาที", short: "5m" },
  ];

  function createEmptyQuestion() {
    return {
      id: (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID()
        : "q_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      question: "",
      clinical_info: "",
      media: [],
      type: "multiple_choice",
      time_limit: 20,
      points_mode: "standard",
      answer_mode: "single",
      options: [
        { text: "", is_correct: false },
        { text: "", is_correct: false },
        { text: "", is_correct: false },
        { text: "", is_correct: false },
      ],
      accepted_answers: [""],
    };
  }

  function formatShortTime(sec) {
    const found = TIME_OPTIONS.find((t) => t.val === Number(sec));
    return found ? found.short : String(sec);
  }

  function isQuestionValid(q) {
    if (!q) return false;
    if (q.type === "pdf_slide") return true; // Content PDF slide needs no answer key
    if (q.type === "short_answer") {
      return Array.isArray(q.accepted_answers) && q.accepted_answers.some((a) => (a || "").trim().length > 0);
    }
    return Array.isArray(q.options) && q.options.some((o) => Boolean(o.is_correct));
  }

  function parseExternalMediaUrl(rawUrl) {
    const clean = String(rawUrl || "").trim();
    if (!clean) return null;

    // 1. YouTube (watch, youtu.be, shorts, embed)
    const ytMatch = clean.match(
      /(?:youtube\.com\/(?:watch\?.*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
    );
    if (ytMatch) {
      const vidId = ytMatch[1];
      let startSec = 0;
      const tMatch = clean.match(/[?&](?:t|start)=(\d+)/i);
      if (tMatch) startSec = Number(tMatch[1]) || 0;
      const embedUrl = `https://www.youtube-nocookie.com/embed/${vidId}?rel=0${startSec > 0 ? `&start=${startSec}` : ""}`;
      return {
        id: "yt_" + Date.now(),
        url: embedUrl,
        original_url: clean,
        name: `YouTube (${vidId})`,
        kind: "embed",
        provider: "youtube",
      };
    }

    // 2. Google Drive (/file/d/<ID>/..., open?id=<ID>, uc?id=<ID>)
    const gdMatch =
      clean.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/i) ||
      clean.match(/drive\.google\.com\/(?:open|uc)\?[^#]*id=([A-Za-z0-9_-]+)/i);
    if (gdMatch) {
      const fileId = gdMatch[1];
      return {
        id: "gd_" + Date.now(),
        url: `https://drive.google.com/file/d/${fileId}/preview`,
        original_url: clean,
        name: "Google Drive Video",
        kind: "embed",
        provider: "gdrive",
      };
    }

    // 3. Direct video file (.mp4, .webm, .mov, .m4v, .ogg)
    const isVid = /\.(mp4|webm|mov|m4v|ogg)(\?|$)/i.test(clean);
    return {
      id: "m_" + Date.now(),
      url: clean,
      name: clean.split("/").pop()?.split("?")[0] || "media",
      kind: isVid ? "video" : "image",
    };
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const Studio = {
    quizId: null,
    title: "ควิซใหม่ของฉัน",
    description: "",
    questions: [],
    activeIndex: 0,
    validationAlert: null,
    highlightMissing: false,
    pdfState: null, // { pdfDoc, filename, pages: [{ pageNum, thumbUrl, selected }] }
    pdfBusy: false,
    container: null,
    isDirty: false,

    async open(container, quizId = null, autoOpenPdf = false) {
      this.container = container;
      this.quizId = quizId;
      this.validationAlert = null;
      this.highlightMissing = false;
      this.isDirty = false;
      this.pdfState = null;
      this.pdfBusy = false;

      if (quizId) {
        try {
          const quiz = await window.FB.getQuiz(quizId);
          this.title = quiz.title || "ควิซไม่มีชื่อ";
          this.description = quiz.description || "";
          this.questions = (quiz.questions || []).map((q) => {
            if (q.type === "pdf_slide") return q;
            return {
              ...createEmptyQuestion(),
              ...q,
              media: Array.isArray(q.media) ? q.media : [],
              options: Array.isArray(q.options) && q.options.length ? q.options : createEmptyQuestion().options,
              accepted_answers: Array.isArray(q.accepted_answers) && q.accepted_answers.length ? q.accepted_answers : [""],
            };
          });
          if (this.questions.length === 0) this.questions = [createEmptyQuestion()];
        } catch (err) {
          App.toast(err.message, "error");
          App.navigate("library");
          return;
        }
      } else {
        this.title = "ควิซใหม่ของฉัน";
        this.description = "";
        this.questions = [createEmptyQuestion()];
      }
      this.activeIndex = 0;
      this.render();
      if (autoOpenPdf) {
        setTimeout(() => this.openPdfModal(), 80);
      }
    },

    get currentQ() {
      return this.questions[this.activeIndex];
    },

    /**
     * 🛡️ Validation Guard: blocks switching, adding, saving, or starting
     * if current quiz question does not have a correct answer marked.
     */
    guardCurrentQuestion(actionLabel = "ดำเนินการต่อ") {
      const q = this.currentQ;
      if (isQuestionValid(q)) {
        this.validationAlert = null;
        this.highlightMissing = false;
        return true;
      }
      const msg =
        q.type === "short_answer"
          ? `⚠️ สไลด์ที่ ${this.activeIndex + 1} ยังไม่ได้พิมพ์คำตอบที่ถูกต้อง (กรุณาเพิ่มเฉลยอย่างน้อย 1 คำตอบก่อน${actionLabel})`
          : `⚠️ สไลด์ที่ ${this.activeIndex + 1} ยังไม่ได้เลือกคำตอบที่ถูกต้อง! กรุณากดปุ่มวงกลม (🔘 / ✔️) ที่ตัวเลือกที่ถูกต้องก่อน${actionLabel}`;

      this.validationAlert = msg;
      this.highlightMissing = true;
      QuizAudio.warning();
      App.toast(msg, "warning");
      this.render();

      setTimeout(() => {
        const target = this.container.querySelector(".pulse-missing-answer") || this.container.querySelector("#studio-answers-section");
        if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
      return false;
    },

    validateAllQuestions() {
      for (let i = 0; i < this.questions.length; i++) {
        if (!isQuestionValid(this.questions[i])) {
          this.activeIndex = i;
          return this.guardCurrentQuestion("บันทึกหรือเริ่มเกม");
        }
      }
      return true;
    },

    selectSlide(index) {
      if (index === this.activeIndex) return;
      if (!this.guardCurrentQuestion("สลับไปหน้าอื่น")) return;
      this.activeIndex = index;
      this.validationAlert = null;
      this.highlightMissing = false;
      this.render();
    },

    /**
     * Inserts a new Quiz Question right AFTER targetIndex (defaults to current active slide)
     */
    insertQuestionAfter(targetIndex, ev) {
      if (ev) ev.stopPropagation();
      if (!this.guardCurrentQuestion("แทรกคำถามข้อใหม่")) return;
      const refIdx = typeof targetIndex === "number" ? targetIndex : this.activeIndex;
      const lastQuiz = [...this.questions].reverse().find((x) => x.type !== "pdf_slide");
      const newQ = createEmptyQuestion();
      if (lastQuiz && lastQuiz.time_limit) newQ.time_limit = lastQuiz.time_limit;

      this.questions.splice(refIdx + 1, 0, newQ);
      this.activeIndex = refIdx + 1;
      this.isDirty = true;
      this.validationAlert = null;
      this.highlightMissing = false;
      this.render();
      App.toast(`➕ แทรกคำถามใหม่ต่อจากหน้าที่ ${refIdx + 1} แล้ว`, "success");
    },

    moveSlide(index, delta, ev) {
      if (ev) ev.stopPropagation();
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= this.questions.length) return;
      const item = this.questions.splice(index, 1)[0];
      this.questions.splice(nextIdx, 0, item);
      if (this.activeIndex === index) this.activeIndex = nextIdx;
      else if (this.activeIndex === nextIdx) this.activeIndex = index;
      this.isDirty = true;
      this.render();
    },

    duplicateSlide(index, ev) {
      if (ev) ev.stopPropagation();
      if (!this.guardCurrentQuestion("ทำสำเนาสไลด์")) return;
      const copy = JSON.parse(JSON.stringify(this.questions[index]));
      copy.id = "q_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
      this.questions.splice(index + 1, 0, copy);
      this.activeIndex = index + 1;
      this.isDirty = true;
      this.render();
      App.toast("📋 ทำสำเนาสไลด์แล้ว", "success");
    },

    deleteSlide(index, ev) {
      if (ev) ev.stopPropagation();
      if (this.questions.length <= 1) {
        App.toast("ต้องมีสไลด์หรือคำถามอย่างน้อย 1 หน้า", "warning");
        return;
      }
      this.questions.splice(index, 1);
      if (this.activeIndex >= this.questions.length) {
        this.activeIndex = this.questions.length - 1;
      }
      this.isDirty = true;
      this.validationAlert = null;
      this.highlightMissing = false;
      this.render();
    },

    toggleCorrect(optIdx) {
      const q = this.currentQ;
      const isMultiple = q.type === "multiple_answer" || q.answer_mode === "multiple";
      if (isMultiple) {
        q.options[optIdx].is_correct = !q.options[optIdx].is_correct;
      } else {
        const was = q.options[optIdx].is_correct;
        q.options.forEach((o, i) => {
          o.is_correct = i === optIdx ? !was : false;
        });
      }
      this.isDirty = true;
      if (isQuestionValid(q)) {
        this.validationAlert = null;
        this.highlightMissing = false;
      }
      this.render();
    },

    addOptionChoice() {
      const q = this.currentQ;
      if (q.options.length >= 6) {
        App.toast("เพิ่มตัวเลือกได้สูงสุด 6 ข้อ", "info");
        return;
      }
      q.options.push({ text: "", is_correct: false });
      this.isDirty = true;
      this.render();
    },

    removeOptionChoice(idx) {
      const q = this.currentQ;
      if (q.options.length <= 2) return;
      q.options.splice(idx, 1);
      this.isDirty = true;
      this.render();
    },

    setQuestionType(newType) {
      const q = this.currentQ;
      q.type = newType;
      if (newType === "true_false") {
        q.answer_mode = "single";
        q.options = [
          { text: "จริง (True)", is_correct: q.options[0]?.is_correct || false },
          { text: "เท็จ (False)", is_correct: q.options[1]?.is_correct || false },
        ];
      } else if (newType === "multiple_answer") {
        q.answer_mode = "multiple";
        if (q.options.length < 4) {
          while (q.options.length < 4) q.options.push({ text: "", is_correct: false });
        }
      } else if (newType === "multiple_choice") {
        q.answer_mode = "single";
        if (q.options.length < 4) {
          while (q.options.length < 4) q.options.push({ text: "", is_correct: false });
        }
        let found = false;
        q.options.forEach((o) => {
          if (o.is_correct) {
            if (found) o.is_correct = false;
            else found = true;
          }
        });
      } else if (newType === "short_answer") {
        if (!Array.isArray(q.accepted_answers) || q.accepted_answers.length === 0) {
          q.accepted_answers = [""];
        }
      }
      this.isDirty = true;
      this.render();
    },

    setAnswerMode(mode) {
      const q = this.currentQ;
      q.answer_mode = mode;
      if (mode === "multiple" && q.type === "multiple_choice") {
        q.type = "multiple_answer";
      } else if (mode === "single" && q.type === "multiple_answer") {
        q.type = "multiple_choice";
        let found = false;
        q.options.forEach((o) => {
          if (o.is_correct) {
            if (found) o.is_correct = false;
            else found = true;
          }
        });
      }
      this.isDirty = true;
      this.render();
    },

    applyTimeToAll() {
      const t = this.currentQ.time_limit;
      let count = 0;
      this.questions.forEach((q) => {
        if (q.type !== "pdf_slide") {
          q.time_limit = t;
          count++;
        }
      });
      this.isDirty = true;
      this.render();
      const lbl = TIME_OPTIONS.find((x) => x.val === Number(t))?.label || `${t}s`;
      App.toast(`ตั้งเวลา ${lbl} ให้กับคำถามทั้งหมด (${count} ข้อ) เรียบร้อยแล้ว`, "success");
    },

    async uploadMediaFiles(fileList) {
      const files = Array.from(fileList || []);
      if (!files.length) return;
      for (const file of files) {
        try {
          App.toast(`กำลังอัปโหลด ${file.name}...`, "info");
          const data = await window.FB.uploadMedia(file, file.name);
          this.currentQ.media.push(data);
          this.isDirty = true;
        } catch (err) {
          App.toast(err.message, "error");
        }
      }
      this.render();
      App.toast("เพิ่มสื่อลงในคำถามเรียบร้อยแล้ว", "success");
    },

    openMediaUrlModal() {
      const dlg = document.getElementById("media-url-dialog");
      const inp = document.getElementById("inp-media-url");
      if (inp) inp.value = "";
      if (dlg) dlg.showModal();
      setTimeout(() => inp && inp.focus(), 50);
    },

    closeMediaUrlModal() {
      const dlg = document.getElementById("media-url-dialog");
      if (dlg && dlg.open) dlg.close();
    },

    commitMediaUrl() {
      const inp = document.getElementById("inp-media-url");
      const raw = inp ? inp.value.trim() : "";
      if (!raw) {
        App.toast("กรุณาวางลิงก์ YouTube, Google Drive หรือรูปภาพ/วิดีโอ", "warning");
        return;
      }
      if (!/^https?:\/\//i.test(raw)) {
        App.toast("ลิงก์ต้องขึ้นต้นด้วย https:// หรือ http://", "warning");
        return;
      }
      const parsed = parseExternalMediaUrl(raw);
      if (!parsed) return;
      this.currentQ.media.push(parsed);
      this.isDirty = true;
      this.closeMediaUrlModal();
      this.render();
      const label = parsed.provider === "youtube" ? "วิดีโอ YouTube" : parsed.provider === "gdrive" ? "วิดีโอ Google Drive" : "สื่อจากลิงก์";
      App.toast(`✅ เพิ่ม${label}ลงในคำถามแล้ว`, "success");
    },

    addMediaByUrl() {
      this.openMediaUrlModal();
    },

    removeMedia(idx) {
      this.currentQ.media.splice(idx, 1);
      this.isDirty = true;
      this.render();
    },

    insertClinicalTemplate() {
      const q = this.currentQ;
      const tpl = "CC (อาการสำคัญ): \nPI (ประวัติปัจจุบัน): \nVital Signs: BP / mmHg, HR  bpm, RR /min, BT °C, SpO2 %\nPE / Labs: ";
      q.clinical_info = q.clinical_info ? q.clinical_info + "\n" + tpl : tpl;
      this.isDirty = true;
      this.render();
    },

    async saveQuiz(startLiveAfter = false) {
      if (!this.validateAllQuestions()) return;

      const payload = {
        title: (this.title || "").trim() || "ควิซไม่มีชื่อ",
        description: this.description || "",
        questions: this.questions,
      };

      try {
        const res = await window.FB.saveQuiz(this.quizId, payload);
        this.quizId = res.id;
        this.isDirty = false;
        App.toast("💾 บันทึกเรียบร้อยแล้ว!", "success");
        if (startLiveAfter) {
          App.startLiveHost(this.quizId);
        }
      } catch (err) {
        App.toast(err.message, "error");
      }
    },

    // ------------------ Page-by-Page PDF Slide Importer Modal ------------------

    openPdfModal() {
      this.pdfState = null;
      this.pdfBusy = false;
      const dlg = document.getElementById("pdf-import-dialog");
      if (!dlg) return;
      this.renderPdfModalBody();
      dlg.showModal();
    },

    closePdfModal() {
      if (this.pdfBusy) return;
      const dlg = document.getElementById("pdf-import-dialog");
      if (dlg && dlg.open) dlg.close();
    },

    async handlePdfFile(file) {
      if (!file || this.pdfBusy) return;
      this.pdfBusy = true;
      const statusEl = document.getElementById("pdf-parse-status");
      if (statusEl) statusEl.innerHTML = `⏳ กำลังเปิดไฟล์ <strong>${escapeHtml(file.name)}</strong>...`;

      try {
        this.pdfState = await QuizPDFImport.loadPdfPreviews(file, (cur, total) => {
          if (statusEl) {
            statusEl.innerHTML = `⏳ กำลังสร้างพรีวิวหน้า PDF: <strong>${cur} / ${total} หน้า</strong>`;
          }
        });
        if (statusEl) {
          statusEl.innerHTML = `✅ โหลดไฟล์ <strong>${escapeHtml(file.name)}</strong> สำเร็จ! ทั้งหมด <strong>${this.pdfState.totalPages} หน้า</strong> — คลิกเลือกหน้าที่ต้องการนำเข้าเป็นสไลด์`;
        }
        this.renderPdfPreviewGrid();
      } catch (err) {
        if (statusEl) statusEl.innerHTML = `<span style="color:#e11d48">❌ ${escapeHtml(err.message)}</span>`;
      } finally {
        this.pdfBusy = false;
      }
    },

    togglePdfPageSelection(pageNum) {
      if (!this.pdfState || this.pdfBusy) return;
      const p = this.pdfState.pages.find((x) => x.pageNum === pageNum);
      if (p) p.selected = !p.selected;
      this.renderPdfPreviewGrid();
    },

    selectAllPdfPages(flag) {
      if (!this.pdfState || this.pdfBusy) return;
      this.pdfState.pages.forEach((p) => (p.selected = flag));
      this.renderPdfPreviewGrid();
    },

    async commitPdfSlides() {
      if (!this.pdfState || this.pdfBusy) {
        App.toast("กรุณาเลือกไฟล์ PDF ก่อน", "warning");
        return;
      }
      const chosen = this.pdfState.pages.filter((p) => p.selected).map((p) => p.pageNum);
      if (!chosen.length) {
        App.toast("กรุณาเลือกหน้า PDF อย่างน้อย 1 หน้า", "warning");
        return;
      }

      this.pdfBusy = true;
      const statusEl = document.getElementById("pdf-parse-status");
      const commitBtn = document.getElementById("btn-commit-pdf-slides");
      if (commitBtn) {
        commitBtn.disabled = true;
        commitBtn.textContent = "⏳ กำลังนำเข้าสไลด์ PDF...";
      }

      try {
        const slides = await QuizPDFImport.exportSelectedPagesAsSlides(
          this.pdfState.pdfDoc,
          this.pdfState.filename,
          chosen,
          (cur, total, pageNum) => {
            if (statusEl) {
              statusEl.innerHTML = `📤 กำลังนำเข้าหน้า PDF ความละเอียดสูง (${cur}/${total} — หน้า ${pageNum})...`;
            }
          }
        );

        // Replace empty initial slide if user hasn't typed anything yet
        const isSingleEmpty =
          this.questions.length === 1 &&
          this.questions[0].type !== "pdf_slide" &&
          !this.questions[0].question.trim() &&
          !this.questions[0].options.some((o) => o.text.trim() || o.is_correct);

        if (isSingleEmpty) {
          this.questions = slides;
          this.activeIndex = 0;
        } else {
          const insertPos = this.activeIndex + 1;
          this.questions.splice(insertPos, 0, ...slides);
          this.activeIndex = insertPos;
        }

        if (this.title === "ควิซใหม่ของฉัน" || !this.title.trim()) {
          this.title = this.pdfState.filename.replace(/\.pdf$/i, "");
        }

        this.isDirty = true;
        this.pdfBusy = false;
        this.closePdfModal();
        this.render();
        App.toast(`📄 นำเข้าสไลด์ PDF จำนวน ${slides.length} หน้าเรียบร้อยแล้ว! กดปุ่ม +❓ เพื่อแทรกคำถามระหว่างหน้าได้เลย`, "success");
      } catch (err) {
        this.pdfBusy = false;
        if (commitBtn) {
          commitBtn.disabled = false;
          commitBtn.textContent = "✨ นำเข้าหน้า PDF เป็นสไลด์";
        }
        App.toast(err.message, "error");
      }
    },

    renderPdfModalBody() {
      const body = document.getElementById("pdf-modal-body");
      if (!body) return;
      body.innerHTML = `
        <div class="pdf-dropzone" id="pdf-dropzone">
          <div style="font-size:40px;margin-bottom:6px;">📄</div>
          <div style="font-weight:700;font-size:16.5px;color:#5c469c;">ลากไฟล์ .pdf มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์</div>
          <div style="font-size:13.5px;color:#6e648a;margin-top:4px;">นำเข้าไฟล์ PDF แยกเป็นทีละหน้าสไลด์ (ไม่แปลงเป็นคำถาม) เพื่อให้คุณแทรกคำถามคั่นระหว่างหน้าได้อิสระ</div>
          <input type="file" id="pdf-file-input" accept=".pdf,application/pdf" class="hidden" />
        </div>
        <div id="pdf-parse-status" style="margin:12px 0;font-size:14px;font-weight:600;color:#5c469c;"></div>
        <div id="pdf-preview-grid-wrap"></div>
      `;

      const dropzone = document.getElementById("pdf-dropzone");
      const fileInput = document.getElementById("pdf-file-input");
      dropzone.addEventListener("click", () => fileInput.click());
      fileInput.addEventListener("change", (e) => {
        if (e.target.files[0]) this.handlePdfFile(e.target.files[0]);
      });
      dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropzone.classList.add("dragover");
      });
      dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
      dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropzone.classList.remove("dragover");
        if (e.dataTransfer.files[0]) this.handlePdfFile(e.dataTransfer.files[0]);
      });

      this.renderPdfPreviewGrid();
    },

    renderPdfPreviewGrid() {
      const wrap = document.getElementById("pdf-preview-grid-wrap");
      const commitBtn = document.getElementById("btn-commit-pdf-slides");
      if (!wrap) return;

      if (!this.pdfState) {
        wrap.innerHTML = "";
        if (commitBtn) commitBtn.textContent = "✨ นำเข้าหน้า PDF เป็นสไลด์";
        return;
      }

      const selectedCnt = this.pdfState.pages.filter((p) => p.selected).length;
      if (commitBtn) commitBtn.textContent = `✨ นำเข้าหน้า PDF (${selectedCnt} หน้า)`;

      wrap.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
          <div style="font-size:13.5px;font-weight:700;color:#2d234a;">
            เลือกแล้ว ${selectedCnt} / ${this.pdfState.totalPages} หน้า
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-outline btn-sm" onclick="Studio.selectAllPdfPages(true)">☑️ เลือกทุกหน้า</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="Studio.selectAllPdfPages(false)">⬜ ยกเลิกทั้งหมด</button>
          </div>
        </div>
        <div class="pdf-pages-grid">
          ${this.pdfState.pages
            .map(
              (p) => `
            <div class="pdf-page-pick ${p.selected ? "selected" : ""}" onclick="Studio.togglePdfPageSelection(${p.pageNum})">
              <div class="pdf-page-check">${p.selected ? "✔️" : ""}</div>
              <img src="${p.thumbUrl}" alt="Page ${p.pageNum}" />
              <div class="pdf-page-num">หน้า ${p.pageNum}</div>
            </div>`
            )
            .join("")}
        </div>
      `;
    },

    // ------------------ Main Studio Render ------------------

    render() {
      const q = this.currentQ;
      const isPdf = q.type === "pdf_slide";
      const valid = isQuestionValid(q);
      const isMultiple = q.type === "multiple_answer" || q.answer_mode === "multiple";
      const quizCount = this.questions.filter((x) => x.type !== "pdf_slide").length;
      const pdfCount = this.questions.filter((x) => x.type === "pdf_slide").length;

      this.container.innerHTML = `
        <div class="studio-shell">
          <!-- Studio Top Bar -->
          <header class="studio-topbar">
            <div class="studio-title-wrap">
              <button class="btn btn-outline btn-sm" id="btn-studio-back">← กลับ Library</button>
              <input class="studio-title-input" id="studio-quiz-title" value="${escapeHtml(this.title)}" placeholder="ตั้งชื่อชุดสไลด์ / ควิซของคุณ..." />
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span style="font-size:12.5px;color:#6e648a;font-weight:600;padding:0 6px;">
                ${pdfCount ? `📄 ${pdfCount} หน้า PDF • ` : ""}❓ ${quizCount} คำถาม
              </span>
              <button class="btn btn-outline btn-sm" id="btn-open-pdf-top">📄 Import PDF</button>
              <button class="btn btn-blue btn-sm" id="btn-studio-save">💾 บันทึก</button>
              <button class="btn btn-green btn-sm" id="btn-studio-host">▶️ บันทึก & สร้างห้อง (Host)</button>
            </div>
          </header>

          <!-- 3-Pane Studio Workspace -->
          <div class="studio-workspace">
            <!-- LEFT: Slide Navigator -->
            <aside class="studio-slides">
              <div class="slides-list" id="studio-slides-list">
                ${this.questions
                  .map((slide, idx) => {
                    if (slide.type === "pdf_slide") {
                      return `
                      <div class="slide-thumb pdf-thumb ${idx === this.activeIndex ? "active" : ""}" data-slide-idx="${idx}">
                        <div class="slide-thumb-header">
                          <span style="color:#5c469c;">${idx + 1} 📄 หน้า PDF</span>
                          <div class="slide-thumb-actions">
                            <button type="button" class="slide-icon-btn" title="แทรกคำถามต่อจากหน้านี้" onclick="Studio.insertQuestionAfter(${idx}, event)">➕</button>
                            <button type="button" class="slide-icon-btn" title="เลื่อนขึ้น" onclick="Studio.moveSlide(${idx}, -1, event)">⬆️</button>
                            <button type="button" class="slide-icon-btn" title="เลื่อนลง" onclick="Studio.moveSlide(${idx}, 1, event)">⬇️</button>
                            <button type="button" class="slide-icon-btn" title="ลบ" onclick="Studio.deleteSlide(${idx}, event)">🗑️</button>
                          </div>
                        </div>
                        <div class="slide-mini-card" style="padding:4px;">
                          <img src="${escapeHtml(slide.pdf_image)}" alt="PDF slide" style="width:100%;height:78px;object-fit:contain;background:#fff;border-radius:5px;display:block;" />
                        </div>
                      </div>`;
                    }

                    const slideValid = isQuestionValid(slide);
                    const imgCnt = (slide.media || []).filter((m) => m.kind !== "video" && m.kind !== "embed").length;
                    const vidCnt = (slide.media || []).filter((m) => m.kind === "video" || m.kind === "embed").length;
                    const hasClin = Boolean((slide.clinical_info || "").trim());
                    return `
                    <div class="slide-thumb ${idx === this.activeIndex ? "active" : ""} ${!slideValid && idx === this.activeIndex && this.highlightMissing ? "invalid" : ""}" data-slide-idx="${idx}">
                      <div class="slide-thumb-header">
                        <span>${idx + 1} ❓ ควิซ ${slideValid ? "" : '<span title="ยังไม่เลือกคำตอบถูก" style="color:#f97316;">⚠️</span>'}</span>
                        <div class="slide-thumb-actions">
                          <button type="button" class="slide-icon-btn" title="เลื่อนขึ้น" onclick="Studio.moveSlide(${idx}, -1, event)">⬆️</button>
                          <button type="button" class="slide-icon-btn" title="เลื่อนลง" onclick="Studio.moveSlide(${idx}, 1, event)">⬇️</button>
                          <button type="button" class="slide-icon-btn" title="ทำสำเนา" onclick="Studio.duplicateSlide(${idx}, event)">📋</button>
                          <button type="button" class="slide-icon-btn" title="ลบ" onclick="Studio.deleteSlide(${idx}, event)">🗑️</button>
                        </div>
                      </div>
                      <div class="slide-mini-card">
                        <div class="slide-mini-q">${escapeHtml(slide.question || "พิมพ์คำถาม...")}</div>
                        <div class="slide-mini-mid">
                          <span class="slide-time-pill" title="จำกัดเวลา">(${formatShortTime(slide.time_limit)})</span>
                          <span class="slide-media-badge">
                            ${hasClin ? '<span title="มีข้อมูล Clinical">🩺</span>' : ""}
                            ${imgCnt ? `<span title="รูปภาพ ${imgCnt} ไฟล์">🖼️${imgCnt}</span>` : ""}
                            ${vidCnt ? `<span title="วิดีโอ ${vidCnt} ไฟล์">🎬${vidCnt}</span>` : ""}
                            ${!imgCnt && !vidCnt ? '<span style="opacity:.45">🖼️</span>' : ""}
                          </span>
                        </div>
                        <div class="slide-mini-bars">
                          ${slide.type === "short_answer"
                            ? `<div class="slide-mini-bar ${slideValid ? "correct" : ""}" style="grid-column:span 2;background:#8b72e8;"></div>`
                            : (slide.options || [])
                                .slice(0, 6)
                                .map(
                                  (opt, oi) =>
                                    `<div class="slide-mini-bar ${opt.is_correct ? "correct" : ""}" style="background:${OPTION_META[oi]?.color || "#94a3b8"}"></div>`
                                )
                                .join("")}
                        </div>
                      </div>
                    </div>`;
                  })
                  .join("")}
              </div>
              <div class="slides-footer">
                <button class="btn btn-primary btn-sm" id="btn-add-slide">+ แทรกคำถาม</button>
                <button class="btn btn-orange btn-sm" id="btn-magic-pdf">📄 Import PDF</button>
              </div>
            </aside>

            <!-- CENTER: Working Canvas -->
            <main class="studio-canvas">
              ${
                isPdf
                  ? `
                  <div style="max-width:860px;margin:0 auto;display:flex;flex-direction:column;gap:14px;">
                    <div style="background:#fff;border:1.5px solid var(--border);border-radius:16px;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;box-shadow:var(--shadow-sm);">
                      <div style="flex:1;min-width:200px;">
                        <div style="font-size:12px;font-weight:700;color:#8b72e8;margin-bottom:4px;">📄 สไลด์เนื้อหา PDF (หน้าที่ ${this.activeIndex + 1} / ${this.questions.length})</div>
                        <input class="input" id="studio-pdf-slide-title" value="${escapeHtml(q.slide_title || "")}" placeholder="ชื่อสไลด์ (ไม่บังคับ)..." style="font-weight:600;" />
                      </div>
                      <button type="button" class="btn btn-green" id="btn-insert-q-canvas">
                        ➕ แทรกคำถามต่อจากหน้านี้
                      </button>
                    </div>

                    <div style="background:#fff;border:2px solid #fff;border-radius:18px;padding:14px;box-shadow:var(--shadow-md);text-align:center;">
                      <img src="${escapeHtml(q.pdf_image)}" alt="PDF Slide" style="max-width:100%;max-height:66vh;border-radius:10px;display:block;margin:0 auto;border:1px solid var(--border);" />
                    </div>
                  </div>`
                  : `
                  ${
                    this.validationAlert
                      ? `<div class="validation-banner" role="alert">
                          <span style="font-size:24px;">🛡️</span>
                          <div>
                            <div>${escapeHtml(this.validationAlert)}</div>
                            <div style="font-size:12.5px;font-weight:500;color:#c2410c;margin-top:2px;">กฎบังคับ: ต้องกำหนดคำตอบที่ถูกต้องก่อนจึงจะสลับหน้า เพิ่มข้อใหม่ บันทึก หรือเริ่มเกมได้</div>
                          </div>
                        </div>`
                      : ""
                  }

                  <!-- Question Text (No Character Limit) -->
                  <div class="question-input-card">
                    <textarea class="question-textarea" id="studio-q-text" placeholder="พิมพ์คำถามหรือโจทย์เคสของคุณที่นี่ (ไม่จำกัดความยาวตัวอักษร)...">${escapeHtml(q.question)}</textarea>
                    <div class="no-limit-tag">
                      <span>สไลด์ที่ ${this.activeIndex + 1} / ${this.questions.length} (คำถามควิซ)</span>
                      <span>∞ ไม่จำกัดตัวอักษร (${(q.question || "").length.toLocaleString()} ตัวอักษร)</span>
                    </div>
                  </div>

                  <!-- Optional Clinical Information Card -->
                  <div class="clinical-card">
                    <div class="clinical-header">
                      <div class="clinical-title">🩺 ข้อมูล Clinical เพิ่มเติม (ไม่บังคับ — ประวัติ, Vital signs, อาการสำคัญ)</div>
                      <button type="button" class="btn btn-outline btn-sm" id="btn-clinical-tpl" style="font-size:12px;padding:4px 10px;">+ แทรกแบบฟอร์มเคส</button>
                    </div>
                    <textarea class="clinical-textarea" id="studio-clinical-text" placeholder="เช่น CC: เจ็บหน้าอก 1 ชม. | Vital signs: BP 100/60, HR 110, RR 24, SpO2 95% | PE / Labs...">${escapeHtml(q.clinical_info || "")}</textarea>
                  </div>

                  <!-- Unlimited Media Box -->
                  <div class="media-box" id="studio-media-dropzone">
                    <div style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;">
                      <span style="font-size:22px;">🖼️🎬</span>
                      <span style="font-weight:600;color:#463a68;">กล่องสื่อประกอบ (เพิ่มรูปภาพหรือคลิปวิดีโอได้ไม่จำกัด)</span>
                      <button type="button" class="btn btn-outline btn-sm" id="btn-upload-media">📁 อัปโหลดรูปภาพ</button>
                      <button type="button" class="btn btn-primary btn-sm" id="btn-url-media">🎬 วางลิงก์ YouTube / Google Drive</button>
                      <input type="file" id="studio-media-input" accept="image/*,video/*" multiple class="hidden" />
                    </div>
                    ${
                      q.media && q.media.length
                        ? `<div class="media-gallery">
                            ${q.media
                              .map(
                                (m, mi) => `
                              <div class="media-item">
                                ${
                                  m.kind === "embed"
                                    ? `<iframe src="${escapeHtml(m.url)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe>`
                                    : m.kind === "video"
                                    ? `<video src="${escapeHtml(m.url)}" controls preload="metadata"></video>`
                                    : `<img src="${escapeHtml(m.url)}" alt="${escapeHtml(m.name || "media")}" loading="lazy" />`
                                }
                                <button type="button" class="media-remove-btn" title="ลบสื่อนี้" onclick="Studio.removeMedia(${mi})">✕</button>
                              </div>`
                              )
                              .join("")}
                          </div>`
                        : `<div style="font-size:12.5px;color:#6c8489;margin-top:6px;">อัปโหลดรูปภาพ (EKG, CXR, CT) ได้ฟรีไม่จำกัด • หรือกดปุ่ม <strong>🎬 วางลิงก์ YouTube / Google Drive</strong> เพื่อใส่คลิป Echo/Ultrasound ฟรี!</div>`
                    }
                  </div>

                  <!-- Answer Grid (4-6 Pastel Colors or Short Answer) -->
                  <section id="studio-answers-section">
                    ${
                      q.type === "short_answer"
                        ? `
                        <div style="background:#fff;border:2px solid ${this.highlightMissing && !valid ? "#f97316" : "#8b72e8"};border-radius:14px;padding:18px;">
                          <div style="font-weight:700;font-size:15px;margin-bottom:10px;color:#5c469c;">✍️ คำตอบที่ยอมรับว่าถูกต้อง (Short Answer — ไม่สนตัวพิมพ์เล็ก/ใหญ่)</div>
                          <div style="display:flex;flex-direction:column;gap:8px;">
                            ${(q.accepted_answers || [""])
                              .map(
                                (ans, ai) => `
                              <div style="display:flex;gap:8px;align-items:center;">
                                <input class="input ${this.highlightMissing && !valid && ai === 0 ? "pulse-missing-answer" : ""}" data-short-idx="${ai}" value="${escapeHtml(ans)}" placeholder="พิมพ์คำตอบที่ถูกต้อง เช่น Epinephrine หรือ Adrenaline" />
                                ${
                                  (q.accepted_answers || []).length > 1
                                    ? `<button type="button" class="btn btn-outline btn-sm" onclick="Studio.removeShortAns(${ai})">🗑️</button>`
                                    : ""
                                }
                              </div>`
                              )
                              .join("")}
                          </div>
                          <button type="button" class="btn btn-outline btn-sm" style="margin-top:10px;" id="btn-add-short-ans">+ เพิ่มคำตอบที่ยอมรับได้อีก</button>
                        </div>`
                        : `
                        <div class="answers-grid">
                          ${q.options
                            .map((opt, oi) => {
                              const meta = OPTION_META[oi] || OPTION_META[0];
                              const filled = Boolean((opt.text || "").trim());
                              const pulse = this.highlightMissing && !valid;
                              return `
                              <div class="answer-tile color-${oi} ${filled ? "filled" : ""}">
                                <div class="answer-shape">${meta.shape}</div>
                                <input
                                  class="answer-input"
                                  data-opt-idx="${oi}"
                                  value="${escapeHtml(opt.text)}"
                                  placeholder="${meta.label}..."
                                />
                                <div class="answer-check-wrap">
                                  ${
                                    oi >= 4 && q.type !== "true_false"
                                      ? `<button type="button" title="ลบตัวเลือกนี้" style="color:${filled ? "#fff" : "#64748b"};font-size:14px;padding:4px;" onclick="Studio.removeOptionChoice(${oi})">✕</button>`
                                      : ""
                                  }
                                  <button
                                    type="button"
                                    class="correct-circle-btn ${opt.is_correct ? "is-correct" : ""} ${pulse ? "pulse-missing-answer" : ""}"
                                    title="${opt.is_correct ? "คำตอบที่ถูกต้อง" : "คลิกเพื่อตั้งเป็นคำตอบที่ถูกต้อง"}"
                                    onclick="Studio.toggleCorrect(${oi})"
                                  >${opt.is_correct ? "✔️" : ""}</button>
                                </div>
                              </div>`;
                            })
                            .join("")}
                        </div>
                        ${
                          q.type !== "true_false" && q.options.length < 6
                            ? `<div style="margin-top:12px;text-align:center;">
                                <button type="button" class="btn btn-outline" id="btn-add-choice" style="border-style:dashed;border-color:#8b72e8;color:#5c469c;">
                                  ★ เพิ่มคำตอบ (เพิ่มตัวเลือกข้อที่ ${q.options.length + 1})
                                </button>
                              </div>`
                            : ""
                        }
                        <div style="margin-top:8px;font-size:12.5px;color:#6e648a;text-align:center;">
                          ${isMultiple ? "โหมดเลือกหลายคำตอบ: สามารถติ๊กวงกลมถูก (✔️) ได้มากกว่า 1 ข้อ" : "โหมดเลือกข้อเดียว: คลิกวงกลม (🔘 / ✔️) ด้านขวาของตัวเลือกเพื่อกำหนดคำตอบที่ถูกต้อง"}
                        </div>`
                    }
                  </section>`
              }
            </main>

            <!-- RIGHT: Properties Panel -->
            <aside class="studio-properties">
              ${
                isPdf
                  ? `
                  <div style="font-size:15px;font-weight:800;color:#2d234a;border-bottom:1px solid var(--border);padding-bottom:10px;">
                    📄 คุณสมบัติหน้า PDF
                  </div>
                  <div style="background:#f8f5ff;border:1.5px solid #e9e2f8;border-radius:12px;padding:14px;font-size:13px;line-height:1.55;color:#4c3e73;">
                    <strong>สไลด์นำเสนอจากไฟล์ PDF</strong><br/>
                    หน้านี้จะแสดงเต็มจอบนหน้าจอผู้สอนระหว่าง Live Session (ไม่จับเวลาและไม่คิดคะแนน) เพื่อให้ผู้สอนบรรยายและกดเลื่อนไปยังหน้าถัดไปหรือคำถามที่แทรกไว้ได้ทันที
                  </div>
                  <button type="button" class="btn btn-green" id="btn-prop-insert-q" style="width:100%;">
                    ➕ แทรกคำถามต่อจากหน้านี้
                  </button>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                    <button type="button" class="btn btn-outline btn-sm" onclick="Studio.moveSlide(${this.activeIndex}, -1)">⬆️ เลื่อนขึ้น</button>
                    <button type="button" class="btn btn-outline btn-sm" onclick="Studio.moveSlide(${this.activeIndex}, 1)">⬇️ เลื่อนลง</button>
                  </div>
                  <button type="button" class="btn btn-outline btn-sm" style="color:#e11d48;border-color:#fecdd3;" onclick="Studio.deleteSlide(${this.activeIndex})">
                    🗑️ ลบหน้า PDF นี้
                  </button>`
                  : `
                  <div style="font-size:15px;font-weight:800;color:#2d234a;border-bottom:1px solid var(--border);padding-bottom:10px;">
                    ⚙️ คุณสมบัติคำถาม
                  </div>

                  <!-- Question Type -->
                  <div class="prop-group">
                    <label class="prop-label">🧩 ประเภทคำถาม</label>
                    <select class="select" id="prop-qtype">
                      <option value="multiple_choice" ${q.type === "multiple_choice" ? "selected" : ""}>Multiple choice (ปรนัย)</option>
                      <option value="true_false" ${q.type === "true_false" ? "selected" : ""}>True / False (จริง / เท็จ)</option>
                      <option value="multiple_answer" ${q.type === "multiple_answer" ? "selected" : ""}>Multiple answer (ตอบได้หลายข้อ)</option>
                      <option value="short_answer" ${q.type === "short_answer" ? "selected" : ""}>Short answer (พิมพ์คำตอบสั้น)</option>
                    </select>
                  </div>

                  <!-- Time Limit -->
                  <div class="prop-group">
                    <label class="prop-label">⏱️ จำกัดเวลา</label>
                    <select class="select" id="prop-time">
                      ${TIME_OPTIONS.map((t) => `<option value="${t.val}" ${Number(q.time_limit) === t.val ? "selected" : ""}>${t.label}</option>`).join("")}
                    </select>
                    <button type="button" class="btn btn-outline btn-sm" id="btn-apply-time-all" style="width:100%;">
                      ⏱️ ใช้กับคำถามทุกข้อ (${quizCount} ข้อ)
                    </button>
                  </div>

                  <!-- Points -->
                  <div class="prop-group">
                    <label class="prop-label">⚡ คะแนน (Points)</label>
                    <select class="select" id="prop-points">
                      <option value="standard" ${q.points_mode === "standard" ? "selected" : ""}>มาตรฐาน (Standard — 1,000 + โบนัส)</option>
                      <option value="double" ${q.points_mode === "double" ? "selected" : ""}>2x คะแนน (Double points)</option>
                      <option value="none" ${q.points_mode === "none" ? "selected" : ""}>ไม่มีคะแนน (None — 0 คะแนน)</option>
                    </select>
                    <div style="font-size:11.5px;color:#6e648a;background:#f8f5ff;padding:8px 10px;border-radius:8px;line-height:1.45;">
                      💡 <strong>สูตรคิดคะแนน:</strong> ตอบถูกฐาน 1,000 + ความเร็วสูงสุด +500 + คอมโบ Streak 🔥 สูงสุด +250
                    </div>
                  </div>

                  <!-- Answer Mode -->
                  ${
                    q.type !== "short_answer" && q.type !== "true_false"
                      ? `
                      <div class="prop-group">
                        <label class="prop-label">🔘 ตัวเลือกคำตอบ</label>
                        <div class="prop-btn-grid">
                          <button type="button" class="prop-option-btn ${!isMultiple ? "active" : ""}" id="btn-mode-single">เลือกข้อเดียว<br/><span style="font-size:11px;opacity:.8">(Single)</span></button>
                          <button type="button" class="prop-option-btn ${isMultiple ? "active" : ""}" id="btn-mode-multi">เลือกหลายข้อ<br/><span style="font-size:11px;opacity:.8">(Multiple)</span></button>
                        </div>
                      </div>`
                      : ""
                  }

                  <!-- Validation Status Box -->
                  <div style="margin-top:auto;padding:12px;border-radius:10px;border:1.5px solid ${valid ? "#86efac" : "#fdba74"};background:${valid ? "#f0fdf4" : "#fff7ed"};font-size:12.5px;">
                    <div style="font-weight:700;color:${valid ? "#166534" : "#c2410c"};">
                      ${valid ? "✅ ข้อนี้กำหนดคำตอบถูกต้องแล้ว" : "🛡️ ยังไม่ได้กำหนดคำตอบที่ถูกต้อง"}
                    </div>
                    <div style="color:#475569;margin-top:3px;">
                      ${valid ? "พร้อมสลับหน้า เพิ่มข้อใหม่ หรือบันทึกได้ทันที" : "จำเป็นต้องเลือกอย่างน้อย 1 คำตอบก่อนไปหน้าต่อไป"}
                    </div>
                  </div>`
              }
            </aside>
          </div>
        </div>

        <!-- Media URL (YouTube / Google Drive / Direct Video or Image) Dialog -->
        <dialog id="media-url-dialog" class="ql-modal" style="width:min(540px,94vw);">
          <div class="modal-header">
            <h2>🎬 เพิ่มวิดีโอจาก YouTube / Google Drive</h2>
            <button type="button" style="color:#fff;font-size:20px;" onclick="Studio.closeMediaUrlModal()">✕</button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label>วางลิงก์วิดีโอหรือรูปภาพ (URL)</label>
              <input class="input" id="inp-media-url" placeholder="https://youtu.be/... หรือ https://drive.google.com/file/d/.../view" />
            </div>
            <div style="background:#f5fdfb;border:1.5px solid #d5f3eb;border-radius:12px;padding:12px 14px;font-size:13px;color:#2d4347;line-height:1.6;">
              <div><strong>📌 วิธีใช้วิดีโอฟรี 100% (ไม่ต้องผูกบัตร Firebase):</strong></div>
              <div>• <strong>YouTube:</strong> อัปโหลดคลิปแล้วตั้งค่าเป็น <em>ไม่เป็นสาธารณะ (Unlisted)</em> → คัดลอกลิงก์มาวางได้เลย (รองรับทั้ง <code>youtube.com/watch?v=...</code>, <code>youtu.be/...</code>, <code>shorts</code>)</div>
              <div>• <strong>Google Drive:</strong> อัปโหลดไฟล์ MP4 → กด <em>แชร์</em> ตั้งเป็น <em>ทุกคนที่มีลิงก์ (Anyone with the link)</em> → คัดลอกลิงก์มาวางได้เลย</div>
              <div>• <strong>ลิงก์ตรง:</strong> รองรับลิงก์ไฟล์ <code>.mp4</code>, <code>.webm</code>, <code>.jpg</code>, <code>.png</code> ด้วยเช่นกัน</div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline" onclick="Studio.closeMediaUrlModal()">ยกเลิก</button>
            <button type="button" class="btn btn-primary" onclick="Studio.commitMediaUrl()">✅ เพิ่มลงคำถาม</button>
          </div>
        </dialog>

        <!-- Page-by-Page PDF Slide Import Dialog -->
        <dialog id="pdf-import-dialog" class="ql-modal">
          <div class="modal-header">
            <h2>📄 นำเข้าไฟล์ PDF เป็นหน้าสไลด์</h2>
            <button type="button" style="color:#fff;font-size:20px;" onclick="Studio.closePdfModal()">✕</button>
          </div>
          <div class="modal-body" id="pdf-modal-body"></div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline" onclick="Studio.closePdfModal()">ยกเลิก</button>
            <button type="button" class="btn btn-primary" id="btn-commit-pdf-slides" onclick="Studio.commitPdfSlides()">✨ นำเข้าหน้า PDF เป็นสไลด์</button>
          </div>
        </dialog>
      `;

      this.bindEvents();
    },

    removeShortAns(idx) {
      this.currentQ.accepted_answers.splice(idx, 1);
      this.isDirty = true;
      this.render();
    },

    bindEvents() {
      const q = this.currentQ;

      document.getElementById("btn-studio-back").addEventListener("click", () => App.navigate("library"));
      document.getElementById("btn-open-pdf-top").addEventListener("click", () => this.openPdfModal());
      document.getElementById("btn-magic-pdf").addEventListener("click", () => this.openPdfModal());
      document.getElementById("btn-add-slide").addEventListener("click", () => this.insertQuestionAfter(this.activeIndex));
      document.getElementById("btn-studio-save").addEventListener("click", () => this.saveQuiz(false));
      document.getElementById("btn-studio-host").addEventListener("click", () => this.saveQuiz(true));

      document.getElementById("studio-quiz-title").addEventListener("input", (e) => {
        this.title = e.target.value;
        this.isDirty = true;
      });

      document.querySelectorAll(".slide-thumb").forEach((el) => {
        el.addEventListener("click", () => {
          const idx = Number(el.dataset.slideIdx);
          this.selectSlide(idx);
        });
      });

      if (q.type === "pdf_slide") {
        const titleInp = document.getElementById("studio-pdf-slide-title");
        if (titleInp) {
          titleInp.addEventListener("input", (e) => {
            q.slide_title = e.target.value;
            this.isDirty = true;
          });
        }
        const insCanvas = document.getElementById("btn-insert-q-canvas");
        if (insCanvas) insCanvas.addEventListener("click", () => this.insertQuestionAfter(this.activeIndex));
        const insProp = document.getElementById("btn-prop-insert-q");
        if (insProp) insProp.addEventListener("click", () => this.insertQuestionAfter(this.activeIndex));
        return;
      }

      // Question text & live count
      const qTa = document.getElementById("studio-q-text");
      qTa.addEventListener("input", (e) => {
        q.question = e.target.value;
        this.isDirty = true;
        const thumbQ = this.container.querySelector(`.slide-thumb[data-slide-idx="${this.activeIndex}"] .slide-mini-q`);
        if (thumbQ) thumbQ.textContent = q.question || "พิมพ์คำถาม...";
        const tag = this.container.querySelector(".no-limit-tag span:last-child");
        if (tag) tag.textContent = `∞ ไม่จำกัดตัวอักษร (${q.question.length.toLocaleString()} ตัวอักษร)`;
      });

      // Clinical info
      document.getElementById("studio-clinical-text").addEventListener("input", (e) => {
        q.clinical_info = e.target.value;
        this.isDirty = true;
      });
      document.getElementById("btn-clinical-tpl").addEventListener("click", () => this.insertClinicalTemplate());

      // Media uploads
      const mediaDrop = document.getElementById("studio-media-dropzone");
      const mediaInp = document.getElementById("studio-media-input");
      document.getElementById("btn-upload-media").addEventListener("click", () => mediaInp.click());
      document.getElementById("btn-url-media").addEventListener("click", () => this.addMediaByUrl());
      const urlInp = document.getElementById("inp-media-url");
      if (urlInp) {
        urlInp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            this.commitMediaUrl();
          }
        });
      }
      mediaInp.addEventListener("change", (e) => this.uploadMediaFiles(e.target.files));
      mediaDrop.addEventListener("dragover", (e) => {
        e.preventDefault();
        mediaDrop.classList.add("dragover");
      });
      mediaDrop.addEventListener("dragleave", () => mediaDrop.classList.remove("dragover"));
      mediaDrop.addEventListener("drop", (e) => {
        e.preventDefault();
        mediaDrop.classList.remove("dragover");
        this.uploadMediaFiles(e.dataTransfer.files);
      });

      // Option text inputs
      document.querySelectorAll(".answer-input").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          const oi = Number(e.target.dataset.optIdx);
          q.options[oi].text = e.target.value;
          this.isDirty = true;
          const tile = e.target.closest(".answer-tile");
          if (tile) tile.classList.toggle("filled", Boolean(e.target.value.trim()));
        });
      });

      const addChoiceBtn = document.getElementById("btn-add-choice");
      if (addChoiceBtn) addChoiceBtn.addEventListener("click", () => this.addOptionChoice());

      // Short answer inputs
      document.querySelectorAll("[data-short-idx]").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          const ai = Number(e.target.dataset.shortIdx);
          q.accepted_answers[ai] = e.target.value;
          this.isDirty = true;
          if (isQuestionValid(q) && this.highlightMissing) {
            this.validationAlert = null;
            this.highlightMissing = false;
            this.render();
          }
        });
      });
      const addShortBtn = document.getElementById("btn-add-short-ans");
      if (addShortBtn) {
        addShortBtn.addEventListener("click", () => {
          q.accepted_answers.push("");
          this.render();
        });
      }

      // Properties
      document.getElementById("prop-qtype").addEventListener("change", (e) => this.setQuestionType(e.target.value));
      document.getElementById("prop-time").addEventListener("change", (e) => {
        q.time_limit = Number(e.target.value);
        this.isDirty = true;
        this.render();
      });
      document.getElementById("btn-apply-time-all").addEventListener("click", () => this.applyTimeToAll());
      document.getElementById("prop-points").addEventListener("change", (e) => {
        q.points_mode = e.target.value;
        this.isDirty = true;
      });

      const btnSingle = document.getElementById("btn-mode-single");
      const btnMulti = document.getElementById("btn-mode-multi");
      if (btnSingle) btnSingle.addEventListener("click", () => this.setAnswerMode("single"));
      if (btnMulti) btnMulti.addEventListener("click", () => this.setAnswerMode("multiple"));
    },
  };

  global.Studio = Studio;
  global.OPTION_META = OPTION_META;
})(window);
