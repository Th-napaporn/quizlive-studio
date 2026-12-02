/**
 * Pure-JS Client-Side Excel (.xlsx) & CSV (UTF-8 BOM) Exporter
 * Generates genuine 3-sheet OpenXML .xlsx files directly in the browser (zero server needed!).
 */
(function (global) {
  "use strict";

  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function xmlEsc(str) {
    return String(str ?? "")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function colLetter(idx) {
    let res = "";
    let n = idx + 1;
    while (n > 0) {
      const rem = (n - 1) % 26;
      n = Math.floor((n - 1) / 26);
      res = String.fromCharCode(65 + rem) + res;
    }
    return res;
  }

  /**
   * Minimal spec-compliant ZIP builder (Method 0 STORED, UTF-8 flag set)
   * files: [{ name: string, data: Uint8Array }]
   */
  function buildZip(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const data = f.data;
      const crc = crc32(data);
      const size = data.length;

      // Local File Header (30 bytes + name)
      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true); // version needed
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // method 0 (stored)
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      localParts.push(lh, data);

      // Central Directory Entry (46 bytes + name)
      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      centralParts.push(cd);

      offset += lh.length + data.length;
    }

    const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const part of localParts) { out.set(part, pos); pos += part.length; }
    for (const part of centralParts) { out.set(part, pos); pos += part.length; }
    out.set(eocd, pos);
    return out;
  }

  function buildXlsxBytes(sheets) {
    const enc = new TextEncoder();
    const files = [];
    const addXml = (name, xml) => files.push({ name, data: enc.encode(xml) });

    const overrides = sheets
      .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
      .join("");

    addXml(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        overrides +
        `</Types>`
    );

    addXml(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`
    );

    const wbSheets = sheets
      .map((sh, i) => `<sheet name="${xmlEsc(sh.name.replace(/[\[\]:*?/\\]/g, "_").slice(0, 31) || `Sheet${i + 1}`)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join("");
    const wbRels =
      sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;

    addXml(
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets>${wbSheets}</sheets></workbook>`
    );

    addXml(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels}</Relationships>`
    );

    addXml(
      "xl/styles.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<fonts count="4">` +
        `<font><sz val="11"/><name val="Kanit"/></font>` +
        `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Kanit"/></font>` +
        `<font><b/><sz val="11"/><color rgb="FF166534"/><name val="Kanit"/></font>` +
        `<font><b/><sz val="11"/><color rgb="FF9F1239"/><name val="Kanit"/></font>` +
        `</fonts>` +
        `<fills count="5">` +
        `<fill><patternFill patternType="none"/></fill>` +
        `<fill><patternFill patternType="gray125"/></fill>` +
        `<fill><patternFill patternType="solid"><fgColor rgb="FF8B72E8"/></patternFill></fill>` +
        `<fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>` +
        `<fill><patternFill patternType="solid"><fgColor rgb="FFFFE4E6"/></patternFill></fill>` +
        `</fills>` +
        `<borders count="2">` +
        `<border><left/><right/><top/><bottom/><diagonal/></border>` +
        `<border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border>` +
        `</borders>` +
        `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
        `<cellXfs count="4">` +
        `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
        `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` +
        `<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
        `<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
        `</cellXfs></styleSheet>`
    );

    sheets.forEach((sh, sIdx) => {
      const rows = sh.rows || [];
      const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 1);
      const widths = new Array(maxCols).fill(14);
      rows.forEach((r) => {
        r.forEach((val, ci) => {
          const len = Math.min(String(val ?? "").length, 46);
          if (len + 4 > widths[ci]) widths[ci] = len + 4;
        });
      });

      const colsXml = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
      const rowsXml = rows
        .map((r, rIdx) => {
          const rNum = rIdx + 1;
          const cells = r
            .map((val, cIdx) => {
              const ref = `${colLetter(cIdx)}${rNum}`;
              let styleId = rNum === 1 ? 1 : 0;
              if (rNum > 1 && typeof val === "string") {
                if (val.startsWith("✅")) styleId = 2;
                else if (val.startsWith("❌")) styleId = 3;
              }
              if (typeof val === "number" && Number.isFinite(val)) {
                return `<c r="${ref}" s="${styleId}"><v>${val}</v></c>`;
              }
              return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${xmlEsc(val)}</t></is></c>`;
            })
            .join("");
          const ht = rNum === 1 ? ' ht="26" customHeight="1"' : "";
          return `<row r="${rNum}"${ht}>${cells}</row>`;
        })
        .join("");

      addXml(
        `xl/worksheets/sheet${sIdx + 1}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${colsXml}<sheetData>${rowsXml}</sheetData></worksheet>`
      );
    });

    return buildZip(files);
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 800);
  }

  function downloadReportXlsx(report) {
    const s1 = [
      ["อันดับ (Rank)", "ชื่อผู้เข้าแข่งขัน", "สัญลักษณ์", "คะแนนรวม", "ตอบถูก (ข้อ)", "จำนวนข้อทั้งหมด", "ความแม่นยำ (%)", "คอมโบสูงสุด"],
    ];
    (report.leaderboard || []).forEach((p) => {
      s1.push([p.rank, p.name, p.avatar || "", p.score || 0, p.correct_count || 0, report.question_count || 0, `${p.accuracy || 0}%`, p.max_streak || 0]);
    });

    const s2 = [
      ["ข้อที่", "คำถาม", "ข้อมูลทางคลินิก", "คำตอบที่ถูกต้อง", "ตอบถูก (คน)", "ผู้เล่นทั้งหมด (คน)", "ความแม่นยำ (%)", "รายชื่อผู้ตอบถูก", "รายชื่อผู้ตอบผิด (พร้อมคำตอบที่เลือก)"],
    ];
    (report.questions || []).forEach((q) => {
      const cNames = (q.correct_players || []).map((p) => p.name).join(", ") || "-";
      const wNames = (q.wrong_players || []).map((p) => `${p.name} (${p.chosen_label || "-"})`).join(", ") || "-";
      s2.push([q.index, q.question, q.clinical_info || "-", q.correct_answer_text || "-", q.correct_count || 0, q.total_players || 0, `${q.accuracy || 0}%`, cNames, wNames]);
    });

    const s3 = [["ข้อที่", "คำถาม", "ชื่อผู้เล่น", "สถานะ", "คำตอบที่เลือก", "คะแนนที่ได้", "เวลาที่ใช้ (วินาที)"]];
    (report.questions || []).forEach((q) => {
      (q.correct_players || []).forEach((p) => {
        s3.push([q.index, q.question, p.name, "✅ ตอบถูก", p.chosen_label || "", p.points || 0, p.response_time ?? ""]);
      });
      (q.wrong_players || []).forEach((p) => {
        s3.push([q.index, q.question, p.name, "❌ ตอบผิด", p.chosen_label || "", 0, p.response_time ?? "ไม่ทันเวลา"]);
      });
    });

    const bytes = buildXlsxBytes([
      { name: "สรุปคะแนนผู้เล่น", rows: s1 },
      { name: "วิเคราะห์รายข้อ", rows: s2 },
      { name: "รายละเอียดคำตอบ", rows: s3 },
    ]);
    const safe = (report.quiz_title || "report").replace(/[^A-Za-z0-9ก-๙_-]+/g, "_").slice(0, 40) || "report";
    triggerDownload(
      new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      `QuizLive_Report_${safe}_${report.pin || "session"}.xlsx`
    );
  }

  function csvCell(v) {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function downloadReportCsv(report) {
    const rows = [
      ["รายงานผล QuizLive", report.quiz_title || "", `PIN: ${report.pin || ""}`, `วันที่: ${report.started_at || ""}`],
      [],
      ["=== สรุปคะแนนผู้เข้าแข่งขัน ==="],
      ["Rank", "ชื่อผู้เข้าแข่งขัน", "คะแนนรวม", "ตอบถูก", "จำนวนข้อ", "ความแม่นยำ (%)"],
      ...(report.leaderboard || []).map((p) => [p.rank, p.name, p.score || 0, p.correct_count || 0, report.question_count || 0, `${p.accuracy || 0}%`]),
      [],
      ["=== วิเคราะห์รายข้อ ==="],
      ["ข้อที่", "คำถาม", "ข้อมูลคลินิก", "คำตอบที่ถูกต้อง", "ความแม่นยำ", "ผู้ตอบถูก", "ผู้ตอบผิด (คำตอบที่เลือก)"],
      ...(report.questions || []).map((q) => [
        q.index,
        q.question,
        q.clinical_info || "",
        q.correct_answer_text || "",
        `${q.accuracy}% (${q.correct_count}/${q.total_players})`,
        (q.correct_players || []).map((p) => p.name).join("; ") || "-",
        (q.wrong_players || []).map((p) => `${p.name} (${p.chosen_label || "-"})`).join("; ") || "-",
      ]),
    ];
    const csv = "\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    const safe = (report.quiz_title || "report").replace(/[^A-Za-z0-9ก-๙_-]+/g, "_").slice(0, 40) || "report";
    triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), `QuizLive_Report_${safe}_${report.pin || "session"}.csv`);
  }

  global.QuizExport = {
    buildXlsxBytes,
    downloadReportXlsx,
    downloadReportCsv,
  };
})(window);
