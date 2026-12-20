import PDFDocument from 'pdfkit';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  CLINIC_OFFICIAL,
  DEFAULT_SECTION_ORDER,
  DOCUMENT_LABELS,
  formatAgeAndSex,
  formatDisplayDate,
  formatIndianCurrency,
  validateReceiptItems,
} from './document-helpers.js';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 48;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2; // 499.28 pt
const CONTENT_TOP = 114; // Below blue header line (~95.4 pt)
const PAGE_BODY_MAX_Y = 724; // Above footer content (~756.4 pt)
const AUTH_TOP_Y = 594; // Bottom authorization block start (ends ~746, clear of 756.4 footer)
const AUTH_SAFE_BODY_LIMIT = 588; // Body on final page of a section must end above this

let cachedAssets = null;
const MAX_PDF_CACHE = 16;
const pdfBufferCache = new Map();

function getCachedPdfBuffer(hash) {
  const buf = pdfBufferCache.get(hash);
  if (!buf) return null;
  pdfBufferCache.delete(hash);
  pdfBufferCache.set(hash, buf);
  return buf;
}

function setCachedPdfBuffer(hash, buf) {
  if (pdfBufferCache.size >= MAX_PDF_CACHE) {
    const oldest = pdfBufferCache.keys().next().value;
    if (oldest !== undefined) pdfBufferCache.delete(oldest);
  }
  pdfBufferCache.set(hash, buf);
}

function loadPDFAssets() {
  if (cachedAssets) return cachedAssets;
  const publicDir = path.join(process.cwd(), 'public');
  const letterheadPath = path.join(publicDir, 'assets', 'letterhead.jpg');
  const doctorStampPath = path.join(publicDir, 'assets', 'doctor-stamp.png');
  const doctorSignaturePath = path.join(publicDir, 'assets', 'doctor-signature.png');
  const clinicSealPath = path.join(publicDir, 'assets', 'clinic-seal.png');
  const notoSansReg = path.join(publicDir, 'fonts', 'NotoSans-Regular.ttf');
  const notoSansBold = path.join(publicDir, 'fonts', 'NotoSans-Bold.ttf');
  const notoTamilReg = path.join(publicDir, 'fonts', 'NotoSansTamil-Regular.ttf');
  const notoTamilBold = path.join(publicDir, 'fonts', 'NotoSansTamil-Bold.ttf');

  cachedAssets = {
    letterhead: fs.existsSync(letterheadPath) ? fs.readFileSync(letterheadPath) : null,
    doctorStamp: fs.existsSync(doctorStampPath) ? fs.readFileSync(doctorStampPath) : null,
    doctorSignature: fs.existsSync(doctorSignaturePath) ? fs.readFileSync(doctorSignaturePath) : null,
    clinicSeal: fs.existsSync(clinicSealPath) ? fs.readFileSync(clinicSealPath) : null,
    fonts: {
      sans: fs.readFileSync(notoSansReg),
      sansBold: fs.readFileSync(notoSansBold),
      tamil: fs.readFileSync(notoTamilReg),
      tamilBold: fs.readFileSync(notoTamilBold),
    },
  };
  return cachedAssets;
}

function isTamilCodePoint(cp) {
  return cp >= 0x0b80 && cp <= 0x0bff;
}

/**
 * Splits a token into contiguous Tamil vs non-Tamil runs so each script uses its Unicode font
 * without missing-glyph boxes or broken Indic vowel shaping.
 */
function splitScriptRuns(str) {
  const runs = [];
  let cur = '';
  let curTamil = null;
  for (const ch of String(str || '')) {
    const cp = ch.codePointAt(0);
    const tamil = isTamilCodePoint(cp);
    if (curTamil === null) {
      curTamil = tamil;
      cur = ch;
    } else if (tamil === curTamil) {
      cur += ch;
    } else {
      runs.push({ text: cur, tamil: curTamil });
      cur = ch;
      curTamil = tamil;
    }
  }
  if (cur) runs.push({ text: cur, tamil: !!curTamil });
  return runs;
}

function measureRunsWidth(doc, runs, fontSize, bold) {
  let width = 0;
  doc.fontSize(fontSize);
  for (const r of runs) {
    const fontName = r.tamil ? (bold ? 'NotoTamil-Bold' : 'NotoTamil') : (bold ? 'NotoSans-Bold' : 'NotoSans');
    doc.font(fontName);
    width += doc.widthOfString(r.text);
  }
  return width;
}

