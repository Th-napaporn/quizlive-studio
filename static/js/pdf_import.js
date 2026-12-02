/**
 * PDF Page-by-Page Slide Importer
 * Renders every page of an uploaded .pdf into crisp slide images using PDF.js,
 * allowing instructors to import PDF pages directly as presentation slides
 * and insert quiz questions anywhere between pages.
 */
(function (global) {
  "use strict";

  const PDFJS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
  const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  let pdfjsReadyPromise = null;

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfjsReadyPromise) return pdfjsReadyPromise;
    pdfjsReadyPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = PDFJS_CDN;
      s.async = true;
      s.onload = () => {
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
          resolve(window.pdfjsLib);
        } else {
          reject(new Error("โหลด PDF.js ไม่สำเร็จ"));
        }
      };
      s.onerror = () => reject(new Error("ไม่สามารถโหลด PDF.js ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต"));
      document.head.appendChild(s);
    });
    return pdfjsReadyPromise;
  }

  async function renderPageToCanvas(pdfDoc, pageNum, targetWidth = 1440) {
    const page = await pdfDoc.getPage(pageNum);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(2.2, Math.max(0.4, targetWidth / Math.max(1, baseVp.width)));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas;
  }

  function canvasToBlob(canvas, type = "image/jpeg", quality = 0.88) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("ไม่สามารถแปลงหน้าสไลด์เป็นรูปภาพได้"));
      }, type, quality);
    });
  }

  /**
   * Loads a PDF file and generates fast preview thumbnails for every page.
   * Returns { pdfDoc, filename, pages: [{ pageNum, thumbUrl, selected }] }
   */
  async function loadPdfPreviews(file, onProgress) {
    const lib = await loadPdfJs();
    const arrayBuffer = await file.arrayBuffer();
    const pdfDoc = await lib.getDocument({ data: arrayBuffer }).promise;
    const total = pdfDoc.numPages;
    const pages = [];

    for (let p = 1; p <= total; p++) {
      if (onProgress) onProgress(p, total);
      const thumbCanvas = await renderPageToCanvas(pdfDoc, p, 340);
      const thumbUrl = thumbCanvas.toDataURL("image/jpeg", 0.78);
      pages.push({
        pageNum: p,
        thumbUrl,
        selected: true,
      });
    }

    return { pdfDoc, filename: file.name, totalPages: total, pages };
  }

  /**
   * Renders selected pages at crisp projector resolution and uploads each page
   * to /api/media/upload, returning an array of pdf_slide objects.
   */
  async function exportSelectedPagesAsSlides(pdfDoc, filename, selectedPageNums, onProgress) {
    const slides = [];
    const total = selectedPageNums.length;

    for (let i = 0; i < total; i++) {
      const pageNum = selectedPageNums[i];
      if (onProgress) onProgress(i + 1, total, pageNum);

      const hiCanvas = await renderPageToCanvas(pdfDoc, pageNum, 1500);
      const blob = await canvasToBlob(hiCanvas, "image/jpeg", 0.88);
      const safeFile = `${filename.replace(/\.pdf$/i, "")}_page_${pageNum}.jpg`;

      const res = await fetch("/api/media/upload", {
        method: "POST",
        headers: {
          "X-Filename": encodeURIComponent(safeFile),
          "Content-Type": "image/jpeg",
        },
        body: blob,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `อัปโหลดหน้า ${pageNum} ไม่สำเร็จ`);

      slides.push({
        id: (typeof crypto !== "undefined" && crypto.randomUUID)
          ? crypto.randomUUID()
          : "pdf_" + Date.now() + "_" + pageNum + "_" + Math.random().toString(36).slice(2, 6),
        type: "pdf_slide",
        slide_title: `${filename.replace(/\.pdf$/i, "")} — หน้า ${pageNum}`,
        pdf_image: data.url,
        pdf_page: pageNum,
        pdf_filename: filename,
        question: "",
        clinical_info: "",
        media: [],
        time_limit: 0,
        points_mode: "none",
        answer_mode: "single",
        options: [],
        accepted_answers: [],
      });
    }

    return slides;
  }

  global.QuizPDFImport = {
    loadPdfPreviews,
    exportSelectedPagesAsSlides,
  };
})(window);
