#!/usr/bin/env python3
"""
QuizLive Studio — Kahoot-style Live Quiz & Clinical Case Platform
Zero-dependency Python 3 Backend (SQLite + ThreadingHTTPServer + SSE + XLSX Export)
"""

import csv
import hashlib
import hmac
import io
import json
import mimetypes
import os
import queue
import random
import re
import secrets
import socket
import sqlite3
import sys
import threading
import time
import urllib.parse
import uuid
import zipfile
from datetime import datetime
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from xml.sax.saxutils import escape as xml_escape

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
DATA_DIR = os.path.join(BASE_DIR, "data")
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")
DB_PATH = os.path.join(DATA_DIR, "quizlive.db")

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(UPLOAD_DIR, exist_ok=True)

ALLOWED_TIME_LIMITS = {5, 10, 20, 30, 45, 60, 90, 120, 180, 240, 300}
ALLOWED_QUESTION_TYPES = {"multiple_choice", "true_false", "multiple_answer", "short_answer", "pdf_slide"}
ALLOWED_POINT_MODES = {"standard", "double", "none"}

# ---------------------------------------------------------------------------
# Database Layer (SQLite)
# ---------------------------------------------------------------------------

db_lock = threading.Lock()


def get_db():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    with db_lock:
        conn = get_db()
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS auth_tokens (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS quizzes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                description TEXT DEFAULT '',
                questions_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS session_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                quiz_id INTEGER,
                quiz_title TEXT NOT NULL,
                pin TEXT NOT NULL,
                started_at TEXT NOT NULL,
                ended_at TEXT NOT NULL,
                player_count INTEGER NOT NULL,
                question_count INTEGER NOT NULL,
                avg_accuracy REAL NOT NULL,
                report_json TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )
        conn.commit()
        conn.close()


def hash_password(password: str, salt: str = None) -> str:
    if salt is None:
        salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, expected = stored.split("$", 1)
    except ValueError:
        return False
    computed = hash_password(password, salt).split("$", 1)[1]
    return hmac.compare_digest(computed, expected)


def now_iso() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.5)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        try:
            return socket.gethostbyname(socket.gethostname())
        except Exception:
            return "127.0.0.1"


# ---------------------------------------------------------------------------
# Pure Python Stdlib OpenXML (.xlsx) Generator
# ---------------------------------------------------------------------------

def col_letter(idx: int) -> str:
    res = ""
    n = idx + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        res = chr(65 + rem) + res
    return res


def build_xlsx(sheets: list) -> bytes:
    """
    sheets: list of dicts [{"name": str, "rows": [[val, ...], ...]}]
    Generates a valid .xlsx workbook with styled header rows & Thai Unicode support.
    """
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        # [Content_Types].xml
        sheet_overrides = "".join(
            f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
            f'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(sheets) + 1)
        )
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/styles.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            f"{sheet_overrides}"
            "</Types>",
        )

        # _rels/.rels
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="xl/workbook.xml"/>'
            "</Relationships>",
        )

        # xl/workbook.xml & xl/_rels/workbook.xml.rels
        wb_sheets = []
        wb_rels = []
        for idx, sh in enumerate(sheets, start=1):
            safe_name = re.sub(r"[\[\]:*?/\\]", "_", sh["name"])[:31] or f"Sheet{idx}"
            wb_sheets.append(f'<sheet name="{xml_escape(safe_name)}" sheetId="{idx}" r:id="rId{idx}"/>')
            wb_rels.append(
                f'<Relationship Id="rId{idx}" '
                f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
                f'Target="worksheets/sheet{idx}.xml"/>'
            )
        wb_rels.append(
            f'<Relationship Id="rId{len(sheets) + 1}" '
            f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
            f'Target="styles.xml"/>'
        )

        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{''.join(wb_sheets)}</sheets>"
            "</workbook>",
        )

        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f"{''.join(wb_rels)}"
            "</Relationships>",
        )

        # xl/styles.xml (style 0 = normal wrapped, style 1 = purple header bold white, style 2 = green pass, style 3 = red fail)
        zf.writestr(
            "xl/styles.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<fonts count="4">'
            '  <font><sz val="11"/><name val="Kanit"/></font>'
            '  <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Kanit"/></font>'
            '  <font><b/><sz val="11"/><color rgb="FF166534"/><name val="Kanit"/></font>'
            '  <font><b/><sz val="11"/><color rgb="FF991B1B"/><name val="Kanit"/></font>'
            "</fonts>"
            '<fills count="5">'
            '  <fill><patternFill patternType="none"/></fill>'
            '  <fill><patternFill patternType="gray125"/></fill>'
            '  <fill><patternFill patternType="solid"><fgColor rgb="FF46178F"/></patternFill></fill>'
            '  <fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>'
            '  <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>'
            "</fills>"
            '<borders count="2">'
            "  <border><left/><right/><top/><bottom/><diagonal/></border>"
            '  <border>'
            '    <left style="thin"><color rgb="FFE2E8F0"/></left>'
            '    <right style="thin"><color rgb="FFE2E8F0"/></right>'
            '    <top style="thin"><color rgb="FFE2E8F0"/></top>'
            '    <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>'
            "    <diagonal/>"
            "  </border>"
            "</borders>"
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            '<cellXfs count="4">'
            '  <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1">'
            '    <alignment vertical="top" wrapText="1"/>'
            "  </xf>"
            '  <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
            '    <alignment horizontal="center" vertical="center" wrapText="1"/>'
            "  </xf>"
            '  <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
            '    <alignment vertical="top" wrapText="1"/>'
            "  </xf>"
            '  <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
            '    <alignment vertical="top" wrapText="1"/>'
            "  </xf>"
            "</cellXfs>"
            "</styleSheet>",
        )

        # Worksheets
        for idx, sh in enumerate(sheets, start=1):
            rows = sh["rows"]
            max_cols = max((len(r) for r in rows), default=1)
            col_widths = [14] * max_cols
            for r in rows:
                for ci, val in enumerate(r):
                    text_len = min(len(str(val or "")), 48)
                    if text_len + 4 > col_widths[ci]:
                        col_widths[ci] = text_len + 4

            cols_xml = "<cols>" + "".join(
                f'<col min="{i+1}" max="{i+1}" width="{w}" customWidth="1"/>'
                for i, w in enumerate(col_widths)
            ) + "</cols>"

            rows_xml = []
            for r_idx, r in enumerate(rows, start=1):
                cells_xml = []
                for c_idx, val in enumerate(r):
                    ref = f"{col_letter(c_idx)}{r_idx}"
                    style_id = 1 if r_idx == 1 else 0
                    if r_idx > 1 and isinstance(val, str):
                        if val.startswith("✅"):
                            style_id = 2
                        elif val.startswith("❌"):
                            style_id = 3
                    if isinstance(val, (int, float)) and not isinstance(val, bool):
                        cells_xml.append(f'<c r="{ref}" s="{style_id}"><v>{val}</v></c>')
                    else:
                        sval = "" if val is None else str(val)
                        # Remove invalid XML control characters
                        sval = re.sub(r"[\x00-\x08\x0B\x0C\x0E-\x1F]", "", sval)
                        cells_xml.append(
                            f'<c r="{ref}" t="inlineStr" s="{style_id}"><is><t xml:space="preserve">{xml_escape(sval)}</t></is></c>'
                        )
                ht = ' ht="26" customHeight="1"' if r_idx == 1 else ""
                rows_xml.append(f'<row r="{r_idx}"{ht}>{"".join(cells_xml)}</row>')

            ws_xml = (
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                f"{cols_xml}"
                f"<sheetData>{''.join(rows_xml)}</sheetData>"
                "</worksheet>"
            )
            zf.writestr(f"xl/worksheets/sheet{idx}.xml", ws_xml)

    return buf.getvalue()


