/**
 * QuizLive Studio — Serverless Firebase Backend (Auth + Firestore + Optional Storage)
 * Runs 100% statically on GitHub Pages with zero Python/Node server required!
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signInAnonymously,
  updateProfile,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-storage.js";

const cfg = window.FIREBASE_CONFIG || {};
const isConfigured = Boolean(
  cfg.apiKey &&
  cfg.projectId &&
  !String(cfg.apiKey).includes("PASTE_YOUR") &&
  !String(cfg.projectId).includes("PASTE_YOUR")
);

let app = null;
let auth = null;
let db = null;
let storage = null;

if (isConfigured) {
  app = initializeApp(cfg);
  auth = getAuth(app);
  db = getFirestore(app);
  if (window.FIREBASE_USE_STORAGE && cfg.storageBucket) {
    try {
      storage = getStorage(app);
    } catch (_) {
      storage = null;
    }
  }
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeText(s) {
  return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function mapAuthError(err) {
  const code = err?.code || "";
  if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
    return "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
  }
  if (code === "auth/email-already-in-use") return "อีเมลนี้ถูกใช้งานแล้ว กรุณาใช้อีเมลอื่นหรือเข้าสู่ระบบ";
  if (code === "auth/weak-password") return "รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร";
  if (code === "auth/invalid-email") return "รูปแบบอีเมลไม่ถูกต้อง";
  if (code === "auth/unauthorized-domain") {
    return "โดเมนนี้ยังไม่ได้เพิ่มใน Firebase Authorized Domains (ไปที่ Firebase Console > Authentication > Settings > Authorized domains)";
  }
  if (code === "auth/operation-not-allowed") {
    return "กรุณาเปิดใช้งาน Sign-in method นี้ใน Firebase Console > Authentication ก่อน";
  }
  return err?.message || "เกิดข้อผิดพลาดในการเชื่อมต่อ Firebase";
}

// ---------------------------------------------------------------------------
// Media Asset Cache & Compression (Zero-Storage Spark Plan Support!)
// ---------------------------------------------------------------------------

const assetRefToDataUrl = new Map();
const dataUrlToAssetRef = new Map();

function compressImageBlob(fileOrBlob, maxWidth = 1400, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const tmpUrl = URL.createObjectURL(fileOrBlob);
    img.onload = () => {
      URL.revokeObjectURL(tmpUrl);
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxWidth) {
        h = Math.round((h * maxWidth) / w);
        w = maxWidth;
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      let q = quality;
      let dataUrl = canvas.toDataURL("image/jpeg", q);
      while (dataUrl.length > 820000 && q > 0.35) {
        q -= 0.12;
        dataUrl = canvas.toDataURL("image/jpeg", q);
      }
      if (dataUrl.length > 920000) {
        reject(new Error("ไฟล์รูปภาพใหญ่เกินขีดจำกัด Firestore กรุณาลดขนาดไฟล์หรือเปิดใช้ Firebase Storage"));
      } else {
        resolve(dataUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(tmpUrl);
      reject(new Error("ไม่สามารถอ่านไฟล์รูปภาพนี้ได้"));
    };
    img.src = tmpUrl;
  });
}

async function resolveAssetUrl(url) {
  if (!url || typeof url !== "string" || !url.startsWith("fb-asset://")) return url;
  if (assetRefToDataUrl.has(url)) return assetRefToDataUrl.get(url);
  const assetId = url.slice("fb-asset://".length);
  try {
    const snap = await getDoc(doc(db, "media_assets", assetId));
    if (snap.exists()) {
      const dataUrl = snap.data().dataUrl;
      assetRefToDataUrl.set(url, dataUrl);
      dataUrlToAssetRef.set(dataUrl, url);
      return dataUrl;
    }
  } catch (e) {
    console.warn("Asset resolve failed:", assetId, e);
  }
  return "";
}

async function hydrateQuestions(questions) {
  const out = JSON.parse(JSON.stringify(questions || []));
  for (const q of out) {
    if (q.pdf_image && q.pdf_image.startsWith("fb-asset://")) {
      q.pdf_image = await resolveAssetUrl(q.pdf_image);
    }
    if (Array.isArray(q.media)) {
      for (const m of q.media) {
        if (m.url && m.url.startsWith("fb-asset://")) {
          m.url = await resolveAssetUrl(m.url);
        }
      }
    }
  }
  return out;
}

function dehydrateQuestions(questions) {
  const out = JSON.parse(JSON.stringify(questions || []));
  for (const q of out) {
    if (q.pdf_image && dataUrlToAssetRef.has(q.pdf_image)) {
      q.pdf_image = dataUrlToAssetRef.get(q.pdf_image);
    }
    if (Array.isArray(q.media)) {
      for (const m of q.media) {
        if (m.url && dataUrlToAssetRef.has(m.url)) {
          m.url = dataUrlToAssetRef.get(m.url);
        }
      }
    }
  }
  return out;
}

function requireHostAuth() {
  if (!isConfigured) throw new Error("ยังไม่ได้ตั้งค่า Firebase Config ในไฟล์ docs/js/firebase-config.js");
  const u = auth.currentUser;
  if (!u || u.isAnonymous) throw new Error("กรุณาเข้าสู่ระบบผู้สอนก่อน");
  return u;
}

function validateQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return "กรุณาเพิ่มสไลด์หรือคำถามอย่างน้อย 1 หน้า";
  }
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    if (q.type === "pdf_slide") continue;
    if (q.type === "short_answer") {
      const ok = Array.isArray(q.accepted_answers) && q.accepted_answers.some((a) => String(a || "").trim());
      if (!ok) return `สไลด์ที่ ${i + 1} ยังไม่ได้กำหนดคำตอบที่ถูกต้อง`;
    } else {
      const ok = Array.isArray(q.options) && q.options.some((o) => Boolean(o.is_correct));
      if (!ok) return `สไลด์ที่ ${i + 1} ยังไม่ได้เลือกคำตอบที่ถูกต้อง`;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Live Session Host Controller (Runs on Host Browser -> Writes to Firestore)
// ---------------------------------------------------------------------------

class FirebaseHostSession {
  constructor(pin, hostUid, quizId, quizTitle, questions) {
    this.pin = pin;
    this.hostUid = hostUid;
    this.quizId = quizId;
    this.quizTitle = quizTitle;
    this.questions = questions; // Full hydrated questions with answer keys (private to Host!)
    this.startedAt = nowIso();
    this.state = "lobby";
    this.currentIndex = -1;
    this.questionStartedAtMs = 0;
    this.timeLimit = 20;
    this.reportId = null;

    // Live runtime tracking
    this.playersMap = new Map(); // uid -> player stats
    this.answersByQ = new Map(); // qIndex -> Map(uid -> rawAnswer)
    this.gradedByQ = new Map(); // qIndex -> Map(uid -> gradedRecord)
    this.unsubPlayers = null;
    this.unsubAnswers = null;
    this.timerId = null;
    this.onUpdateCb = null;
    this.revealing = false;
  }

  get sessionRef() {
    return doc(db, "sessions", this.pin);
  }

  async initDoc() {
    await setDoc(this.sessionRef, {
      pin: this.pin,
      hostUid: this.hostUid,
      quizId: String(this.quizId),
      quizTitle: this.quizTitle,
      state: "lobby",
      currentIndex: -1,
      totalQuestions: this.questions.length,
      questionStartedAtMs: 0,
      timeLimit: 0,
      currentPublic: null,
      questionSummary: null,
      leaderboard: [],
      reportId: null,
      createdAt: this.startedAt,
      updatedAtMs: Date.now(),
    });
  }

  subscribe(cb) {
    this.onUpdateCb = cb;

    // Listen to joining players
    this.unsubPlayers = onSnapshot(collection(db, "sessions", this.pin, "players"), (snap) => {
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (!this.playersMap.has(d.uid)) {
          this.playersMap.set(d.uid, {
            id: d.uid,
            name: d.name,
            avatar: d.avatar || "🩺",
            badge_color: d.badgeColor || "#9d85f2",
            score: 0,
            last_points: 0,
            last_correct: false,
            streak: 0,
            max_streak: 0,
            correct_count: 0,
            joined_at: d.joinedAtMs || Date.now(),
          });
        }
      });
      this.emitHostSnapshot();
    });

    // Listen to incoming answers
    this.unsubAnswers = onSnapshot(collection(db, "sessions", this.pin, "answers"), (snap) => {
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (!this.answersByQ.has(d.questionIndex)) {
          this.answersByQ.set(d.questionIndex, new Map());
        }
        this.answersByQ.get(d.questionIndex).set(d.uid, d);
      });

      // Auto-reveal if ALL joined players have answered current question
      if (this.state === "question" && !this.revealing) {
        const curMap = this.answersByQ.get(this.currentIndex);
        const answered = curMap ? curMap.size : 0;
        if (this.playersMap.size > 0 && answered >= this.playersMap.size) {
          this.revealQuestion();
          return;
        }
      }
      this.emitHostSnapshot();
    });

    // Host timer check for auto-reveal on timeout
    this.timerId = setInterval(() => {
      if (this.state === "question" && !this.revealing) {
        const elapsed = (Date.now() - this.questionStartedAtMs) / 1000;
        if (elapsed >= this.timeLimit) {
          this.revealQuestion();
        }
      }
    }, 250);

    this.emitHostSnapshot();
  }

  destroy() {
    if (this.unsubPlayers) { this.unsubPlayers(); this.unsubPlayers = null; }
    if (this.unsubAnswers) { this.unsubAnswers(); this.unsubAnswers = null; }
    if (this.timerId) { clearInterval(this.timerId); this.timerId = null; }
  }

  buildPublicQuestion(idx, revealCorrect = false) {
    if (idx < 0 || idx >= this.questions.length) return null;
    const q = this.questions[idx];
    const opts = (q.options || []).map((o, oi) => {
      const obj = { index: oi, text: o.text || "" };
      if (revealCorrect) obj.is_correct = Boolean(o.is_correct);
      return obj;
    });
    const pub = {
      index: idx,
      total: this.questions.length,
      type: q.type || "multiple_choice",
      time_limit: Number(q.time_limit || 20),
      points_mode: q.points_mode || "standard",
      answer_mode: q.answer_mode || "single",
      options: opts,
      // NOTE: Player never needs question text, clinical info, or media!
      // Host reads full question/clinical/media/pdf_image directly from memory.
    };
    if (revealCorrect && q.type === "short_answer") {
      pub.accepted_answers = q.accepted_answers || [];
    }
    return pub;
  }

  getLeaderboard() {
    const arr = Array.from(this.playersMap.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correct_count !== a.correct_count) return b.correct_count - a.correct_count;
      return a.joined_at - b.joined_at;
    });
    const playedQuizCnt = this.questions
      .slice(0, Math.max(0, this.currentIndex + 1))
      .filter((x) => x.type !== "pdf_slide").length;

    return arr.map((p, idx) => ({
      rank: idx + 1,
      player_id: p.id,
      name: p.name,
      avatar: p.avatar,
      badge_color: p.badge_color,
      score: p.score,
      last_points: p.last_points,
      last_correct: p.last_correct,
      streak: p.streak,
      max_streak: p.max_streak,
      correct_count: p.correct_count,
      accuracy: playedQuizCnt > 0 ? Math.round((p.correct_count / playedQuizCnt) * 1000) / 10 : 0,
    }));
  }

  getHostSnapshot() {
    const q = this.currentIndex >= 0 && this.currentIndex < this.questions.length ? this.questions[this.currentIndex] : null;
    const curAns = this.answersByQ.get(this.currentIndex);
    const remaining =
      this.state === "question"
        ? Math.max(0, Math.round((this.timeLimit - (Date.now() - this.questionStartedAtMs) / 1000) * 100) / 100)
        : 0;

    let qObj = null;
    if (q) {
      qObj = {
        index: this.currentIndex,
        total: this.questions.length,
        question: q.question || "",
        clinical_info: q.clinical_info || "",
        slide_title: q.slide_title || "",
        pdf_image: q.pdf_image || "",
        media: q.media || [],
        type: q.type || "multiple_choice",
        time_limit: Number(q.time_limit || 20),
        points_mode: q.points_mode || "standard",
        answer_mode: q.answer_mode || "single",
        options: (q.options || []).map((o, oi) => ({
          index: oi,
          text: o.text || "",
          is_correct: Boolean(o.is_correct),
        })),
        accepted_answers: q.accepted_answers || [],
      };
    }

    return {
      pin: this.pin,
      quiz_title: this.quizTitle,
      state: this.state,
      current_index: this.currentIndex,
      total_questions: this.questions.length,
      remaining_time: remaining,
      time_limit: this.timeLimit,
      answered_count: curAns ? curAns.size : 0,
      player_count: this.playersMap.size,
      players: Array.from(this.playersMap.values()),
      question: qObj,
      question_summary: this.lastSummary || null,
      leaderboard: this.getLeaderboard(),
      report_id: this.reportId,
    };
  }

  emitHostSnapshot() {
    if (this.onUpdateCb) this.onUpdateCb(this.getHostSnapshot());
  }

  async startSlideOrQuestion(idx) {
    this.revealing = false;
    this.lastSummary = null;
    this.currentIndex = idx;
    const q = this.questions[idx];

    if (q.type === "pdf_slide") {
      this.state = "slide";
      this.timeLimit = 0;
      this.questionStartedAtMs = Date.now();
      await updateDoc(this.sessionRef, {
        state: "slide",
        currentIndex: idx,
        timeLimit: 0,
        questionStartedAtMs: this.questionStartedAtMs,
        currentPublic: this.buildPublicQuestion(idx, false),
        questionSummary: null,
        updatedAtMs: Date.now(),
      });
      this.emitHostSnapshot();
      return;
    }

    this.state = "question";
    this.timeLimit = Number(q.time_limit || 20);
    this.questionStartedAtMs = Date.now();
    this.playersMap.forEach((p) => {
      p.last_points = 0;
      p.last_correct = false;
    });

    await updateDoc(this.sessionRef, {
      state: "question",
      currentIndex: idx,
      timeLimit: this.timeLimit,
      questionStartedAtMs: this.questionStartedAtMs,
      currentPublic: this.buildPublicQuestion(idx, false),
      questionSummary: null,
      updatedAtMs: Date.now(),
    });
    this.emitHostSnapshot();
  }

  async revealQuestion() {
    if (this.state !== "question" || this.revealing) return;
    this.revealing = true;

    const qIdx = this.currentIndex;
    const q = this.questions[qIdx];
    const qtype = q.type || "multiple_choice";
    const options = q.options || [];
    const pointsMode = q.points_mode || "standard";
    const rawMap = this.answersByQ.get(qIdx) || new Map();

    const optionCounts = new Array(options.length).fill(0);
    const correctPlayers = [];
    const wrongPlayers = [];
    const perPlayerFeedback = {};
    const gradedMap = new Map();

    const correctIndices = options
      .map((o, i) => (o.is_correct ? i : -1))
      .filter((i) => i >= 0);

    for (const [uid, p] of this.playersMap.entries()) {
      const raw = rawMap.get(uid);
      if (!raw) {
        p.streak = 0;
        p.last_points = 0;
        p.last_correct = false;
        const rec = {
          is_correct: false,
          points: 0,
          base_points: 0,
          speed_bonus: 0,
          streak_bonus: 0,
          chosen_label: "ไม่ทันเวลา",
          response_time: null,
        };
        gradedMap.set(uid, rec);
        perPlayerFeedback[uid] = rec;
        wrongPlayers.push({
          name: p.name,
          avatar: p.avatar,
          badge_color: p.badge_color,
          chosen_label: "ไม่ทันเวลา",
          response_time: null,
        });
        continue;
      }

      let isCorrect = false;
      let chosenLabel = "";
      if (qtype === "short_answer") {
        const txt = String(raw.answerText || "").trim();
        chosenLabel = txt || "(ไม่ระบุ)";
        const accepted = (q.accepted_answers || []).map(normalizeText).filter(Boolean);
        isCorrect = accepted.includes(normalizeText(txt));
      } else {
        const sel = Array.from(new Set((raw.selectedIndices || []).map(Number)))
          .filter((i) => i >= 0 && i < options.length)
          .sort((a, b) => a - b);
        sel.forEach((i) => optionCounts[i]++);
        if (q.answer_mode === "multiple" || qtype === "multiple_answer") {
          isCorrect = sel.length > 0 && sel.length === correctIndices.length && sel.every((v, k) => v === correctIndices[k]);
        } else {
          isCorrect = sel.length === 1 && correctIndices.includes(sel[0]);
        }
        chosenLabel = sel.map((i) => options[i]?.text || `ตัวเลือก ${i + 1}`).join(", ") || "(ไม่ได้เลือก)";
      }

      const elapsed = Math.max(0, Math.min(this.timeLimit, Number(raw.elapsedSec ?? ((raw.submittedAtMs - this.questionStartedAtMs) / 1000))));
      const remaining = Math.max(0, this.timeLimit - elapsed);

      let basePts = 0, speedBonus = 0, streakBonus = 0, totalPts = 0;
      if (isCorrect) {
        p.streak += 1;
        p.max_streak = Math.max(p.max_streak, p.streak);
        p.correct_count += 1;

        basePts = 1000;
        speedBonus = Math.round(500 * (remaining / Math.max(1, this.timeLimit)));
        streakBonus = Math.min(250, Math.max(0, (p.streak - 1) * 50));
        const mult = pointsMode === "standard" ? 1 : pointsMode === "double" ? 2 : 0;
        totalPts = (basePts + speedBonus + streakBonus) * mult;
        if (mult === 0) { basePts = 0; speedBonus = 0; streakBonus = 0; }
      } else {
        p.streak = 0;
      }

      p.score += totalPts;
      p.last_points = totalPts;
      p.last_correct = isCorrect;

      const rec = {
        is_correct: isCorrect,
        points: totalPts,
        base_points: basePts,
        speed_bonus: speedBonus,
        streak_bonus: streakBonus,
        chosen_label: chosenLabel,
        response_time: Math.round(elapsed * 100) / 100,
      };
      gradedMap.set(uid, rec);
      perPlayerFeedback[uid] = rec;

      if (isCorrect) {
        correctPlayers.push({
          name: p.name,
          avatar: p.avatar,
          badge_color: p.badge_color,
          points: totalPts,
          response_time: rec.response_time,
          chosen_label: chosenLabel,
        });
      } else {
        wrongPlayers.push({
          name: p.name,
          avatar: p.avatar,
          badge_color: p.badge_color,
          chosen_label: chosenLabel,
          response_time: rec.response_time,
        });
      }
    }

    this.gradedByQ.set(qIdx, gradedMap);

    const totalPlayers = this.playersMap.size;
    const accuracy = totalPlayers > 0 ? Math.round((correctPlayers.length / totalPlayers) * 1000) / 10 : 0;
    const summary = {
      question_index: qIdx,
      total_players: totalPlayers,
      answered_count: rawMap.size,
      correct_count: correctPlayers.length,
      accuracy,
      option_counts: optionCounts,
      correct_players: correctPlayers,
      wrong_players: wrongPlayers,
      per_player_feedback: perPlayerFeedback,
    };
    this.lastSummary = summary;
    this.state = "reveal";

    const leaderboard = this.getLeaderboard();

    await updateDoc(this.sessionRef, {
      state: "reveal",
      currentPublic: this.buildPublicQuestion(qIdx, true),
      questionSummary: summary,
      leaderboard,
      updatedAtMs: Date.now(),
    });
    this.emitHostSnapshot();
  }

  async saveReport() {
    if (this.reportId) return this.reportId;
    const endedAt = nowIso();
    const playedSlides = Math.min(this.questions.length, Math.max(0, this.currentIndex + 1));
    const quizIndices = [];
    for (let i = 0; i < playedSlides; i++) {
      if (this.questions[i].type !== "pdf_slide") quizIndices.push(i);
    }

    const leaderboard = this.getLeaderboard();
    const questionReports = [];
    const accList = [];

    quizIndices.forEach((qIdx, rIdx) => {
      const q = this.questions[qIdx];
      const graded = this.gradedByQ.get(qIdx) || new Map();
      const qtype = q.type || "multiple_choice";
      const correctAnswerText =
        qtype === "short_answer"
          ? (q.accepted_answers || []).join(" / ")
          : (q.options || []).filter((o) => o.is_correct).map((o) => o.text || "").join(", ");

      const correctPlayers = [];
      const wrongPlayers = [];
      for (const [uid, p] of this.playersMap.entries()) {
        const rec = graded.get(uid);
        if (rec && rec.is_correct) {
          correctPlayers.push({
            name: p.name,
            avatar: p.avatar,
            badge_color: p.badge_color,
            points: rec.points,
            response_time: rec.response_time,
            chosen_label: rec.chosen_label,
          });
        } else {
          wrongPlayers.push({
            name: p.name,
            avatar: p.avatar,
            badge_color: p.badge_color,
            chosen_label: rec ? rec.chosen_label : "ไม่ทันเวลา",
            response_time: rec ? rec.response_time : null,
          });
        }
      }
      const totalPlayers = this.playersMap.size;
      const accuracy = totalPlayers > 0 ? Math.round((correctPlayers.length / totalPlayers) * 1000) / 10 : 0;
      accList.push(accuracy);

      questionReports.push({
        index: rIdx + 1,
        question: q.question || "",
        clinical_info: q.clinical_info || "",
        type: qtype,
        correct_answer_text: correctAnswerText,
        total_players: totalPlayers,
        correct_count: correctPlayers.length,
        accuracy,
        correct_players: correctPlayers,
        wrong_players: wrongPlayers,
      });
    });

    const avgAccuracy = accList.length ? Math.round((accList.reduce((a, b) => a + b, 0) / accList.length) * 10) / 10 : 0;

    const docRef = await addDoc(collection(db, "reports"), {
      userId: this.hostUid,
      quizId: String(this.quizId),
      quizTitle: this.quizTitle,
      pin: this.pin,
      startedAt: this.startedAt,
      endedAt,
      playerCount: this.playersMap.size,
      questionCount: quizIndices.length,
      avgAccuracy,
      leaderboard,
      questions: questionReports,
    });
    this.reportId = docRef.id;
    return this.reportId;
  }

  async control(action) {
    if (action === "start") {
      if (this.questions.length > 0) await this.startSlideOrQuestion(0);
    } else if (action === "reveal") {
      await this.revealQuestion();
    } else if (action === "prev") {
      if (this.currentIndex > 0) await this.startSlideOrQuestion(this.currentIndex - 1);
    } else if (action === "next") {
      const nextIdx = this.currentIndex + 1;
      if (nextIdx < this.questions.length) {
        await this.startSlideOrQuestion(nextIdx);
      } else {
        await this.finish();
      }
    } else if (action === "finish") {
      if (this.state === "question") await this.revealQuestion();
      await this.finish();
    }
  }

  async finish() {
    this.state = "podium";
    const rid = await this.saveReport();
    await updateDoc(this.sessionRef, {
      state: "podium",
      leaderboard: this.getLeaderboard(),
      reportId: rid,
      updatedAtMs: Date.now(),
    });
    this.emitHostSnapshot();
  }
}

// ---------------------------------------------------------------------------
// Public window.FB Facade
// ---------------------------------------------------------------------------

const FB = {
  isConfigured,
  useStorage: Boolean(window.FIREBASE_USE_STORAGE && storage),

  onAuthChange(cb) {
    if (!isConfigured) {
      cb(null);
      return () => {};
    }
    return onAuthStateChanged(auth, (user) => {
      if (user && !user.isAnonymous) {
        cb({
          id: user.uid,
          email: user.email || "",
          username: user.email || user.uid.slice(0, 8),
          display_name: user.displayName || (user.email ? user.email.split("@")[0] : "ผู้สอน"),
        });
      } else {
        cb(null);
      }
    });
  },

  async register(email, password, displayName) {
    if (!isConfigured) throw new Error("ยังไม่ได้ตั้งค่า Firebase Config");
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName && displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
      }
      return {
        id: cred.user.uid,
        email: cred.user.email,
        username: cred.user.email,
        display_name: displayName.trim() || cred.user.email.split("@")[0],
      };
    } catch (e) {
      throw new Error(mapAuthError(e));
    }
  },

  async login(email, password) {
    if (!isConfigured) throw new Error("ยังไม่ได้ตั้งค่า Firebase Config");
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      return {
        id: cred.user.uid,
        email: cred.user.email,
        username: cred.user.email,
        display_name: cred.user.displayName || cred.user.email.split("@")[0],
      };
    } catch (e) {
      throw new Error(mapAuthError(e));
    }
  },

  async loginWithGoogle() {
    if (!isConfigured) throw new Error("ยังไม่ได้ตั้งค่า Firebase Config");
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(auth, provider);
      return {
        id: cred.user.uid,
        email: cred.user.email,
        username: cred.user.email,
        display_name: cred.user.displayName || cred.user.email.split("@")[0],
      };
    } catch (e) {
      throw new Error(mapAuthError(e));
    }
  },

  async logout() {
    if (!isConfigured) return;
    await signOut(auth);
  },

  async uploadMedia(fileOrBlob, filename = "file.jpg", kindHint = null) {
    const user = requireHostAuth();
    const mime = fileOrBlob.type || "application/octet-stream";
    const isVideo = kindHint === "video" || mime.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogg)$/i.test(filename);

    // 1. Try Firebase Storage if enabled
    if (storage) {
      try {
        const safeName = `${Date.now()}_${filename.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const sRef = storageRef(storage, `users/${user.uid}/media/${safeName}`);
        await uploadBytes(sRef, fileOrBlob, { contentType: mime });
        const url = await getDownloadURL(sRef);
        return {
          id: "st_" + Date.now(),
          url,
          name: filename,
          kind: isVideo ? "video" : "image",
          mime,
        };
      } catch (err) {
        if (isVideo) {
          throw new Error("อัปโหลดวิดีโอไม่สำเร็จ: กรุณาเปิดใช้ Firebase Storage หรือใช้ปุ่ม '🔗 วางลิงก์สื่อ' แทน");
        }
        console.warn("Storage upload failed, falling back to Firestore asset:", err);
      }
    }

    // 2. Fallback for Free Spark Plan (Zero Storage needed for Images & PDF Slides!)
    if (isVideo) {
      throw new Error("โหมดฟรี (Spark Plan) ยังไม่เปิด Firebase Storage สำหรับอัปโหลดไฟล์วิดีโอ — แนะนำใช้ปุ่ม '🔗 วางลิงก์สื่อ' หรือเปิด Firebase Storage ใน firebase-config.js");
    }

    const dataUrl = await compressImageBlob(fileOrBlob, kindHint === "pdf_page" ? 1400 : 1280, 0.78);
    const assetDoc = await addDoc(collection(db, "media_assets"), {
      userId: user.uid,
      name: String(filename).slice(0, 180),
      kind: kindHint === "pdf_page" ? "pdf_page" : "image",
      mime: "image/jpeg",
      dataUrl,
      createdAt: nowIso(),
    });
    const assetRef = `fb-asset://${assetDoc.id}`;
    assetRefToDataUrl.set(assetRef, dataUrl);
    dataUrlToAssetRef.set(dataUrl, assetRef);

    return {
      id: assetDoc.id,
      url: dataUrl,
      assetRef,
      name: filename,
      kind: "image",
      mime: "image/jpeg",
    };
  },

  async listQuizzes() {
    const user = requireHostAuth();
    const q = query(collection(db, "quizzes"), where("userId", "==", user.uid));
    const snap = await getDocs(q);
    const list = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      list.push({
        id: docSnap.id,
        title: d.title,
        description: d.description || "",
        question_count: d.questionCount ?? 0,
        pdf_slide_count: d.pdfSlideCount ?? 0,
        total_slides: d.totalSlides ?? 0,
        created_at: d.createdAt || "",
        updated_at: d.updatedAt || "",
      });
    });
    list.sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
    return list;
  },

  async getQuiz(quizId) {
    requireHostAuth();
    const snap = await getDoc(doc(db, "quizzes", String(quizId)));
    if (!snap.exists()) throw new Error("ไม่พบควิซนี้");
    const d = snap.data();
    const hydrated = await hydrateQuestions(d.questions || []);
    return {
      id: snap.id,
      title: d.title,
      description: d.description || "",
      questions: hydrated,
      created_at: d.createdAt,
      updated_at: d.updatedAt,
    };
  },

  async saveQuiz(quizId, payload) {
    const user = requireHostAuth();
    const err = validateQuestions(payload.questions);
    if (err) throw new Error(err);

    const dehydrated = dehydrateQuestions(payload.questions);
    const pdfCount = dehydrated.filter((x) => x.type === "pdf_slide").length;
    const quizCount = dehydrated.length - pdfCount;
    const now = nowIso();

    const docData = {
      userId: user.uid,
      title: (payload.title || "").trim() || "ควิซไม่มีชื่อ",
      description: (payload.description || "").trim(),
      questions: dehydrated,
      questionCount: quizCount,
      pdfSlideCount: pdfCount,
      totalSlides: dehydrated.length,
      updatedAt: now,
    };

    if (quizId) {
      await updateDoc(doc(db, "quizzes", String(quizId)), docData);
      return { id: String(quizId), updated_at: now };
    } else {
      docData.createdAt = now;
      const ref = await addDoc(collection(db, "quizzes"), docData);
      return { id: ref.id, updated_at: now };
    }
  },

  async duplicateQuiz(quizId) {
    const user = requireHostAuth();
    const snap = await getDoc(doc(db, "quizzes", String(quizId)));
    if (!snap.exists()) throw new Error("ไม่พบควิซ");
    const d = snap.data();
    const now = nowIso();
    const ref = await addDoc(collection(db, "quizzes"), {
      userId: user.uid,
      title: `${d.title} (สำเนา)`,
      description: d.description || "",
      questions: d.questions || [],
      questionCount: d.questionCount ?? 0,
      pdfSlideCount: d.pdfSlideCount ?? 0,
      totalSlides: d.totalSlides ?? (d.questions || []).length,
      createdAt: now,
      updatedAt: now,
    });
    return { id: ref.id };
  },

  async deleteQuiz(quizId) {
    requireHostAuth();
    await deleteDoc(doc(db, "quizzes", String(quizId)));
  },

  // ------------------ Live Host Session ------------------

  async createHostSession(quizId) {
    const user = requireHostAuth();
    const quiz = await this.getQuiz(quizId);
    const err = validateQuestions(quiz.questions);
    if (err) throw new Error(err);

    let pin = String(Math.floor(100000 + Math.random() * 900000));
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await getDoc(doc(db, "sessions", pin));
      if (!existing.exists()) break;
      pin = String(Math.floor(100000 + Math.random() * 900000));
    }

    const session = new FirebaseHostSession(pin, user.uid, quiz.id, quiz.title, quiz.questions);
    await session.initDoc();
    return session;
  },

  // ------------------ Live Player Session ------------------

  async joinSessionAsPlayer(pin, name, avatar, badgeColor) {
    if (!isConfigured) throw new Error("ยังไม่ได้ตั้งค่า Firebase Config");
    if (!auth.currentUser) {
      await signInAnonymously(auth);
    }
    const uid = auth.currentUser.uid;
    const sessSnap = await getDoc(doc(db, "sessions", pin));
    if (!sessSnap.exists()) {
      throw new Error("ไม่พบห้องเกม PIN นี้ กรุณาตรวจสอบ PIN อีกครั้ง");
    }
    const sData = sessSnap.data();
    if (sData.state === "podium") {
      throw new Error("เกมห้องนี้จบลงแล้ว");
    }

    const cleanName = String(name || "").trim().slice(0, 30);
    if (!cleanName) throw new Error("กรุณากรอกชื่อเล่น");

    const playerDoc = {
      uid,
      name: cleanName,
      avatar: avatar || "🩺",
      badgeColor: badgeColor || "#9d85f2",
      joinedAtMs: Date.now(),
    };
    await setDoc(doc(db, "sessions", pin, "players", uid), playerDoc);

    return {
      player: {
        id: uid,
        name: cleanName,
        avatar: playerDoc.avatar,
        badge_color: playerDoc.badgeColor,
      },
      sessionData: sData,
    };
  },

  subscribePlayerSession(pin, player, cb) {
    return onSnapshot(doc(db, "sessions", pin), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      const lb = d.leaderboard || [];
      const meInLb = lb.find((x) => x.player_id === player.id);
      const feedback = d.questionSummary?.per_player_feedback?.[player.id] || null;
      const remaining =
        d.state === "question"
          ? Math.max(0, Math.round((Number(d.timeLimit || 20) - (Date.now() - Number(d.questionStartedAtMs || Date.now())) / 1000) * 100) / 100)
          : 0;

      cb({
        pin: d.pin,
        quiz_title: d.quizTitle,
        state: d.state,
        current_index: d.currentIndex,
        total_questions: d.totalQuestions,
        remaining_time: remaining,
        time_limit: d.timeLimit || 0,
        player_count: Math.max(lb.length, 1),
        answered_count: d.questionSummary?.answered_count || 0,
        question: d.currentPublic || null,
        me: {
          id: player.id,
          name: player.name,
          avatar: player.avatar,
          badge_color: player.badge_color,
          score: meInLb ? meInLb.score : 0,
          streak: meInLb ? meInLb.streak : 0,
          rank: meInLb ? meInLb.rank : "-",
          my_answer: d.state === "reveal" ? feedback : null,
        },
        leaderboard: lb.slice(0, 10),
        podium: lb.slice(0, 3),
      });
    });
  },

  async submitPlayerAnswer(pin, questionIndex, selectedIndices, answerText, elapsedSec) {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error("ไม่พบตัวตนผู้เล่น กรุณาเข้าห้องใหม่");
    const ansId = `${questionIndex}_${uid}`;
    await setDoc(doc(db, "sessions", pin, "answers", ansId), {
      uid,
      questionIndex: Number(questionIndex),
      selectedIndices: (selectedIndices || []).map(Number),
      answerText: String(answerText || "").trim().slice(0, 300),
      submittedAtMs: Date.now(),
      elapsedSec: Math.max(0, Number(elapsedSec || 0)),
    });
  },

  // ------------------ Reports ------------------

  async listReports() {
    const user = requireHostAuth();
    const q = query(collection(db, "reports"), where("userId", "==", user.uid));
    const snap = await getDocs(q);
    const list = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      list.push({
        id: docSnap.id,
        quiz_id: d.quizId,
        quiz_title: d.quizTitle,
        pin: d.pin,
        started_at: d.startedAt,
        ended_at: d.endedAt,
        player_count: d.playerCount,
        question_count: d.questionCount,
        avg_accuracy: d.avgAccuracy,
      });
    });
    list.sort((a, b) => (b.started_at || "").localeCompare(a.started_at || ""));
    return list;
  },

  async getReport(reportId) {
    requireHostAuth();
    const snap = await getDoc(doc(db, "reports", String(reportId)));
    if (!snap.exists()) throw new Error("ไม่พบรายงานนี้");
    const d = snap.data();
    return {
      id: snap.id,
      quiz_id: d.quizId,
      quiz_title: d.quizTitle,
      pin: d.pin,
      started_at: d.startedAt,
      ended_at: d.endedAt,
      player_count: d.playerCount,
      question_count: d.questionCount,
      avg_accuracy: d.avgAccuracy,
      leaderboard: d.leaderboard || [],
      questions: d.questions || [],
    };
  },

  async deleteReport(reportId) {
    requireHostAuth();
    await deleteDoc(doc(db, "reports", String(reportId)));
  },
};

window.FB = FB;
window.dispatchEvent(new CustomEvent("fb-ready"));