/**
 * Word-wraps mixed-script text into measurable lines for deterministic height & placement.
 */
function layoutMixedLines(doc, text, maxWidth, fontSize, bold = false) {
  const paragraphs = String(text || '').split(/\r?\n/);
  const lines = [];

  for (const para of paragraphs) {
    const trimmed = para.trimEnd();
    if (!trimmed) {
      lines.push({ runs: [], width: 0, empty: true });
      continue;
    }

    // Tokenize preserving spaces so spacing stays exact
    const words = trimmed.split(/(\s+)/).filter((w) => w.length > 0);
    let currentLineRuns = [];
    let currentLineWidth = 0;

    for (const token of words) {
      const tokenRuns = splitScriptRuns(token);
      const tokenWidth = measureRunsWidth(doc, tokenRuns, fontSize, bold);
      const isSpace = /^\s+$/.test(token);

      if (currentLineRuns.length === 0 && isSpace) {
        continue;
      }

      if (currentLineWidth + tokenWidth <= maxWidth || currentLineRuns.length === 0) {
        // Hard-break ultra-long unbroken tokens if needed
        if (currentLineRuns.length === 0 && tokenWidth > maxWidth) {
          let chunk = '';
          for (const ch of token) {
            const nextChunk = chunk + ch;
            const nextWidth = measureRunsWidth(doc, splitScriptRuns(nextChunk), fontSize, bold);
            if (nextWidth > maxWidth && chunk) {
              const chunkRuns = splitScriptRuns(chunk);
              lines.push({
                runs: chunkRuns,
                width: measureRunsWidth(doc, chunkRuns, fontSize, bold),
                empty: false,
              });
              chunk = ch;
            } else {
              chunk = nextChunk;
            }
          }
          if (chunk) {
            currentLineRuns = splitScriptRuns(chunk);
            currentLineWidth = measureRunsWidth(doc, currentLineRuns, fontSize, bold);
          }
        } else {
          currentLineRuns.push(...tokenRuns);
          currentLineWidth += tokenWidth;
        }
      } else {
        // Trim trailing spaces on completed line
        while (currentLineRuns.length > 0 && /^\s+$/.test(currentLineRuns[currentLineRuns.length - 1].text)) {
          const popped = currentLineRuns.pop();
          currentLineWidth -= measureRunsWidth(doc, [popped], fontSize, bold);
        }
        lines.push({ runs: currentLineRuns, width: currentLineWidth, empty: false });
        if (isSpace) {
          currentLineRuns = [];
          currentLineWidth = 0;
        } else {
          currentLineRuns = tokenRuns;
          currentLineWidth = tokenWidth;
        }
      }
    }

    if (currentLineRuns.length > 0) {
      while (currentLineRuns.length > 0 && /^\s+$/.test(currentLineRuns[currentLineRuns.length - 1].text)) {
        const popped = currentLineRuns.pop();
        currentLineWidth -= measureRunsWidth(doc, [popped], fontSize, bold);
      }
      if (currentLineRuns.length > 0) {
        lines.push({ runs: currentLineRuns, width: currentLineWidth, empty: false });
      }
    }
  }

  return lines;
}

function measureMixedText(doc, text, { width = CONTENT_WIDTH, fontSize = 10, bold = false, lineHeight = 1.42 } = {}) {
  const lines = layoutMixedLines(doc, text, width, fontSize, bold);
  const step = fontSize * lineHeight;
  return {
    lines,
    step,
    height: Math.max(lines.length, 1) * step,
  };
}

function drawMixedLines(doc, layout, x, y, { width = CONTENT_WIDTH, fontSize = 10, bold = false, color = '#1e293b', align = 'left' } = {}) {
  let curY = y;
  doc.fillColor(color).fontSize(fontSize);

  for (const line of layout.lines) {
    if (!line.empty && line.runs.length > 0) {
      let startX = x;
      if (align === 'right') startX = x + Math.max(0, width - line.width);
      else if (align === 'center') startX = x + Math.max(0, (width - line.width) / 2);

      let cursorX = startX;
      for (const r of line.runs) {
        const fontName = r.tamil ? (bold ? 'NotoTamil-Bold' : 'NotoTamil') : (bold ? 'NotoSans-Bold' : 'NotoSans');
        doc.font(fontName);
        doc.text(r.text, cursorX, curY, { lineBreak: false });
        cursorX += doc.widthOfString(r.text);
      }
    }
    curY += layout.step;
  }

  return curY;
}