# ---------------------------------------------------------------------------
# Live Session Engine (In-Memory Real-time State + SSE Broadcast)
# ---------------------------------------------------------------------------

sessions_lock = threading.Lock()
live_sessions = {}  # pin -> LiveSession


def normalize_text(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def validate_quiz_questions(questions: list):
    """Ensure every quiz question has at least one correct answer defined (PDF content slides are exempt)."""
    if not isinstance(questions, list) or len(questions) == 0:
        return "กรุณาเพิ่มสไลด์หรือคำถามอย่างน้อย 1 หน้า"
    for idx, q in enumerate(questions):
        qtype = q.get("type", "multiple_choice")
        if qtype == "pdf_slide":
            continue
        if qtype == "short_answer":
            accepted = [a.strip() for a in q.get("accepted_answers", []) if isinstance(a, str) and a.strip()]
            if not accepted:
                return f"สไลด์ที่ {idx + 1} ยังไม่ได้กำหนดคำตอบที่ถูกต้อง"
        else:
            options = q.get("options", [])
            correct_opts = [o for o in options if o.get("is_correct")]
            if not correct_opts:
                return f"สไลด์ที่ {idx + 1} ยังไม่ได้เลือกคำตอบที่ถูกต้อง"
    return None


class LiveSession:
    def __init__(self, pin: str, host_user_id: int, quiz_id: int, quiz_title: str, questions: list):
        self.pin = pin
        self.host_user_id = host_user_id
        self.quiz_id = quiz_id
        self.quiz_title = quiz_title
        self.questions = questions
        self.started_at = now_iso()
        self.ended_at = None

        # States: lobby | get_ready | question | reveal | leaderboard | podium
        self.state = "lobby"
        self.current_index = -1
        self.question_started_at = 0.0
        self.question_time_limit = 20
        self.report_saved_id = None

        # players: player_id -> dict
        self.players = {}
        # answers: q_index -> { player_id: answer_record }
        self.answers = {}
        # SSE subscribers: list of (role, player_id, queue.Queue)
        self.subscribers = []

    def add_subscriber(self, role: str, player_id: str = None) -> queue.Queue:
        q = queue.Queue(maxsize=100)
        self.subscribers.append((role, player_id, q))
        return q

    def remove_subscriber(self, q: queue.Queue):
        self.subscribers = [item for item in self.subscribers if item[2] is not q]

    def broadcast(self, event_name: str = "state"):
        dead = []
        for role, pid, q in list(self.subscribers):
            payload = self.snapshot_for(role, pid)
            try:
                q.put_nowait((event_name, payload))
            except queue.Full:
                dead.append(q)
        for q in dead:
            self.remove_subscriber(q)

    def get_leaderboard(self):
        ranked = sorted(
            self.players.values(),
            key=lambda p: (-p["score"], -p["correct_count"], p["joined_at"]),
        )
        played_quiz_cnt = sum(
            1
            for i in range(max(0, min(len(self.questions), self.current_index + 1)))
            if self.questions[i].get("type") != "pdf_slide"
        )
        result = []
        for idx, p in enumerate(ranked, start=1):
            acc = round((p["correct_count"] / played_quiz_cnt) * 100, 1) if played_quiz_cnt > 0 else 0.0
            result.append(
                {
                    "rank": idx,
                    "player_id": p["id"],
                    "name": p["name"],
                    "avatar": p["avatar"],
                    "badge_color": p["badge_color"],
                    "score": p["score"],
                    "last_points": p["last_points"],
                    "last_correct": p["last_correct"],
                    "streak": p["streak"],
                    "max_streak": p["max_streak"],
                    "correct_count": p["correct_count"],
                    "accuracy": acc,
                    "prev_rank": p.get("prev_rank", idx),
                }
            )
        return result

    def get_question_summary(self, q_idx: int):
        if q_idx < 0 or q_idx >= len(self.questions):
            return None
        q = self.questions[q_idx]
        q_ans = self.answers.get(q_idx, {})
        qtype = q.get("type", "multiple_choice")
        options = q.get("options", [])

        option_counts = [0] * len(options)
        correct_players = []
        wrong_players = []
        short_answers_breakdown = {}

        for pid, p in self.players.items():
            rec = q_ans.get(pid)
            if rec:
                if qtype == "short_answer":
                    txt = rec.get("answer_text", "").strip()
                    key = txt if txt else "(ว่าง)"
                    short_answers_breakdown[key] = short_answers_breakdown.get(key, 0) + 1
                else:
                    for opt_i in rec.get("selected_indices", []):
                        if 0 <= opt_i < len(option_counts):
                            option_counts[opt_i] += 1

                if rec["is_correct"]:
                    correct_players.append(
                        {
                            "name": p["name"],
                            "avatar": p["avatar"],
                            "badge_color": p["badge_color"],
                            "points": rec["points"],
                            "response_time": rec["response_time"],
                            "chosen_label": rec["chosen_label"],
                        }
                    )
                else:
                    wrong_players.append(
                        {
                            "name": p["name"],
                            "avatar": p["avatar"],
                            "badge_color": p["badge_color"],
                            "chosen_label": rec["chosen_label"],
                            "response_time": rec["response_time"],
                        }
                    )
            else:
                wrong_players.append(
                    {
                        "name": p["name"],
                        "avatar": p["avatar"],
                        "badge_color": p["badge_color"],
                        "chosen_label": "ไม่ทันเวลา",
                        "response_time": None,
                    }
                )

        total_players = len(self.players)
        correct_count = len(correct_players)
        accuracy = round((correct_count / total_players) * 100, 1) if total_players > 0 else 0.0

        return {
            "question_index": q_idx,
            "total_players": total_players,
            "answered_count": len(q_ans),
            "correct_count": correct_count,
            "accuracy": accuracy,
            "option_counts": option_counts,
            "short_answers_breakdown": short_answers_breakdown,
            "correct_players": correct_players,
            "wrong_players": wrong_players,
        }

    def snapshot_for(self, role: str, player_id: str = None):
        remaining = 0.0
        if self.state == "question":
            elapsed = time.time() - self.question_started_at
            remaining = max(0.0, round(self.question_time_limit - elapsed, 2))

        current_q_public = None
        if 0 <= self.current_index < len(self.questions):
            q = self.questions[self.current_index]
            reveal_correct = self.state in ("reveal", "leaderboard", "podium")
            opts = []
            for idx, o in enumerate(q.get("options", [])):
                opt_obj = {"index": idx, "text": o.get("text", "")}
                if reveal_correct or role == "host_preview":
                    opt_obj["is_correct"] = bool(o.get("is_correct"))
                opts.append(opt_obj)
            quiz_num = sum(
                1 for i in range(self.current_index + 1) if self.questions[i].get("type") != "pdf_slide"
            )
            total_quiz_questions = sum(1 for item in self.questions if item.get("type") != "pdf_slide")
            current_q_public = {
                "index": self.current_index,
                "total": len(self.questions),
                "quiz_number": quiz_num,
                "total_quiz_questions": total_quiz_questions,
                "question": q.get("question", ""),
                "clinical_info": q.get("clinical_info", ""),
                "slide_title": q.get("slide_title", ""),
                "pdf_image": q.get("pdf_image", ""),
                "pdf_page": q.get("pdf_page"),
                "pdf_filename": q.get("pdf_filename", ""),
                "media": q.get("media", []),
                "type": q.get("type", "multiple_choice"),
                "time_limit": q.get("time_limit", 20),
                "points_mode": q.get("points_mode", "standard"),
                "answer_mode": q.get("answer_mode", "single"),
                "options": opts,
            }
            if reveal_correct and q.get("type") == "short_answer":
                current_q_public["accepted_answers"] = q.get("accepted_answers", [])

        q_ans = self.answers.get(self.current_index, {})
        base = {
            "pin": self.pin,
            "quiz_title": self.quiz_title,
            "state": self.state,
            "current_index": self.current_index,
            "total_questions": len(self.questions),
            "remaining_time": remaining,
            "time_limit": self.question_time_limit,
            "answered_count": len(q_ans),
            "player_count": len(self.players),
            "question": current_q_public,
            "report_id": self.report_saved_id,
            "server_time": time.time(),
        }

        if role == "host":
            base["players"] = [
                {
                    "id": p["id"],
                    "name": p["name"],
                    "avatar": p["avatar"],
                    "badge_color": p["badge_color"],
                    "score": p["score"],
                    "streak": p["streak"],
                }
                for p in self.players.values()
            ]
            if self.state in ("reveal", "leaderboard", "podium"):
                base["question_summary"] = self.get_question_summary(self.current_index)
                base["leaderboard"] = self.get_leaderboard()
        else:
            me = self.players.get(player_id) if player_id else None
            my_ans = q_ans.get(player_id) if player_id else None
            lb = self.get_leaderboard()
            my_rank = next((item["rank"] for item in lb if item["player_id"] == player_id), None)
            base["me"] = (
                {
                    "id": me["id"],
                    "name": me["name"],
                    "avatar": me["avatar"],
                    "badge_color": me["badge_color"],
                    "score": me["score"],
                    "streak": me["streak"],
                    "rank": my_rank,
                    "has_answered": my_ans is not None,
                    "my_answer": my_ans if self.state in ("reveal", "leaderboard", "podium") else ({"submitted": True} if my_ans else None),
                }
                if me
                else None
            )
            if self.state in ("leaderboard", "podium"):
                base["leaderboard"] = lb[:10]
            if self.state == "podium":
                base["podium"] = lb[:3]

        return base

    def join_player(self, name: str, avatar: str, badge_color: str):
        clean_name = name.strip()[:30]
        if not clean_name:
            return None, "กรุณากรอกชื่อเล่น"
        # Prevent duplicate exact nickname in same room
        existing_names = {p["name"].lower() for p in self.players.values()}
        final_name = clean_name
        suffix = 2
        while final_name.lower() in existing_names:
            final_name = f"{clean_name} #{suffix}"
            suffix += 1

        pid = secrets.token_hex(8)
        self.players[pid] = {
            "id": pid,
            "name": final_name,
            "avatar": avatar or "🩺",
            "badge_color": badge_color or "#7c3aed",
            "score": 0,
            "last_points": 0,
            "last_correct": False,
            "streak": 0,
            "max_streak": 0,
            "correct_count": 0,
            "joined_at": time.time(),
            "prev_rank": len(self.players) + 1,
        }
        return self.players[pid], None

    def start_question(self, q_idx: int):
        self.current_index = q_idx
        q = self.questions[q_idx]
        if q.get("type") == "pdf_slide":
            self.question_time_limit = 0
            self.question_started_at = time.time()
            self.state = "slide"
            return

        # Save previous ranks
        lb = self.get_leaderboard()
        for item in lb:
            if item["player_id"] in self.players:
                self.players[item["player_id"]]["prev_rank"] = item["rank"]

        self.question_time_limit = int(q.get("time_limit", 20))
        self.question_started_at = time.time()
        self.answers[q_idx] = {}
        for p in self.players.values():
            p["last_points"] = 0
            p["last_correct"] = False
        self.state = "question"

    def submit_answer(self, player_id: str, selected_indices: list, answer_text: str):
        if self.state != "question":
            return None, "หมดเวลาตอบคำถามแล้ว"
        if player_id not in self.players:
            return None, "ไม่พบข้อมูลผู้เล่นในห้องนี้"
        q_ans = self.answers.setdefault(self.current_index, {})
        if player_id in q_ans:
            return None, "คุณได้ส่งคำตอบข้อนี้ไปแล้ว"

        elapsed = max(0.0, time.time() - self.question_started_at)
        remaining = max(0.0, self.question_time_limit - elapsed)
        q = self.questions[self.current_index]
        qtype = q.get("type", "multiple_choice")
        options = q.get("options", [])
        points_mode = q.get("points_mode", "standard")

        is_correct = False
        chosen_label = ""

        if qtype == "short_answer":
            cleaned = (answer_text or "").strip()
            chosen_label = cleaned if cleaned else "(ไม่ระบุ)"
            accepted = [normalize_text(a) for a in q.get("accepted_answers", []) if a and a.strip()]
            is_correct = normalize_text(cleaned) in accepted
            clean_selected = []
        else:
            clean_selected = sorted({int(i) for i in (selected_indices or []) if isinstance(i, int) or (isinstance(i, str) and i.isdigit())})
            clean_selected = [i for i in clean_selected if 0 <= i < len(options)]
            correct_indices = sorted([i for i, o in enumerate(options) if o.get("is_correct")])
            if q.get("answer_mode") == "multiple" or qtype == "multiple_answer":
                is_correct = len(clean_selected) > 0 and clean_selected == correct_indices
            else:
                is_correct = len(clean_selected) == 1 and clean_selected[0] in correct_indices

            labels = [options[i].get("text", f"ตัวเลือก {i+1}") or f"ตัวเลือก {i+1}" for i in clean_selected]
            chosen_label = ", ".join(labels) if labels else "(ไม่ได้เลือก)"

        player = self.players[player_id]
        base_points = 0
        speed_bonus = 0
        streak_bonus = 0
        total_points = 0

        if is_correct:
            player["streak"] += 1
            player["max_streak"] = max(player["max_streak"], player["streak"])
            player["correct_count"] += 1

            # Scoring formula:
            # Base: 1,000 pts
            # Speed bonus: up to +500 pts proportional to remaining time
            # Streak bonus: up to +250 pts (streak 2=+50, 3=+100, 4=+150, 5=+200, 6+=+250)
            base_points = 1000
            speed_bonus = int(round(500.0 * (remaining / max(1, self.question_time_limit))))
            streak_bonus = min(250, max(0, (player["streak"] - 1) * 50))
            raw_total = base_points + speed_bonus + streak_bonus

            multiplier = 1 if points_mode == "standard" else (2 if points_mode == "double" else 0)
            total_points = raw_total * multiplier
            if multiplier == 0:
                base_points = 0
                speed_bonus = 0
                streak_bonus = 0
        else:
            player["streak"] = 0

        player["score"] += total_points
        player["last_points"] = total_points
        player["last_correct"] = is_correct

        record = {
            "player_id": player_id,
            "selected_indices": clean_selected,
            "answer_text": (answer_text or "").strip(),
            "chosen_label": chosen_label,
            "is_correct": is_correct,
            "points": total_points,
            "base_points": base_points,
            "speed_bonus": speed_bonus,
            "streak_bonus": streak_bonus,
            "streak_after": player["streak"],
            "response_time": round(elapsed, 2),
        }
        q_ans[player_id] = record

        # Auto-reveal if ALL joined players have answered
        if len(self.players) > 0 and len(q_ans) >= len(self.players):
            self.reveal_question()

        return record, None

    def reveal_question(self):
        if self.state != "question":
            return
        # Reset streak for players who didn't answer in time
        q_ans = self.answers.get(self.current_index, {})
        for pid, p in self.players.items():
            if pid not in q_ans:
                p["streak"] = 0
                p["last_points"] = 0
                p["last_correct"] = False
        self.state = "reveal"

    def build_and_save_report(self) -> int:
        if self.report_saved_id is not None:
            return self.report_saved_id

        self.ended_at = now_iso()
        played_slides = min(len(self.questions), max(0, self.current_index + 1))
        played_quiz_indices = [
            i for i in range(played_slides) if self.questions[i].get("type") != "pdf_slide"
        ]
        played_count = len(played_quiz_indices)
        leaderboard = self.get_leaderboard()

        # Recalculate final accuracy over played quiz questions (excluding PDF slides)
        for item in leaderboard:
            item["accuracy"] = round((item["correct_count"] / played_count) * 100, 1) if played_count > 0 else 0.0
            item["total_questions"] = played_count

        question_reports = []
        acc_list = []
        for report_num, q_idx in enumerate(played_quiz_indices, start=1):
            q = self.questions[q_idx]
            summary = self.get_question_summary(q_idx)
            qtype = q.get("type", "multiple_choice")
            if qtype == "short_answer":
                correct_answer_text = " / ".join(q.get("accepted_answers", []))
            else:
                correct_opts = [o.get("text", "") for o in q.get("options", []) if o.get("is_correct")]
                correct_answer_text = ", ".join(correct_opts)

            acc_list.append(summary["accuracy"])
            question_reports.append(
                {
                    "index": report_num,
                    "question": q.get("question", ""),
                    "clinical_info": q.get("clinical_info", ""),
                    "type": qtype,
                    "time_limit": q.get("time_limit", 20),
                    "points_mode": q.get("points_mode", "standard"),
                    "options": q.get("options", []),
                    "accepted_answers": q.get("accepted_answers", []),
                    "correct_answer_text": correct_answer_text,
                    "total_players": summary["total_players"],
                    "correct_count": summary["correct_count"],
                    "accuracy": summary["accuracy"],
                    "option_counts": summary["option_counts"],
                    "correct_players": summary["correct_players"],
                    "wrong_players": summary["wrong_players"],
                }
            )

        avg_accuracy = round(sum(acc_list) / len(acc_list), 1) if acc_list else 0.0
        report_payload = {
            "quiz_id": self.quiz_id,
            "quiz_title": self.quiz_title,
            "pin": self.pin,
            "started_at": self.started_at,
            "ended_at": self.ended_at,
            "player_count": len(self.players),
            "question_count": played_count,
            "avg_accuracy": avg_accuracy,
            "leaderboard": leaderboard,
            "questions": question_reports,
        }

        with db_lock:
            conn = get_db()
            cur = conn.execute(
                """
                INSERT INTO session_reports
                (user_id, quiz_id, quiz_title, pin, started_at, ended_at, player_count, question_count, avg_accuracy, report_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    self.host_user_id,
                    self.quiz_id,
                    self.quiz_title,
                    self.pin,
                    self.started_at,
                    self.ended_at,
                    len(self.players),
                    played_count,
                    avg_accuracy,
                    json.dumps(report_payload, ensure_ascii=False),
                ),
            )
            conn.commit()
            self.report_saved_id = cur.lastrowid
            conn.close()

        return self.report_saved_id


def session_timer_loop():
    """Background loop to auto-reveal when question time expires."""
    while True:
        time.sleep(0.25)
        with sessions_lock:
            now = time.time()
            for sess in list(live_sessions.values()):
                if sess.state == "question":
                    if now - sess.question_started_at >= sess.question_time_limit:
                        sess.reveal_question()
                        sess.broadcast("state")


# ---------------------------------------------------------------------------
# Demo Medical Case Quiz Template (on-demand per user)
# ---------------------------------------------------------------------------

def get_sample_medical_quiz():
    return {
        "title": "เคสฉุกเฉินทางอายุรกรรม & หัวใจ (ตัวอย่าง)",
        "description": "ชุดคำถามตัวอย่างพร้อมข้อมูล Clinical, การจับเวลา และหลายรูปแบบคำถาม",
        "questions": [
            {
                "id": str(uuid.uuid4()),
                "question": "ผู้ป่วยชายอายุ 62 ปี มาห้องฉุกเฉินด้วยอาการเจ็บแน่นหน้าอกตรงกลางร้าวไปแขนซ้าย เหงื่อแตก คลื่นไส้ 45 นาทีก่อนมา รพ. ตรวจ EKG พบ ST elevation ที่ lead II, III, aVF การวินิจฉัยที่เหมาะสมที่สุดคือข้อใด?",
                "clinical_info": "CC: เจ็บแน่นหน้าอก 45 นาที\nVital Signs: BP 92/60 mmHg, HR 54 bpm, RR 22/min, SpO2 97% (RA), BT 36.8°C\nPE: JVP engorged, lungs clear both sides, no murmur",
                "media": [],
                "type": "multiple_choice",
                "time_limit": 30,
                "points_mode": "standard",
                "answer_mode": "single",
                "options": [
                    {"text": "Inferior wall STEMI with RV infarction", "is_correct": True},
                    {"text": "Anterior wall STEMI", "is_correct": False},
                    {"text": "Acute Pulmonary Embolism", "is_correct": False},
                    {"text": "Aortic Dissection Type A", "is_correct": False},
                ],
                "accepted_answers": [],
            },
            {
                "id": str(uuid.uuid4()),
                "question": "ในผู้ป่วยรายนี้ (Inferior STEMI + RV infarction ความดันโลหิต 92/60 mmHg) ยาใดต่อไปนี้ที่ห้ามให้ (Contraindicated) เนื่องจากจะทำให้ preload ลดลงอย่างรุนแรง?",
                "clinical_info": "BP 92/60 mmHg, HR 54 bpm | Right-sided EKG (V4R): ST elevation 2 mm",
                "media": [],
                "type": "multiple_answer",
                "time_limit": 30,
                "points_mode": "double",
                "answer_mode": "multiple",
                "options": [
                    {"text": "Sublingual Nitroglycerin (NTG)", "is_correct": True},
                    {"text": "Intravenous Morphine", "is_correct": True},
                    {"text": "Aspirin 300 mg chewable", "is_correct": False},
                    {"text": "Normal Saline (NSS) fluid bolus", "is_correct": False},
                ],
                "accepted_answers": [],
            },
            {
                "id": str(uuid.uuid4()),
                "question": "ผู้ป่วยภาวะ Anaphylaxis ที่มีความดันโลหิตต่ำและหายใจมีเสียง Wheezing ควรได้รับยา Epinephrine ฉีดเข้ากล้ามเนื้อ (IM) บริเวณต้นขาด้านข้าง (anterolateral thigh) เป็นอันดับแรก ใช่หรือไม่?",
                "clinical_info": "Vital Signs: BP 78/48 mmHg, HR 128 bpm, RR 28/min, SpO2 91%\nSkin: Generalized urticaria & angioedema",
                "media": [],
                "type": "true_false",
                "time_limit": 20,
                "points_mode": "standard",
                "answer_mode": "single",
                "options": [
                    {"text": "จริง (True)", "is_correct": True},
                    {"text": "เท็จ (False)", "is_correct": False},
                ],
                "accepted_answers": [],
            },
        ],
    }


# ---------------------------------------------------------------------------
# Report Export Helpers (XLSX & CSV)
# ---------------------------------------------------------------------------

def build_report_xlsx(report: dict) -> bytes:
    # Sheet 1: Player Rankings
    s1_rows = [
        ["อันดับ (Rank)", "ชื่อผู้เข้าแข่งขัน", "สัญลักษณ์", "คะแนนรวม", "ตอบถูก (ข้อ)", "จำนวนข้อทั้งหมด", "ความแม่นยำ (%)", "คอมโบสูงสุด (Max Streak)"]
    ]
    for p in report.get("leaderboard", []):
        s1_rows.append(
            [
                p.get("rank", ""),
                p.get("name", ""),
                p.get("avatar", ""),
                p.get("score", 0),
                p.get("correct_count", 0),
                report.get("question_count", 0),
                f"{p.get('accuracy', 0)}%",
                p.get("max_streak", 0),
            ]
        )

    # Sheet 2: Question-by-Question Analysis
    s2_rows = [
        [
            "ข้อที่",
            "คำถาม",
            "ข้อมูลทางคลินิก (Clinical Info)",
            "คำตอบที่ถูกต้อง",
            "ตอบถูก (คน)",
            "ผู้เล่นทั้งหมด (คน)",
            "อัตราการตอบถูก (%)",
            "รายชื่อผู้ตอบถูก",
            "รายชื่อผู้ตอบผิด (พร้อมคำตอบที่เลือก)",
        ]
    ]
    for q in report.get("questions", []):
        correct_names = ", ".join(p["name"] for p in q.get("correct_players", [])) or "-"
        wrong_names = ", ".join(f"{p['name']} ({p['chosen_label']})" for p in q.get("wrong_players", [])) or "-"
        s2_rows.append(
            [
                q.get("index", ""),
                q.get("question", ""),
                q.get("clinical_info", "") or "-",
                q.get("correct_answer_text", ""),
                q.get("correct_count", 0),
                q.get("total_players", 0),
                f"{q.get('accuracy', 0)}%",
                correct_names,
                wrong_names,
            ]
        )

    # Sheet 3: Detailed Answer Matrix
    s3_rows = [["ข้อที่", "คำถาม", "ชื่อผู้เล่น", "สถานะ", "คำตอบที่เลือก", "คะแนนที่ได้", "เวลาที่ใช้ (วินาที)"]]
    for q in report.get("questions", []):
        for p in q.get("correct_players", []):
            s3_rows.append(
                [
                    q["index"],
                    q["question"],
                    p["name"],
                    "✅ ตอบถูก",
                    p.get("chosen_label", ""),
                    p.get("points", 0),
                    p.get("response_time", ""),
                ]
            )
        for p in q.get("wrong_players", []):
            s3_rows.append(
                [
                    q["index"],
                    q["question"],
                    p["name"],
                    "❌ ตอบผิด",
                    p.get("chosen_label", ""),
                    0,
                    p.get("response_time") if p.get("response_time") is not None else "ไม่ทันเวลา",
                ]
            )

    return build_xlsx(
        [
            {"name": "สรุปคะแนนผู้เล่น", "rows": s1_rows},
            {"name": "วิเคราะห์รายข้อ", "rows": s2_rows},
            {"name": "รายละเอียดคำตอบ", "rows": s3_rows},
        ]
    )


def build_report_csv(report: dict) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["รายงานผล QuizLive", report.get("quiz_title", ""), f"PIN: {report.get('pin', '')}", f"วันที่: {report.get('started_at', '')}"])
    writer.writerow([])
    writer.writerow(["=== สรุปคะแนนผู้เข้าแข่งขัน ==="])
    writer.writerow(["Rank", "ชื่อผู้เข้าแข่งขัน", "คะแนนรวม", "ตอบถูก", "จำนวนข้อ", "ความแม่นยำ (%)"])
    for p in report.get("leaderboard", []):
        writer.writerow([p["rank"], p["name"], p["score"], p["correct_count"], report.get("question_count", 0), f"{p['accuracy']}%"])
    writer.writerow([])
    writer.writerow(["=== วิเคราะห์รายข้อ ==="])
    writer.writerow(["ข้อที่", "คำถาม", "ข้อมูลคลินิก", "คำตอบที่ถูกต้อง", "ความแม่นยำ", "ผู้ตอบถูก", "ผู้ตอบผิด (คำตอบที่เลือก)"])
    for q in report.get("questions", []):
        c_list = "; ".join(p["name"] for p in q.get("correct_players", [])) or "-"
        w_list = "; ".join(f"{p['name']} ({p['chosen_label']})" for p in q.get("wrong_players", [])) or "-"
        writer.writerow(
            [
                q["index"],
                q["question"],
                q.get("clinical_info", ""),
                q.get("correct_answer_text", ""),
                f"{q['accuracy']}% ({q['correct_count']}/{q['total_players']})",
                c_list,
                w_list,
            ]
        )
    # UTF-8 with BOM for seamless Thai display in Microsoft Excel
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


# ---------------------------------------------------------------------------
# HTTP Request Handler
# ---------------------------------------------------------------------------

class QuizHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), format % args))

    def send_json(self, status: int, data: dict, extra_headers: dict = None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def get_auth_user(self):
        token = None
        auth_header = self.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:].strip()
        if not token:
            cookie_header = self.headers.get("Cookie", "")
            if cookie_header:
                c = cookies.SimpleCookie()
                c.load(cookie_header)
                if "ql_token" in c:
                    token = c["ql_token"].value
        if not token:
            return None
        with db_lock:
            conn = get_db()
            row = conn.execute(
                """
                SELECT u.id, u.username, u.display_name, u.created_at
                FROM auth_tokens t
                JOIN users u ON u.id = t.user_id
                WHERE t.token = ?
                """,
                (token,),
            ).fetchone()
            conn.close()
        return dict(row) if row else None

    def serve_file(self, filepath: str):
        if not os.path.isfile(filepath):
            self.send_error(404, "File Not Found")
            return
        ctype, _ = mimetypes.guess_type(filepath)
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"

        file_size = os.path.getsize(filepath)
        range_header = self.headers.get("Range")
        if range_header and range_header.startswith("bytes="):
            try:
                range_spec = range_header.replace("bytes=", "").split(",")[0]
                start_s, end_s = range_spec.split("-")
                start = int(start_s) if start_s else 0
                end = int(end_s) if end_s else file_size - 1
                end = min(end, file_size - 1)
                if start > end or start >= file_size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{file_size}")
                    self.end_headers()
                    return
                chunk_len = end - start + 1
                self.send_response(206)
                self.send_header("Content-Type", ctype)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
                self.send_header("Content-Length", str(chunk_len))
                self.end_headers()
                with open(filepath, "rb") as f:
                    f.seek(start)
                    remaining = chunk_len
                    while remaining > 0:
                        data = f.read(min(65536, remaining))
                        if not data:
                            break
                        self.wfile.write(data)
                        remaining -= len(data)
                return
            except Exception:
                pass

        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(file_size))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        with open(filepath, "rb") as f:
            while True:
                data = f.read(65536)
                if not data:
                    break
                self.wfile.write(data)

    # ------------------------------ GET -----------------------------------

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        # Static uploads
        if path.startswith("/uploads/"):
            fname = os.path.basename(urllib.parse.unquote(path[len("/uploads/"):]))
            self.serve_file(os.path.join(UPLOAD_DIR, fname))
            return

        # API routes
        if path == "/api/server-info":
            port = self.server.server_port
            lan_ip = get_lan_ip()
            self.send_json(200, {"lan_ip": lan_ip, "port": port, "base_url": f"http://{lan_ip}:{port}"})
            return

        if path == "/api/auth/me":
            user = self.get_auth_user()
            self.send_json(200, {"user": user})
            return

        if path == "/api/quizzes":
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            with db_lock:
                conn = get_db()
                rows = conn.execute(
                    "SELECT id, title, description, questions_json, created_at, updated_at FROM quizzes WHERE user_id = ? ORDER BY updated_at DESC",
                    (user["id"],),
                ).fetchall()
                conn.close()
            quizzes = []
            for r in rows:
                qlist = json.loads(r["questions_json"])
                pdf_cnt = sum(1 for item in qlist if item.get("type") == "pdf_slide")
                quiz_cnt = len(qlist) - pdf_cnt
                quizzes.append(
                    {
                        "id": r["id"],
                        "title": r["title"],
                        "description": r["description"],
                        "question_count": quiz_cnt,
                        "pdf_slide_count": pdf_cnt,
                        "total_slides": len(qlist),
                        "created_at": r["created_at"],
                        "updated_at": r["updated_at"],
                    }
                )
            self.send_json(200, {"quizzes": quizzes})
            return

        m = re.match(r"^/api/quizzes/(\d+)$", path)
        if m:
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            qid = int(m.group(1))
            with db_lock:
                conn = get_db()
                row = conn.execute(
                    "SELECT * FROM quizzes WHERE id = ? AND user_id = ?",
                    (qid, user["id"]),
                ).fetchone()
                conn.close()
            if not row:
                self.send_json(404, {"error": "ไม่พบควิซนี้"})
                return
            self.send_json(
                200,
                {
                    "quiz": {
                        "id": row["id"],
                        "title": row["title"],
                        "description": row["description"],
                        "questions": json.loads(row["questions_json"]),
                        "created_at": row["created_at"],
                        "updated_at": row["updated_at"],
                    }
                },
            )
            return

        # Live Session SSE Stream
        m = re.match(r"^/api/sessions/([0-9]{6})/events$", path)
        if m:
            pin = m.group(1)
            role = qs.get("role", ["player"])[0]
            player_id = qs.get("player_id", [None])[0]
            with sessions_lock:
                sess = live_sessions.get(pin)
                if not sess:
                    self.send_json(404, {"error": "ไม่พบห้องเกม PIN นี้"})
                    return
                if role == "host":
                    user = self.get_auth_user()
                    if not user or user["id"] != sess.host_user_id:
                        self.send_json(403, {"error": "ไม่มีสิทธิ์เข้าถึงหน้าจอผู้จัดห้องนี้"})
                        return
                q = sess.add_subscriber(role, player_id)
                initial = sess.snapshot_for(role, player_id)

            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.send_header("X-Accel-Buffering", "no")
            self.end_headers()

            try:
                first_msg = f"event: state\ndata: {json.dumps(initial, ensure_ascii=False)}\n\n".encode("utf-8")
                self.wfile.write(first_msg)
                self.wfile.flush()
                while True:
                    try:
                        ev_name, payload = q.get(timeout=12)
                        msg = f"event: {ev_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")
                        self.wfile.write(msg)
                        self.wfile.flush()
                    except queue.Empty:
                        self.wfile.write(b": heartbeat\n\n")
                        self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            finally:
                with sessions_lock:
                    sess.remove_subscriber(q)
            return

        # Live Session Snapshot (for quick check / reconnect)
        m = re.match(r"^/api/sessions/([0-9]{6})/state$", path)
        if m:
            pin = m.group(1)
            role = qs.get("role", ["player"])[0]
            player_id = qs.get("player_id", [None])[0]
            with sessions_lock:
                sess = live_sessions.get(pin)
                if not sess:
                    self.send_json(404, {"error": "ไม่พบห้องเกม PIN นี้"})
                    return
                if role == "host":
                    user = self.get_auth_user()
                    if not user or user["id"] != sess.host_user_id:
                        self.send_json(403, {"error": "ไม่มีสิทธิ์เข้าถึง"})
                        return
                snap = sess.snapshot_for(role, player_id)
            self.send_json(200, snap)
            return

        # Reports List
        if path == "/api/reports":
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            with db_lock:
                conn = get_db()
                rows = conn.execute(
                    """
                    SELECT id, quiz_id, quiz_title, pin, started_at, ended_at, player_count, question_count, avg_accuracy
                    FROM session_reports
                    WHERE user_id = ?
                    ORDER BY id DESC
                    """,
                    (user["id"],),
                ).fetchall()
                conn.close()
            self.send_json(200, {"reports": [dict(r) for r in rows]})
            return

        # Single Report Detail
        m = re.match(r"^/api/reports/(\d+)$", path)
        if m:
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            rid = int(m.group(1))
            with db_lock:
                conn = get_db()
                row = conn.execute(
                    "SELECT * FROM session_reports WHERE id = ? AND user_id = ?",
                    (rid, user["id"]),
                ).fetchone()
                conn.close()
            if not row:
                self.send_json(404, {"error": "ไม่พบรายงานนี้"})
                return
            rep = json.loads(row["report_json"])
            rep["id"] = row["id"]
            self.send_json(200, {"report": rep})
            return

        # Report Export: Excel (.xlsx) or CSV (.csv)
        m = re.match(r"^/api/reports/(\d+)/export\.(xlsx|csv)$", path)
        if m:
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            rid = int(m.group(1))
            ext = m.group(2)
            with db_lock:
                conn = get_db()
                row = conn.execute(
                    "SELECT * FROM session_reports WHERE id = ? AND user_id = ?",
                    (rid, user["id"]),
                ).fetchone()
                conn.close()
            if not row:
                self.send_json(404, {"error": "ไม่พบรายงานนี้"})
                return
            rep = json.loads(row["report_json"])
            safe_title = re.sub(r"[^A-Za-z0-9_-]+", "_", rep.get("quiz_title", "report")).strip("_") or "quiz_report"
            filename = f"QuizLive_Report_{safe_title}_{rep.get('pin', rid)}.{ext}"

            if ext == "xlsx":
                payload = build_report_xlsx(rep)
                ctype = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            else:
                payload = build_report_csv(rep)
                ctype = "text/csv; charset=utf-8"

            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        # Static Files & SPA fallback (/play, /studio, /reports, etc.)
        rel = path.lstrip("/")
        if rel == "" or not os.path.isfile(os.path.join(STATIC_DIR, rel)):
            self.serve_file(os.path.join(STATIC_DIR, "index.html"))
            return
        self.serve_file(os.path.join(STATIC_DIR, rel))

    # ------------------------------ POST ----------------------------------

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        # Auth: Register
        if path == "/api/auth/register":
            data = self.read_json()
            username = (data.get("username") or "").strip().lower()
            display_name = (data.get("display_name") or "").strip() or username
            password = data.get("password") or ""

            if len(username) < 3:
                self.send_json(400, {"error": "ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร"})
                return
            if len(password) < 4:
                self.send_json(400, {"error": "รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร"})
                return

            pw_hash = hash_password(password)
            token = secrets.token_urlsafe(32)
            created = now_iso()

            with db_lock:
                conn = get_db()
                try:
                    cur = conn.execute(
                        "INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)",
                        (username, display_name, pw_hash, created),
                    )
                    user_id = cur.lastrowid
                    conn.execute(
                        "INSERT INTO auth_tokens (token, user_id, created_at) VALUES (?, ?, ?)",
                        (token, user_id, created),
                    )
                    conn.commit()
                except sqlite3.IntegrityError:
                    conn.close()
                    self.send_json(409, {"error": "ชื่อผู้ใช้นี้ถูกใช้งานแล้ว กรุณาใช้ชื่ออื่น"})
                    return
                conn.close()

            self.send_json(
                201,
                {
                    "user": {"id": user_id, "username": username, "display_name": display_name},
                    "token": token,
                },
                extra_headers={"Set-Cookie": f"ql_token={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"},
            )
            return

        # Auth: Login
        if path == "/api/auth/login":
            data = self.read_json()
            username = (data.get("username") or "").strip().lower()
            password = data.get("password") or ""
            with db_lock:
                conn = get_db()
                row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
                if not row or not verify_password(password, row["password_hash"]):
                    conn.close()
                    self.send_json(401, {"error": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"})
                    return
                token = secrets.token_urlsafe(32)
                conn.execute(
                    "INSERT INTO auth_tokens (token, user_id, created_at) VALUES (?, ?, ?)",
                    (token, row["id"], now_iso()),
                )
                conn.commit()
                conn.close()

            self.send_json(
                200,
                {
                    "user": {"id": row["id"], "username": row["username"], "display_name": row["display_name"]},
                    "token": token,
                },
                extra_headers={"Set-Cookie": f"ql_token={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"},
            )
            return

        # Auth: Logout
        if path == "/api/auth/logout":
            cookie_header = self.headers.get("Cookie", "")
            token = None
            if cookie_header:
                c = cookies.SimpleCookie()
                c.load(cookie_header)
                if "ql_token" in c:
                    token = c["ql_token"].value
            if token:
                with db_lock:
                    conn = get_db()
                    conn.execute("DELETE FROM auth_tokens WHERE token = ?", (token,))
                    conn.commit()
                    conn.close()
            self.send_json(
                200,
                {"ok": True},
                extra_headers={"Set-Cookie": "ql_token=; Path=/; HttpOnly; Max-Age=0"},
            )
            return

        # Media Upload (Raw Binary for unlimited images & videos)
        if path == "/api/media/upload":
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 150 * 1024 * 1024:
                self.send_json(400, {"error": "ไฟล์ไม่ถูกต้องหรือมีขนาดเกิน 150MB"})
                return
            orig_name = urllib.parse.unquote(self.headers.get("X-Filename", "upload.bin"))
            ctype = self.headers.get("Content-Type", "application/octet-stream")
            ext = os.path.splitext(orig_name)[1].lower()
            if not ext:
                ext = mimetypes.guess_extension(ctype) or ".bin"
            safe_ext = re.sub(r"[^a-z0-9.]", "", ext)[:10] or ".bin"
            stored_name = f"{uuid.uuid4().hex}{safe_ext}"
            dest = os.path.join(UPLOAD_DIR, stored_name)

            remaining = length
            with open(dest, "wb") as f:
                while remaining > 0:
                    chunk = self.rfile.read(min(65536, remaining))
                    if not chunk:
                        break
                    f.write(chunk)
                    remaining -= len(chunk)

            media_kind = "video" if ctype.startswith("video/") or safe_ext in (".mp4", ".webm", ".mov", ".m4v", ".ogg") else "image"
            self.send_json(
                201,
                {
                    "id": uuid.uuid4().hex,
                    "url": f"/uploads/{stored_name}",
                    "name": orig_name,
                    "kind": media_kind,
                    "mime": ctype,
                },
            )
            return

        # Create Sample Medical Quiz in user's own Library
        if path == "/api/quizzes/sample":
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            sample = get_sample_medical_quiz()
            now = now_iso()
            with db_lock:
                conn = get_db()
                cur = conn.execute(
                    "INSERT INTO quizzes (user_id, title, description, questions_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (user["id"], sample["title"], sample["description"], json.dumps(sample["questions"], ensure_ascii=False), now, now),
                )
                qid = cur.lastrowid
                conn.commit()
                conn.close()
            self.send_json(201, {"id": qid})
            return

        # Create Quiz
        if path == "/api/quizzes":
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            data = self.read_json()
            title = (data.get("title") or "").strip() or "ควิซไม่มีชื่อ"
            description = (data.get("description") or "").strip()
            questions = data.get("questions", [])
            err = validate_quiz_questions(questions)
            if err:
                self.send_json(400, {"error": err})
                return
            now = now_iso()
            with db_lock:
                conn = get_db()
                cur = conn.execute(
                    "INSERT INTO quizzes (user_id, title, description, questions_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (user["id"], title, description, json.dumps(questions, ensure_ascii=False), now, now),
                )
                qid = cur.lastrowid
                conn.commit()
                conn.close()
            self.send_json(201, {"id": qid, "updated_at": now})
            return

        # Duplicate Quiz
        m = re.match(r"^/api/quizzes/(\d+)/duplicate$", path)
        if m:
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            qid = int(m.group(1))
            with db_lock:
                conn = get_db()
                row = conn.execute("SELECT * FROM quizzes WHERE id = ? AND user_id = ?", (qid, user["id"])).fetchone()
                if not row:
                    conn.close()
                    self.send_json(404, {"error": "ไม่พบควิซ"})
                    return
                now = now_iso()
                cur = conn.execute(
                    "INSERT INTO quizzes (user_id, title, description, questions_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (user["id"], f"{row['title']} (สำเนา)", row["description"], row["questions_json"], now, now),
                )
                new_id = cur.lastrowid
                conn.commit()
                conn.close()
            self.send_json(201, {"id": new_id})
            return

        # Create Live Session (Host Screen)
        if path == "/api/sessions":
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            data = self.read_json()
            quiz_id = data.get("quiz_id")
            with db_lock:
                conn = get_db()
                row = conn.execute(
                    "SELECT * FROM quizzes WHERE id = ? AND user_id = ?",
                    (quiz_id, user["id"]),
                ).fetchone()
                conn.close()
            if not row:
                self.send_json(404, {"error": "ไม่พบควิซนี้ในคลังของคุณ"})
                return
            questions = json.loads(row["questions_json"])
            err = validate_quiz_questions(questions)
            if err:
                self.send_json(400, {"error": err})
                return

            with sessions_lock:
                pin = f"{random.randint(100000, 999999)}"
                while pin in live_sessions:
                    pin = f"{random.randint(100000, 999999)}"
                sess = LiveSession(pin, user["id"], row["id"], row["title"], questions)
                live_sessions[pin] = sess
                snap = sess.snapshot_for("host")
            self.send_json(201, snap)
            return

        # Player Join Session via PIN
        m = re.match(r"^/api/sessions/([0-9]{6})/join$", path)
        if m:
            pin = m.group(1)
            data = self.read_json()
            with sessions_lock:
                sess = live_sessions.get(pin)
                if not sess:
                    self.send_json(404, {"error": "ไม่พบห้องเกม PIN นี้ กรุณาตรวจสอบ PIN อีกครั้ง"})
                    return
                if sess.state == "podium":
                    self.send_json(400, {"error": "เกมห้องนี้จบลงแล้ว"})
                    return
                player, err = sess.join_player(
                    data.get("name", ""),
                    data.get("avatar", "🩺"),
                    data.get("badge_color", "#7c3aed"),
                )
                if err:
                    self.send_json(400, {"error": err})
                    return
                sess.broadcast("state")
                snap = sess.snapshot_for("player", player["id"])
            self.send_json(200, {"player": player, "session": snap})
            return

        # Player Submit Answer
        m = re.match(r"^/api/sessions/([0-9]{6})/answer$", path)
        if m:
            pin = m.group(1)
            data = self.read_json()
            player_id = data.get("player_id")
            selected_indices = data.get("selected_indices", [])
            answer_text = data.get("answer_text", "")
            with sessions_lock:
                sess = live_sessions.get(pin)
                if not sess:
                    self.send_json(404, {"error": "ไม่พบห้องเกม"})
                    return
                rec, err = sess.submit_answer(player_id, selected_indices, answer_text)
                if err:
                    self.send_json(400, {"error": err})
                    return
                sess.broadcast("state")
                snap = sess.snapshot_for("player", player_id)
            self.send_json(200, {"accepted": True, "session": snap})
            return

        # Host Control Action (start | reveal | leaderboard | next | finish)
        m = re.match(r"^/api/sessions/([0-9]{6})/control$", path)
        if m:
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            pin = m.group(1)
            data = self.read_json()
            action = data.get("action")
            with sessions_lock:
                sess = live_sessions.get(pin)
                if not sess:
                    self.send_json(404, {"error": "ไม่พบห้องเกม"})
                    return
                if sess.host_user_id != user["id"]:
                    self.send_json(403, {"error": "คุณไม่ใช่ผู้จัดห้องเกมนี้"})
                    return

                if action == "start":
                    if len(sess.questions) > 0:
                        sess.start_question(0)
                elif action == "reveal":
                    sess.reveal_question()
                elif action == "leaderboard":
                    if sess.state == "question":
                        sess.reveal_question()
                    sess.state = "leaderboard"
                elif action == "prev":
                    prev_idx = sess.current_index - 1
                    if prev_idx >= 0:
                        sess.start_question(prev_idx)
                elif action == "next":
                    next_idx = sess.current_index + 1
                    if next_idx < len(sess.questions):
                        sess.start_question(next_idx)
                    else:
                        sess.state = "podium"
                        sess.build_and_save_report()
                elif action == "finish":
                    if sess.state == "question":
                        sess.reveal_question()
                    sess.state = "podium"
                    sess.build_and_save_report()
                else:
                    self.send_json(400, {"error": "คำสั่งไม่ถูกต้อง"})
                    return

                sess.broadcast("state")
                snap = sess.snapshot_for("host")
            self.send_json(200, snap)
            return

        self.send_json(404, {"error": "Not found"})

    # ------------------------------ PUT -----------------------------------

    def do_PUT(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        m = re.match(r"^/api/quizzes/(\d+)$", path)
        if m:
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            qid = int(m.group(1))
            data = self.read_json()
            title = (data.get("title") or "").strip() or "ควิซไม่มีชื่อ"
            description = (data.get("description") or "").strip()
            questions = data.get("questions", [])
            err = validate_quiz_questions(questions)
            if err:
                self.send_json(400, {"error": err})
                return
            now = now_iso()
            with db_lock:
                conn = get_db()
                cur = conn.execute(
                    "UPDATE quizzes SET title = ?, description = ?, questions_json = ?, updated_at = ? WHERE id = ? AND user_id = ?",
                    (title, description, json.dumps(questions, ensure_ascii=False), now, qid, user["id"]),
                )
                conn.commit()
                updated = cur.rowcount
                conn.close()
            if updated == 0:
                self.send_json(404, {"error": "ไม่พบควิซหรือไม่มีสิทธิ์แก้ไข"})
                return
            self.send_json(200, {"id": qid, "updated_at": now})
            return

        self.send_json(404, {"error": "Not found"})

    # ------------------------------ DELETE --------------------------------

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        m = re.match(r"^/api/quizzes/(\d+)$", path)
        if m:
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            qid = int(m.group(1))
            with db_lock:
                conn = get_db()
                cur = conn.execute("DELETE FROM quizzes WHERE id = ? AND user_id = ?", (qid, user["id"]))
                conn.commit()
                deleted = cur.rowcount
                conn.close()
            if deleted == 0:
                self.send_json(404, {"error": "ไม่พบควิซ"})
                return
            self.send_json(200, {"deleted": True})
            return

        m = re.match(r"^/api/reports/(\d+)$", path)
        if m:
            user = self.get_auth_user()
            if not user:
                self.send_json(401, {"error": "กรุณาเข้าสู่ระบบก่อน"})
                return
            rid = int(m.group(1))
            with db_lock:
                conn = get_db()
                cur = conn.execute("DELETE FROM session_reports WHERE id = ? AND user_id = ?", (rid, user["id"]))
                conn.commit()
                deleted = cur.rowcount
                conn.close()
            if deleted == 0:
                self.send_json(404, {"error": "ไม่พบรายงาน"})
                return
            self.send_json(200, {"deleted": True})
            return

        self.send_json(404, {"error": "Not found"})


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    init_db()
    port = int(os.environ.get("PORT", "8080"))
    host = os.environ.get("HOST", "0.0.0.0")

    timer_thread = threading.Thread(target=session_timer_loop, daemon=True)
    timer_thread.start()

    server = ReusableThreadingHTTPServer((host, port), QuizHandler)
    lan_ip = get_lan_ip()
    print("=" * 62)
    print("  QuizLive Studio Server is running!")
    print(f"  Local URL : http://localhost:{port}")
    print(f"  LAN URL   : http://{lan_ip}:{port}  (สำหรับมือถือใน Wi-Fi เดียวกัน)")
    print(f"  Join Page : http://{lan_ip}:{port}/play")
    print("=" * 62)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
        server.shutdown()


if __name__ == "__main__":
    main()