function drawMixedText(doc, text, x, y, opts = {}) {
  const layout = measureMixedText(doc, text, opts);
  return drawMixedLines(doc, layout, x, y, opts);
}

function applyLetterheadBackground(doc, assets) {
  if (assets.letterhead) {
    doc.image(assets.letterhead, 0, 0, {
      fit: [A4_WIDTH, A4_HEIGHT],
      align: 'center',
      valign: 'center',
    });
  }
}

function drawAuthorizationBlock(doc, labels, assets) {
  // C. Rectangular doctor's details stamp in bottom-left blank space, tilted -6° like a real physical impression
  if (assets?.doctorStamp) {
    const stampW = 186;
    const stampH = 70; // exact 1024:384 aspect ratio
    const stampX = 58;
    const stampY = 650;
    doc.save();
    doc.rotate(-6, { origin: [stampX + stampW / 2, stampY + stampH / 2] });
    doc.image(assets.doctorStamp, stampX, stampY, { width: stampW, height: stampH });
    doc.restore();
  }

  let y = AUTH_TOP_Y;
  const blockX = 305;
  const blockWidth = A4_WIDTH - MARGIN_X - blockX; // 242.28 pt

  drawMixedText(doc, labels.forLabel, blockX, y, {
    width: blockWidth,
    fontSize: 10,
    bold: true,
    color: '#1e293b',
    align: 'center',
  });
  y += 12;

  // A. Circular Victoria Dental Care seal in bottom-right authorization area (1024:682 ratio preserved)
  if (assets?.clinicSeal) {
    const sealW = 90;
    const sealH = 60;
    const sealX = blockX + (blockWidth - sealW) / 2;
    doc.image(assets.clinicSeal, sealX, y, { width: sealW, height: sealH });
  }
  y += 60;

  // B. Doctor's handwritten signature directly BELOW the circular clinic seal (1024:808 ratio preserved)
  if (assets?.doctorSignature) {
    const sigW = 58;
    const sigH = 46;
    const sigX = blockX + (blockWidth - sigW) / 2;
    doc.image(assets.doctorSignature, sigX, y, { width: sigW, height: sigH });
  }
  y += 48;

  doc.save();
  doc.moveTo(blockX, y).lineTo(blockX + blockWidth, y).lineWidth(0.6).strokeColor('#cbd5e1').stroke();
  doc.restore();
  y += 4;

  y = drawMixedText(doc, CLINIC_OFFICIAL.clinicName, blockX, y, {
    width: blockWidth,
    fontSize: 10.5,
    bold: true,
    color: '#0b4f8c',
    align: 'center',
    lineHeight: 1.3,
  });

  drawMixedText(doc, CLINIC_OFFICIAL.doctorName, blockX, y, {
    width: blockWidth,
    fontSize: 9.8,
    bold: true,
    color: '#0f172a',
    align: 'center',
    lineHeight: 1.3,
  });
}

function drawDocumentHeaderBand(doc, title, dateLabel, displayDate, documentNumber, isBilingual) {
  const titleFontSize = isBilingual ? 12.5 : 14;
  const dateString = `${dateLabel}: ${displayDate}`;
  const dateWidth = 155;
  const titleWidth = CONTENT_WIDTH - dateWidth - 12;

  const titleLayout = measureMixedText(doc, title, {
    width: titleWidth,
    fontSize: titleFontSize,
    bold: true,
    lineHeight: 1.3,
  });

  drawMixedLines(doc, titleLayout, MARGIN_X, CONTENT_TOP, {
    width: titleWidth,
    fontSize: titleFontSize,
    bold: true,
    color: '#0b4f8c',
    align: 'left',
  });

  drawMixedText(doc, dateString, MARGIN_X + titleWidth + 12, CONTENT_TOP + 1, {
    width: dateWidth,
    fontSize: 10,
    bold: true,
    color: '#1e293b',
    align: 'right',
    lineHeight: 1.3,
  });

  let y = CONTENT_TOP + titleLayout.height;
  if (documentNumber) {
    drawMixedText(doc, `Ref: ${documentNumber}`, MARGIN_X + titleWidth + 12, CONTENT_TOP + 15, {
      width: dateWidth,
      fontSize: 8,
      bold: false,
      color: '#64748b',
      align: 'right',
    });
    y = Math.max(y, CONTENT_TOP + 27);
  }

  y += 6;
  doc.save();
  doc.moveTo(MARGIN_X, y).lineTo(A4_WIDTH - MARGIN_X, y).lineWidth(1.2).strokeColor('#0b4f8c').stroke();
  doc.restore();

  return y + 14;
}

/**
 * Generates an A4 PDF buffer for Discharge Summary, Receipt, or Both.
 */
export async function generateDischargeAndReceiptPDF({
  documentType = 'both', // 'discharge_summary' | 'receipt' | 'both'
  language = 'en', // 'en' | 'ta' | 'bilingual'
  documentDate,
  documentNumber = '',
  patient = {},
  clinical = {},
  receiptItems = [],
  sectionOrder = DEFAULT_SECTION_ORDER,
}) {
  const assets = loadPDFAssets();
  const langKey = ['en', 'ta', 'bilingual'].includes(language) ? language : 'en';
  const labels = DOCUMENT_LABELS[langKey];
  const isBilingual = langKey === 'bilingual';
  const displayDate = formatDisplayDate(documentDate);

  const includeSummary = documentType === 'discharge_summary' || documentType === 'both';
  const includeReceipt = documentType === 'receipt' || documentType === 'both';

  const patientName = String(patient.name || '').trim() || 'Not specified';
  const ageSexStr = formatAgeAndSex(patient.age, patient.sex);
  const fileNumStr = String(patient.fileNumber || '').trim() || 'Not specified';

  const cacheKey = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        layoutVersion: 'v2-stamps',
        documentType,
        language: langKey,
        displayDate,
        documentNumber,
        patientName,
        ageSexStr,
        fileNumStr,
        clinical,
        receiptItems,
        sectionOrder,
      })
    )
    .digest('hex');

  const cachedPdf = getCachedPdfBuffer(cacheKey);
  if (cachedPdf) {
    return cachedPdf;
  }

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 0,
        bufferPages: true,
        autoFirstPage: false,
      });

      doc.registerFont('NotoSans', assets.fonts.sans);
      doc.registerFont('NotoSans-Bold', assets.fonts.sansBold);
      doc.registerFont('NotoTamil', assets.fonts.tamil);
      doc.registerFont('NotoTamil-Bold', assets.fonts.tamilBold);

      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('error', (err) => reject(err));
      doc.on('end', () => {
        const finalBuf = Buffer.concat(chunks);
        setCachedPdfBuffer(cacheKey, finalBuf);
        resolve(finalBuf);
      });

      const addLetterheadPage = () => {
        doc.addPage({ size: 'A4', margin: 0 });
        applyLetterheadBackground(doc, assets);
      };

      // ================================================================
      // PAGE 1 (and overflow pages if needed): DISCHARGE SUMMARY
      // ================================================================
      if (includeSummary) {
        addLetterheadPage();
        let y = drawDocumentHeaderBand(
          doc,
          labels.dischargeSummary,
          labels.date,
          displayDate,
          documentNumber,
          isBilingual
        );

        // Patient Information Table (Aligned Label | Colon | Value)
        const labelColWidth = isBilingual ? 186 : 122;
        const colonX = MARGIN_X + labelColWidth + 4;
        const valueX = colonX + 14;
        const valueWidth = A4_WIDTH - MARGIN_X - valueX;

        const infoRows = [
          { label: labels.patientName, value: patientName, boldValue: true },
          { label: labels.ageSex, value: ageSexStr, boldValue: false },
          { label: labels.fileNumber, value: fileNumStr, boldValue: false },
        ];

        for (const row of infoRows) {
          const lblLayout = measureMixedText(doc, row.label, {
            width: labelColWidth,
            fontSize: isBilingual ? 9 : 10,
            bold: true,
            lineHeight: 1.35,
          });
          const valLayout = measureMixedText(doc, row.value, {
            width: valueWidth,
            fontSize: 10,
            bold: row.boldValue,
            lineHeight: 1.35,
          });
          const rowHeight = Math.max(lblLayout.height, valLayout.height);

          drawMixedLines(doc, lblLayout, MARGIN_X, y, {
            width: labelColWidth,
            fontSize: isBilingual ? 9 : 10,
            bold: true,
            color: '#1e293b',
          });
          drawMixedText(doc, ':', colonX, y, {
            width: 12,
            fontSize: 10,
            bold: true,
            color: '#475569',
          });
          drawMixedLines(doc, valLayout, valueX, y, {
            width: valueWidth,
            fontSize: 10,
            bold: row.boldValue,
            color: '#0f172a',
          });
          y += rowHeight + 4;
        }

        y += 8;
        doc.save();
        doc.moveTo(MARGIN_X, y).lineTo(A4_WIDTH - MARGIN_X, y).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
        doc.restore();
        y += 14;

        const ensureSpaceForSummary = (neededHeight) => {
          if (y + neededHeight > PAGE_BODY_MAX_Y) {
            addLetterheadPage();
            y = CONTENT_TOP;
            drawMixedText(doc, `${labels.dischargeSummary} (Continued)`, MARGIN_X, y, {
              width: CONTENT_WIDTH,
              fontSize: 10.5,
              bold: true,
              color: '#0b4f8c',
            });
            y += 22;
          }
        };

        const bodyFontSize = isBilingual ? 9.2 : 10;
        const bodyLineHeight = isBilingual ? 1.32 : 1.42;
        const itemGap = isBilingual ? 2.5 : 4;
        const sectionGap = isBilingual ? 5 : 8;

        const renderSectionHeading = (title) => {
          const layout = measureMixedText(doc, title, {
            width: CONTENT_WIDTH,
            fontSize: isBilingual ? 9.8 : 10.5,
            bold: true,
            lineHeight: 1.3,
          });
          ensureSpaceForSummary(layout.height + 24);
          y = drawMixedLines(doc, layout, MARGIN_X, y, {
            width: CONTENT_WIDTH,
            fontSize: isBilingual ? 9.8 : 10.5,
            bold: true,
            color: '#0b4f8c',
          });
          y += 2;
        };

        const renderParagraph = (text) => {
          const clean = String(text || '').trim() || '—';
          const layout = measureMixedText(doc, clean, {
            width: CONTENT_WIDTH,
            fontSize: bodyFontSize,
            bold: false,
            lineHeight: bodyLineHeight,
          });
          if (y + layout.height <= PAGE_BODY_MAX_Y) {
            y = drawMixedLines(doc, layout, MARGIN_X, y, {
              width: CONTENT_WIDTH,
              fontSize: bodyFontSize,
              color: clean === '—' ? '#64748b' : '#1e293b',
            });
          } else {
            // Line-by-line pagination for very long paragraphs
            for (const line of layout.lines) {
              ensureSpaceForSummary(layout.step);
              drawMixedLines(doc, { lines: [line], step: layout.step, height: layout.step }, MARGIN_X, y, {
                width: CONTENT_WIDTH,
                fontSize: bodyFontSize,
                color: '#1e293b',
              });
              y += layout.step;
            }
          }
          y += sectionGap;
        };

        const renderNumberedList = (items) => {
          const list = Array.isArray(items)
            ? items.map((s) => String(s || '').trim()).filter(Boolean)
            : String(items || '')
                .split(/\r?\n/)
                .map((s) => s.replace(/^\d+\.\s*/, '').trim())
                .filter(Boolean);

          if (list.length === 0) {
            renderParagraph('—');
            return;
          }

          const numColWidth = 22;
          const textWidth = CONTENT_WIDTH - numColWidth;

          list.forEach((itemText, idx) => {
            const layout = measureMixedText(doc, itemText, {
              width: textWidth,
              fontSize: bodyFontSize,
              bold: false,
              lineHeight: bodyLineHeight,
            });
            ensureSpaceForSummary(layout.height + 4);

            drawMixedText(doc, `${idx + 1}.`, MARGIN_X, y, {
              width: numColWidth,
              fontSize: bodyFontSize,
              bold: true,
              color: '#334155',
            });
            y = drawMixedLines(doc, layout, MARGIN_X + numColWidth, y, {
              width: textWidth,
              fontSize: bodyFontSize,
              color: '#1e293b',
            });
            y += itemGap;
          });
          y += sectionGap;
        };

        const validOrder = Array.isArray(sectionOrder) && sectionOrder.length === 4
          ? sectionOrder
          : DEFAULT_SECTION_ORDER;

        for (const key of validOrder) {
          if (key === 'chiefComplaint') {
            renderSectionHeading(labels.chiefComplaint);
            renderParagraph(clinical.chiefComplaint);
          } else if (key === 'diagnosis') {
            renderSectionHeading(labels.diagnosis);
            renderNumberedList(clinical.diagnosis);
          } else if (key === 'advisedTreatmentPlan') {
            renderSectionHeading(labels.advisedTreatmentPlan);
            renderNumberedList(clinical.advisedTreatmentPlan);
          } else if (key === 'treatmentDone') {
            renderSectionHeading(labels.treatmentDone);
            renderNumberedList(clinical.treatmentDone);
          }
        }

        // Ensure Authorization block sits cleanly near bottom without colliding with content or footer
        if (y > AUTH_SAFE_BODY_LIMIT) {
          addLetterheadPage();
        }
        drawAuthorizationBlock(doc, labels, assets);
      }

      // ================================================================
      // PAGE 2 (or standalone Page 1): RECEIPT
      // ================================================================
      if (includeReceipt) {
        addLetterheadPage();
        let y = drawDocumentHeaderBand(
          doc,
          labels.receipt,
          labels.date,
          displayDate,
          documentNumber,
          isBilingual
        );

        // Compact patient identification line on receipt
        const patientRefText = `${labels.receiptPatientRef}: ${patientName}${fileNumStr !== 'Not specified' ? `   |   ${labels.fileNumber}: ${fileNumStr}` : ''}`;
        y = drawMixedText(doc, patientRefText, MARGIN_X, y, {
          width: CONTENT_WIDTH,
          fontSize: 9.5,
          bold: false,
          color: '#334155',
          lineHeight: 1.35,
        });
        y += 10;

        // Three-column Receipt Table geometry
        const col1X = MARGIN_X;
        const col1W = 258;
        const col2X = col1X + col1W + 8; // 314
        const col2W = 120;
        const col3X = col2X + col2W + 8; // 442
        const col3W = A4_WIDTH - MARGIN_X - col3X; // 105.28

        const drawReceiptTableHeader = () => {
          const h1 = measureMixedText(doc, labels.description, { width: col1W - 8, fontSize: 9.5, bold: true, lineHeight: 1.3 });
          const h2 = measureMixedText(doc, labels.qtyUnitPrice, { width: col2W, fontSize: 9.5, bold: true, lineHeight: 1.3 });
          const h3 = measureMixedText(doc, labels.amount, { width: col3W - 6, fontSize: 9.5, bold: true, lineHeight: 1.3 });
          const headerH = Math.max(h1.height, h2.height, h3.height) + 12;

          doc.save();
          doc.fillOpacity(0.7).rect(MARGIN_X, y, CONTENT_WIDTH, headerH).fill('#e8f1fb');
          doc.restore();
          doc.save();
          doc.moveTo(MARGIN_X, y).lineTo(A4_WIDTH - MARGIN_X, y).lineWidth(1).strokeColor('#0b4f8c').stroke();
          doc.moveTo(MARGIN_X, y + headerH).lineTo(A4_WIDTH - MARGIN_X, y + headerH).lineWidth(1).strokeColor('#0b4f8c').stroke();
          doc.restore();

          const textY = y + 6;
          drawMixedLines(doc, h1, col1X + 6, textY, { width: col1W - 8, fontSize: 9.5, bold: true, color: '#0b4f8c', align: 'left' });
          drawMixedLines(doc, h2, col2X, textY, { width: col2W, fontSize: 9.5, bold: true, color: '#0b4f8c', align: 'right' });
          drawMixedLines(doc, h3, col3X, textY, { width: col3W - 6, fontSize: 9.5, bold: true, color: '#0b4f8c', align: 'right' });

          y += headerH;
        };

        drawReceiptTableHeader();

        const { items: normalizedItems, computedTotal } = validateReceiptItems(receiptItems);

        if (normalizedItems.length === 0) {
          y += 14;
          y = drawMixedText(doc, 'No itemized charges entered.', MARGIN_X + 6, y, {
            width: CONTENT_WIDTH - 12,
            fontSize: 10,
            color: '#64748b',
          });
        } else {
          normalizedItems.forEach((item, idx) => {
            const numberedDesc = `${idx + 1}. ${item.description || 'Dental Service'}`;
            const qtyUnitStr =
              item.quantity != null && item.unitPrice != null
                ? `${item.quantity} × ${formatIndianCurrency(item.unitPrice)}`
                : '—';
            const amountStr = formatIndianCurrency(item.amount);

            const dLayout = measureMixedText(doc, numberedDesc, { width: col1W - 8, fontSize: 9.8, bold: false, lineHeight: 1.38 });
            const qLayout = measureMixedText(doc, qtyUnitStr, { width: col2W, fontSize: 9.5, bold: false, lineHeight: 1.38 });
            const aLayout = measureMixedText(doc, amountStr, { width: col3W - 6, fontSize: 9.8, bold: true, lineHeight: 1.38 });
            const rowH = Math.max(dLayout.height, qLayout.height, aLayout.height) + 12;

            if (y + rowH > PAGE_BODY_MAX_Y) {
              addLetterheadPage();
              y = CONTENT_TOP;
              drawMixedText(doc, `${labels.receipt} (Continued)`, MARGIN_X, y, {
                width: CONTENT_WIDTH,
                fontSize: 10.5,
                bold: true,
                color: '#0b4f8c',
              });
              y += 22;
              drawReceiptTableHeader();
            }

            if (idx % 2 === 1) {
              doc.save();
              doc.fillOpacity(0.45).rect(MARGIN_X, y, CONTENT_WIDTH, rowH).fill('#f8fafc');
              doc.restore();
            }

            const rowTextY = y + 6;
            drawMixedLines(doc, dLayout, col1X + 6, rowTextY, { width: col1W - 8, fontSize: 9.8, color: '#0f172a', align: 'left' });
            drawMixedLines(doc, qLayout, col2X, rowTextY, { width: col2W, fontSize: 9.5, color: '#475569', align: 'right' });
            drawMixedLines(doc, aLayout, col3X, rowTextY, { width: col3W - 6, fontSize: 9.8, bold: true, color: '#0f172a', align: 'right' });

            y += rowH;
            doc.save();
            doc.moveTo(MARGIN_X, y).lineTo(A4_WIDTH - MARGIN_X, y).lineWidth(0.5).strokeColor('#e2e8f0').stroke();
            doc.restore();
          });
        }

        // Prominent Total Row (keep together with Authorization block so Total never orphans signature)
        const totalBoxH = 34;
        const totalBlockWithAuthReserve = totalBoxH + 16;
        if (y + totalBlockWithAuthReserve > AUTH_SAFE_BODY_LIMIT) {
          addLetterheadPage();
          y = CONTENT_TOP;
          drawMixedText(doc, `${labels.receipt} (Summary)`, MARGIN_X, y, {
            width: CONTENT_WIDTH,
            fontSize: 10.5,
            bold: true,
            color: '#0b4f8c',
          });
          y += 22;
        }

        y += 8;
        const totalStr = formatIndianCurrency(computedTotal);

        doc.save();
        doc.fillOpacity(0.75).rect(MARGIN_X, y, CONTENT_WIDTH, totalBoxH).fill('#e8f1fb');
        doc.restore();
        doc.save();
        doc.moveTo(MARGIN_X, y).lineTo(A4_WIDTH - MARGIN_X, y).lineWidth(1.2).strokeColor('#0b4f8c').stroke();
        doc.moveTo(MARGIN_X, y + totalBoxH).lineTo(A4_WIDTH - MARGIN_X, y + totalBoxH).lineWidth(1.5).strokeColor('#0b4f8c').stroke();
        doc.restore();

        drawMixedText(doc, labels.total, col1X + 10, y + 9, {
          width: col1W + col2W,
          fontSize: 11.5,
          bold: true,
          color: '#0b4f8c',
          align: 'left',
        });
        drawMixedText(doc, totalStr, col3X - 40, y + 8, {
          width: col3W + 34,
          fontSize: 12,
          bold: true,
          color: '#0f172a',
          align: 'right',
        });

        y += totalBoxH + 16;

        // Authorization section neatly at bottom without overlapping footer or total
        if (y > AUTH_SAFE_BODY_LIMIT) {
          addLetterheadPage();
        }
        drawAuthorizationBlock(doc, labels, assets);
      }

      const range = doc.bufferedPageRange();
      if (range.count > 1) {
        for (let i = 0; i < range.count; i++) {
          doc.switchToPage(i);
          drawMixedText(doc, `Page ${i + 1} of ${range.count}`, MARGIN_X, 740, {
            width: 140,
            fontSize: 8,
            color: '#64748b',
            align: 'left',
          });
        }
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
