import * as pdfjs from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType } from "docx";
import { jsPDF } from "jspdf";
import { createWorker } from "tesseract.js";

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;
const DB_NAME = "syntrix-local-workspace";
const DB_VERSION = 1;
const STORE = "documents";
const MAX_FILE_SIZE = 1024 * 1024 * 1024;
const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const bytes = (n) => n < 1024 * 1024 ? (n / 1024).toFixed(1) + " KB" : (n / 1024 / 1024).toFixed(2) + " MB";
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
let db;
let docs = [];
let latestReport = null;
let ocrWorker = null;
let reportBusy = false;

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) {
        const store = database.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("name", "name", { unique: false });
        store.createIndex("addedAt", "addedAt", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function transaction(mode = "readonly") {
  return db.transaction(STORE, mode).objectStore(STORE);
}
function getAllDocs() {
  return new Promise((resolve, reject) => {
    const request = transaction().getAll();
    request.onsuccess = () => resolve(request.result.sort((a,b) => b.addedAt - a.addedAt));
    request.onerror = () => reject(request.error);
  });
}
function saveDoc(documentRecord) {
  return new Promise((resolve, reject) => {
    const request = transaction("readwrite").put(documentRecord);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
function removeDoc(id) {
  return new Promise((resolve, reject) => {
    const request = transaction("readwrite").delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
function languageHint(text) {
  const tests = [
    ["Tamil", /[\u0B80-\u0BFF]/], ["Kannada", /[\u0C80-\u0CFF]/],
    ["Hindi", /[\u0900-\u097F]/], ["Telugu", /[\u0C00-\u0C7F]/],
    ["Malayalam", /[\u0D00-\u0D7F]/], ["Bengali", /[\u0980-\u09FF]/],
    ["Gujarati", /[\u0A80-\u0AFF]/], ["Punjabi", /[\u0A00-\u0A7F]/],
    ["Odia", /[\u0B00-\u0B7F]/], ["Arabic", /[\u0600-\u06FF]/],
    ["Chinese", /[\u4E00-\u9FFF]/], ["Japanese", /[\u3040-\u30FF]/],
    ["Korean", /[\uAC00-\uD7AF]/]
  ];
  for (const [name, pattern] of tests) if (pattern.test(text)) return name;
  return /[A-Za-z]/.test(text) ? "Latin script (language not confirmed)" : "Unknown";
}
function categoryHint(text, name) {
  const value = (name + " " + text.slice(0, 6000)).toLowerCase();
  const rules = [
    ["loan_banking", /loan|lender|borrower|emi|interest rate|sanction|bank statement|mortgage|repayment|principal/],
    ["property", /sale deed|property|survey number|land|flat|apartment|conveyance|lease|rent|valuation/],
    ["legal", /petition|court|plaintiff|defendant|affidavit|agreement|notice|judgment|litigation|advocate/],
    ["equity", /shareholder|equity|shares|share capital|cap table|dividend|holding company/],
    ["financial", /balance sheet|profit and loss|revenue|liability|assets|cash flow|ledger|invoice/]
  ];
  return rules.find(([, pattern]) => pattern.test(value))?.[0] || "general";
}
function evidenceSegments(text, locationPrefix = "Text") {
  return text.split(/\r?\n/).map((line, index) => line.trim()).filter(Boolean)
    .map((line, index) => ({ location: locationPrefix + " · line " + (index + 1), text: line.slice(0, 12000) }));
}
function textFromXml(xml, parentTag, textTag) {
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  const parents = [...parsed.getElementsByTagName(parentTag)];
  const items = parents.length ? parents : [parsed.documentElement];
  return items.map(parent => [...parent.getElementsByTagName(textTag)].map(node => node.textContent || "").join(""))
    .map(s => s.trim()).filter(Boolean);
}
async function extractDocx(file) {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const part = zip.file("word/document.xml");
  if (!part) throw new Error("This DOCX file has no readable document.xml part.");
  const xml = await part.async("string");
  const paragraphs = textFromXml(xml, "w:p", "w:t");
  const segments = paragraphs.map((text, index) => ({ location: "Document paragraph " + (index + 1), text }));
  return segments;
}
async function extractPptx(file) {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const names = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a,b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));
  const segments = [];
  for (let i = 0; i < names.length; i++) {
    const xml = await zip.file(names[i]).async("string");
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const parts = [...parsed.getElementsByTagName("a:t")].map(node => node.textContent || "").filter(Boolean);
    if (parts.length) segments.push({ location: "Slide " + (i + 1), text: parts.join(" · ") });
  }
  return segments;
}
async function extractPdf(file, onProgress) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const segments = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const line = content.items.map(item => item.str || "").join(" ").replace(/\s+/g, " ").trim();
    if (line) segments.push({ location: "Page " + pageNumber, text: line });
    onProgress?.(pageNumber, pdf.numPages);
  }
  return segments;
}
async function extractSpreadsheet(file) {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true, raw: false });
  const segments = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    for (const [cell, value] of Object.entries(sheet)) {
      if (cell.startsWith("!") || !value || typeof value !== "object" || value.v == null) continue;
      const display = value.w ?? String(value.v);
      if (String(display).trim()) segments.push({ location: "Sheet " + sheetName + " · cell " + cell, text: String(display).trim() });
    }
  }
  return segments;
}
async function extractFile(file, onProgress) {
  const extension = file.name.split(".").pop().toLowerCase();
  let segments = [];
  let status = "extracted";
  if (["txt","md","json","xml","html","log"].includes(extension)) {
    segments = evidenceSegments(await file.text());
  } else if (extension === "csv") {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", raw: false });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" });
    segments = rows.map((row, index) => ({ location: "CSV row " + (index + 1), text: row.map(String).filter(Boolean).join(" | ") })).filter(row => row.text);
  } else if (extension === "pdf") {
    segments = await extractPdf(file, onProgress);
    if (!segments.length) status = "needs_ocr";
  } else if (extension === "docx") segments = await extractDocx(file);
  else if (extension === "pptx") segments = await extractPptx(file);
  else if (["xlsx","xls"].includes(extension)) segments = await extractSpreadsheet(file);
  else if (["png","jpg","jpeg","webp","bmp","tif","tiff"].includes(extension)) status = "needs_ocr";
  else throw new Error("Unsupported file type: ." + extension);
  const text = segments.map(s => s.text).join("\n");
  return { segments, text, status };
}
async function refresh() {
  docs = await getAllDocs();
  const totalBytes = docs.reduce((sum, d) => sum + d.size, 0);
  const evidenceCount = docs.reduce((sum, d) => sum + (d.segments?.length || 0), 0);
  $("stat-docs").textContent = docs.length;
  $("stat-size").textContent = bytes(totalBytes);
  $("stat-evidence").textContent = evidenceCount.toLocaleString();
  $("nav-doc-count").textContent = docs.length;
  renderRecent();
  renderLibrary();
  const remaining = MAX_FILE_SIZE - totalBytes;
  $("intake-notice").textContent = "Stored locally · " + bytes(Math.max(0, remaining)) + " of the starter 1 GB workspace allowance remaining. Actual limits depend on device storage.";
}
function renderRecent() {
  const list = docs.slice(0, 5);
  $("recent-documents").innerHTML = list.length ? list.map(d => documentRow(d, true)).join("") : '<div class="empty-state">Your uploaded documents will appear here.</div>';
}
function documentRow(d, compact = false) {
  const status = d.status === "needs_ocr" ? '<span class="status warn">OCR needed</span>' : '<span class="status good">Text extracted</span>';
  return '<div class="doc-row ' + (compact ? "compact" : "") + '"><div class="file-type">' + esc(d.extension.toUpperCase()) + '</div><div class="doc-info"><b>' + esc(d.name) + '</b><small>' + esc(d.category.replaceAll("_"," ")) + ' · ' + esc(d.language) + ' · ' + bytes(d.size) + '</small></div><div class="doc-meta">' + status + (compact && d.status === "needs_ocr" ? "" : d.status === "needs_ocr" ? '<button class="tiny-button" data-action="ocr" data-id="' + d.id + '">Install / run OCR</button>' : "") + (compact ? "" : '<button class="tiny-button" data-action="download" data-id="' + d.id + '">Save original</button><button class="tiny-button danger" data-action="delete" data-id="' + d.id + '">Remove</button>') + '</div></div>';
}
function renderLibrary() {
  const filter = ($("library-filter")?.value || "").toLowerCase().trim();
  const filtered = docs.filter(d => (d.name + " " + d.category + " " + d.extension).toLowerCase().includes(filter));
  $("library-total").textContent = filtered.length + " document" + (filtered.length === 1 ? "" : "s");
  $("document-list").innerHTML = filtered.length ? filtered.map(d => documentRow(d)).join("") : '<div class="empty-state">No matching documents. Add files to start your workspace.</div>';
}
function notify(message, isError = false) {
  const notice = $("intake-notice");
  notice.textContent = message;
  notice.classList.toggle("error-text", isError);
}
async function importFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  $("upload-progress").hidden = false;
  $("progress-fill").style.width = "0%";
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    try {
      const workspaceBytes = docs.reduce((sum, item) => sum + item.size, 0);
      if (file.size > MAX_FILE_SIZE || workspaceBytes + file.size > MAX_FILE_SIZE) throw new Error("The starter 1 GB local workspace allowance would be exceeded. Remove files or free device storage first.");
      const existing = docs.find(d => d.name === file.name && d.size === file.size);
      if (existing) { notify("Skipped duplicate: " + file.name); continue; }
      $("progress-label").textContent = "Reading " + file.name + "…";
      const extracted = await extractFile(file, (page, total) => {
        $("progress-label").textContent = "Reading " + file.name + " · page " + page + " of " + total;
      });
      const id = uid();
      const record = {
        id, name: file.name, extension: file.name.split(".").pop().toLowerCase(),
        size: file.size, type: file.type, addedAt: Date.now(),
        category: categoryHint(extracted.text, file.name),
        language: languageHint(extracted.text), text: extracted.text,
        segments: extracted.segments, status: extracted.status, original: file
      };
      await saveDoc(record);
      docs.push(record);
      notify(record.status === "needs_ocr" ? file.name + " stored. It appears scanned or image-based; OCR language data is needed to read its contents." : file.name + " extracted and stored on this device.");
    } catch (error) {
      notify(file.name + ": " + error.message, true);
    }
    $("progress-fill").style.width = Math.round((index + 1) / files.length * 100) + "%";
  }
  $("upload-progress").hidden = true;
  $("file-input").value = "";
  await refresh();
}
function setPanel(panel) {
  document.querySelectorAll(".panel").forEach(section => section.classList.toggle("active", section.id === "panel-" + panel));
  document.querySelectorAll(".nav").forEach(button => button.classList.toggle("active", button.dataset.panel === panel));
  $("sidebar").classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function rankSegments(question) {
  const tokens = question.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(token => token.length > 2);
  const result = [];
  for (const document of docs) {
    for (const segment of document.segments || []) {
      const lower = segment.text.toLowerCase();
      const hits = tokens.filter(token => lower.includes(token)).length;
      if (!tokens.length || hits) result.push({ ...segment, document: document.name, documentId: document.id, category: document.category, score: hits });
    }
  }
  result.sort((a,b) => b.score - a.score);
  return result;
}
const MONEY = /(?:₹|rs\.?\s?|inr\s?|\$|usd\s?|€|eur\s?|£|gbp\s?)\s*[\d,]+(?:\.\d{1,2})?|\b[\d,]+(?:\.\d{1,2})?\s*(?:rupees?|inr|usd|dollars?|euros?|gbp)\b/gi;
const DATE = /\b(?:\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{2,4})\b/gi;
const TEMPLATE_LABELS = {
  professional: ["Executive overview","Scope and source material","Key findings","Important dates and events","Financial figures and calculations","Potential conflicts for verification","Information not found","Source register and limitations"],
  loan_banking: ["Facility and parties","Sanction and disbursement","Interest, EMI and repayment terms","Payments and outstanding figures","Security and collateral references","Potential conflicts and missing information","Source register"],
  property: ["Property identification","Parties and transaction documents","Consideration and payment trail","Possession, tenancy and encumbrances","Transaction timeline","Conflicting values and missing records","Source register"],
  legal: ["Case overview and parties","Procedural and document timeline","Claims, positions and supporting evidence","Material admissions and communications","Issues requiring legal verification","Missing evidence and limitations","Source register"],
  equity: ["Entity and shareholding overview","Capital and ownership figures","Share transfers and valuation references","Financial indicators","Conflicts and missing records","Source register"],
  financial: ["Financial overview","Income and revenue references","Assets and liabilities","Expenses and obligations","Transaction figures and calculations","Potential variances","Missing records and source register"]
};
function buildSynopsis(title, question, template) {
  if (!docs.length) throw new Error("Add at least one document before generating a synopsis.");
  const ranked = rankSegments(question);
  const selected = ranked.slice(0, 100);
  const amounts = [];
  const dates = [];
  for (const doc of docs) {
    for (const segment of doc.segments || []) {
      for (const match of segment.text.matchAll(MONEY)) amounts.push({ value: match[0], source: doc.name, location: segment.location, context: segment.text });
      for (const match of segment.text.matchAll(DATE)) dates.push({ value: match[0], source: doc.name, location: segment.location, context: segment.text });
    }
  }
  const uniqueDates = [...new Map(dates.map(item => [item.value + "|" + item.source + "|" + item.location, item])).values()].slice(0, 100);
  const uniqueAmounts = [...new Map(amounts.map(item => [item.value + "|" + item.source + "|" + item.location, item])).values()].slice(0, 150);
  const top = selected.slice(0, 20);
  const missing = selected.length ? [] : ["No extracted text matched the requested scope. Review the source documents and search terms."]; 
  const labels = TEMPLATE_LABELS[template] || TEMPLATE_LABELS.professional;
  return {
    title, question: question || "General document review", template, createdAt: new Date().toISOString(),
    overview: docs.length + " source document(s) are stored locally. " + selected.length + " evidence segment(s) were selected by deterministic text matching. This is an evidence-organising draft, not a professional conclusion.",
    scope: docs.map(d => ({name:d.name,category:d.category,language:d.language,status:d.status,segments:d.segments.length})),
    findings: top, dates: uniqueDates, amounts: uniqueAmounts, missing, labels,
    unmatched: docs.filter(d => d.status === "needs_ocr").map(d => d.name),
    limitations: [
      "Only files currently present in this device's SYNTRIX workspace were reviewed.",
      "The synopsis uses deterministic extraction and keyword matching; no hosted AI model or external research was used.",
      "Extracted text may contain OCR or source-document errors. Scanned/image-only documents may not have readable text until an OCR language pack is installed.",
      "Amounts and dates are candidates quoted from source text; they are not verified figures or reconciled conclusions.",
      "Document/page/slide/sheet/cell references are extraction locations, not confirmation of authenticity or legal effect."
    ]
  };
}
function showSynopsis(report) {
  latestReport = report;
  $("report-title").textContent = report.title;
  $("export-docx").disabled = false;
  $("export-pdf").disabled = false;
  const list = (items) => items.length ? items.map(item => '<div class="evidence-item"><p>' + esc(item.text || item.context || item.value) + '</p><small>' + esc(item.document || item.source) + ' · ' + esc(item.location) + '</small></div>').join("") : '<p class="muted">Not found in uploaded documents.</p>';
  $("synopsis-output").innerHTML = '<div class="report-cover"><div class="eyebrow">SYNTRIX · ' + esc(report.template.replaceAll("_"," ").toUpperCase()) + '</div><h2>' + esc(report.title) + '</h2><p>' + esc(new Date(report.createdAt).toLocaleString()) + '</p></div>'
    + '<h3>Executive overview</h3><p>' + esc(report.overview) + '</p>'
    + '<h3>Scope and source material</h3>' + report.scope.map(d => '<div class="scope-row"><b>' + esc(d.name) + '</b><small>' + esc(d.category.replaceAll("_"," ")) + ' · ' + esc(d.language) + ' · ' + d.segments + ' evidence segments · ' + esc(d.status) + '</small></div>').join("")
    + '<h3>Key findings and supporting evidence</h3>' + list(report.findings)
    + '<h3>Important dates and events</h3>' + (report.dates.length ? report.dates.map(d => '<div class="evidence-item"><p><b>' + esc(d.value) + '</b> — ' + esc(d.context) + '</p><small>' + esc(d.source) + ' · ' + esc(d.location) + '</small></div>').join("") : '<p class="muted">Not found in uploaded documents.</p>')
    + '<h3>Financial figures and calculations</h3>' + (report.amounts.length ? report.amounts.map(a => '<div class="evidence-item"><p><b>' + esc(a.value) + '</b> — ' + esc(a.context) + '</p><small>' + esc(a.source) + ' · ' + esc(a.location) + '</small></div>').join("") : '<p class="muted">Not found in uploaded documents.</p>')
    + '<h3>Potential conflicts for verification</h3><p>Different dates or amounts are not automatically contradictions. Review each value in its transaction context and at the cited source.</p>'
    + '<h3>Information not found</h3>' + (report.unmatched.length ? '<p>Scanned/image files awaiting OCR: ' + report.unmatched.map(esc).join(", ") + '</p>' : '<p>' + report.missing.map(esc).join("<br>") + '</p>')
    + '<h3>Methodology and limitations</h3><ul>' + report.limitations.map(x => '<li>' + esc(x) + '</li>').join("") + '</ul>';
}
function addNavHandlers() {
  document.querySelectorAll(".nav").forEach(button => button.addEventListener("click", () => setPanel(button.dataset.panel)));
  document.querySelectorAll("[data-goto]").forEach(button => button.addEventListener("click", () => setPanel(button.dataset.goto)));
}
function setupFileInput() {
  $("browse").addEventListener("click", () => $("file-input").click());
  $("library-add").addEventListener("click", () => $("file-input").click());
  $("file-input").addEventListener("change", event => importFiles(event.target.files));
  const drop = $("dropzone");
  ["dragenter","dragover"].forEach(type => drop.addEventListener(type, event => { event.preventDefault(); drop.classList.add("dragover"); }));
  ["dragleave","drop"].forEach(type => drop.addEventListener(type, event => { event.preventDefault(); drop.classList.remove("dragover"); }));
  drop.addEventListener("drop", event => importFiles(event.dataTransfer.files));
}
function setupInteractions() {
  addNavHandlers();
  setupFileInput();
  $("mobile-menu").addEventListener("click", () => $("sidebar").classList.toggle("open"));
  $("theme-toggle").addEventListener("click", () => document.body.classList.toggle("dark"));
  $("quick-generate").addEventListener("click", () => {
    $("syn-title").value = $("quick-question").value.trim() || "Professional Document Synopsis";
    $("syn-question").value = $("quick-question").value.trim();
    $("syn-template").value = $("quick-template").value;
    setPanel("synopsis");
    generateSynopsis();
  });
  $("generate-synopsis").addEventListener("click", generateSynopsis);
  $("library-filter").addEventListener("input", renderLibrary);
  $("evidence-search").addEventListener("click", searchEvidence);
  $("evidence-query").addEventListener("keydown", event => { if (event.key === "Enter") searchEvidence(); });
  $("document-list").addEventListener("click", onDocumentAction);
  $("recent-documents").addEventListener("click", event => { if (event.target.closest(".doc-row")) setPanel("library"); });
  $("export-docx").addEventListener("click", exportDocx);
  $("export-pdf").addEventListener("click", exportPdf);
  $("calc-operation").addEventListener("change", renderCalcFields);
  $("calculate").addEventListener("click", calculate);
}
async function generateSynopsis() {
  if (reportBusy) return;
  reportBusy = true;
  const button = $("generate-synopsis");
  button.disabled = true;
  button.textContent = "Organising source evidence…";
  try {
    const report = buildSynopsis($("syn-title").value.trim() || "Professional Document Synopsis", $("syn-question").value.trim(), $("syn-template").value);
    showSynopsis(report);
  } catch (error) { $("synopsis-output").textContent = error.message; }
  finally { reportBusy = false; button.disabled = false; button.textContent = "Generate structured synopsis →"; }
}
function searchEvidence() {
  const query = $("evidence-query").value.trim();
  if (!query) return;
  const results = rankSegments(query).slice(0, 100);
  $("evidence-results").innerHTML = results.length ? results.map(item => '<div class="evidence-item"><p>' + esc(item.text) + '</p><small>' + esc(item.document) + ' · ' + esc(item.location) + '</small></div>').join("") : '<div class="empty-state">No match found. SYNTRIX has not inferred or created a substitute value.</div>';
}
async function onDocumentAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const document = docs.find(d => d.id === button.dataset.id);
  if (!document) return;
  if (button.dataset.action === "delete") {
    if (!confirm("Remove " + document.name + " and its extracted text from this device?")) return;
    await removeDoc(document.id);
    await refresh();
    notify("Removed " + document.name + " from this device.");
  } else if (button.dataset.action === "ocr") {
    const language = prompt("OCR language code (examples: eng, hin, tam, kan, tel, mal). The model is downloaded once and cached on this device.", "eng");
    if (!language) return;
    button.disabled = true;
    try { await runOcrForDocument(document.id, language.trim()); notify("OCR text extracted for " + document.name); }
    catch (error) { notify("OCR could not run: " + error.message, true); }
  } else if (button.dataset.action === "download" && document.original) {
    downloadBlob(document.original, document.name);
  }
}
function downloadBlob(blob, name) {
  if (window.SyntrixBridge && blob.size < 80 * 1024 * 1024) {
    const reader = new FileReader();
    reader.onload = () => window.SyntrixBridge.saveFile(name, blob.type || "application/octet-stream", String(reader.result));
    reader.readAsDataURL(blob);
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; document.body.appendChild(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function reportPlainText(report) {
  const rows = [
    report.title, "Generated: " + new Date(report.createdAt).toLocaleString(),
    "", "EXECUTIVE OVERVIEW", report.overview,
    "", "SCOPE AND SOURCE MATERIAL", ...report.scope.map(d => d.name + " | " + d.category + " | " + d.language + " | " + d.segments + " segments"),
    "", "KEY FINDINGS", ...report.findings.map(x => x.document + " — " + x.location + "\n" + x.text),
    "", "DATES", ...report.dates.map(x => x.value + " — " + x.source + " — " + x.location + "\n" + x.context),
    "", "FINANCIAL FIGURES", ...report.amounts.map(x => x.value + " — " + x.source + " — " + x.location + "\n" + x.context),
    "", "INFORMATION NOT FOUND", ...report.missing,
    "", "LIMITATIONS", ...report.limitations.map(x => "• " + x)
  ];
  return rows.join("\n");
}
async function exportDocx() {
  if (!latestReport) return;
  const r = latestReport;
  const children = [
    new Paragraph({ text: "SYNTRIX", heading: HeadingLevel.TITLE }),
    new Paragraph({ text: "FROM DOCUMENTS TO DECISIONS" }),
    new Paragraph({ text: r.title, heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: "Generated " + new Date(r.createdAt).toLocaleString() }),
    new Paragraph({ text: "Executive overview", heading: HeadingLevel.HEADING_2 }),
    new Paragraph({ text: r.overview }),
    new Paragraph({ text: "Scope and source material", heading: HeadingLevel.HEADING_2 })
  ];
  for (const d of r.scope) children.push(new Paragraph({ text: d.name + " | " + d.category + " | " + d.language + " | " + d.segments + " evidence segments" }));
  children.push(new Paragraph({ text: "Key findings and supporting evidence", heading: HeadingLevel.HEADING_2 }));
  for (const f of r.findings) {
    children.push(new Paragraph({ children: [new TextRun({text:f.document + " · " + f.location, bold:true})] }));
    children.push(new Paragraph({ text: f.text }));
  }
  for (const [heading, entries, fields] of [
    ["Important dates and events",r.dates,["value","context","source","location"]],
    ["Financial figures and calculations",r.amounts,["value","context","source","location"]]
  ]) {
    children.push(new Paragraph({ text: heading, heading: HeadingLevel.HEADING_2 }));
    for (const entry of entries) children.push(new Paragraph({ text: fields.map(k => entry[k]).filter(Boolean).join(" | ") }));
    if (!entries.length) children.push(new Paragraph({ text: "Not found in uploaded documents." }));
  }
  children.push(new Paragraph({ text: "Potential conflicts for verification", heading: HeadingLevel.HEADING_2 }));
  children.push(new Paragraph({ text: "Differing values are not automatically contradictions. Verify context, stage and source." }));
  children.push(new Paragraph({ text: "Information not found", heading: HeadingLevel.HEADING_2 }));
  for (const line of r.missing) children.push(new Paragraph({ text: line }));
  if (r.unmatched.length) children.push(new Paragraph({ text: "Scanned/image documents awaiting OCR: " + r.unmatched.join(", ") }));
  children.push(new Paragraph({ text: "Methodology and limitations", heading: HeadingLevel.HEADING_2 }));
  for (const line of r.limitations) children.push(new Paragraph({ text: line, bullet: { level:0 } }));
  const document = new Document({ sections: [{ properties: {}, children }] });
  downloadBlob(await Packer.toBlob(document), "SYNTRIX-" + safeFilename(r.title) + ".docx");
}
function safeFilename(value) { return String(value).replace(/[^a-z0-9-_]+/gi,"-").replace(/^-|-$/g,"").slice(0,80) || "Synopsis"; }
function exportPdf() {
  if (!latestReport) return;
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const margin = 17, width = 210 - margin * 2;
  let y = 20;
  const write = (text, size = 10, bold = false) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(String(text), width);
    const needed = lines.length * (size * 0.42) + 3;
    if (y + needed > 282) { pdf.addPage(); y = 18; }
    pdf.text(lines, margin, y);
    y += needed;
  };
  const heading = (text) => { y += 2; write(text, 13, true); };
  write("SYNTRIX", 21, true); write("FROM DOCUMENTS TO DECISIONS", 8, false);
  y += 5; write(latestReport.title, 17, true); write("Generated " + new Date(latestReport.createdAt).toLocaleString(), 8);
  heading("Executive overview"); write(latestReport.overview);
  heading("Scope and source material");
  latestReport.scope.forEach(d => write(d.name + " | " + d.category + " | " + d.language + " | " + d.segments + " evidence segments"));
  heading("Key findings and supporting evidence");
  latestReport.findings.forEach(f => { write(f.document + " · " + f.location, 9, true); write(f.text); });
  heading("Important dates and events");
  latestReport.dates.forEach(d => write(d.value + " | " + d.source + " | " + d.location + " — " + d.context));
  if (!latestReport.dates.length) write("Not found in uploaded documents.");
  heading("Financial figures and calculations");
  latestReport.amounts.forEach(a => write(a.value + " | " + a.source + " | " + a.location + " — " + a.context));
  if (!latestReport.amounts.length) write("Not found in uploaded documents.");
  heading("Information not found");
  latestReport.missing.forEach(line => write(line));
  latestReport.unmatched.forEach(name => write("Scanned/image document awaiting OCR: " + name));
  heading("Methodology and limitations");
  latestReport.limitations.forEach(line => write("• " + line));
  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    pdf.setPage(page); pdf.setFontSize(8); pdf.setTextColor(125,135,150);
    pdf.text("SYNTRIX · Evidence-organising draft", margin, 290);
    pdf.text("Page " + page + " of " + pageCount, 210 - margin, 290, { align:"right" });
  }
  pdf.save("SYNTRIX-" + safeFilename(latestReport.title) + ".pdf");
}
const CALC_FIELDS = {
  "simple-interest": [["principal","Principal","100000"],["rate","Annual interest rate (%)","12"],["months","Period (months)","12"]],
  "compound-interest": [["principal","Principal","100000"],["rate","Annual interest rate (%)","12"],["months","Period (months)","12"],["frequency","Compounding periods per year","12"]],
  "emi": [["principal","Principal","100000"],["rate","Annual interest rate (%)","12"],["months","Period (months)","12"]],
  "transaction": [["quantity","Quantity","1"],["unit","Unit price","0"],["costs","Additional costs","0"]],
  "ownership": [["owned","Shares owned","0"],["total","Total shares","1"]],
  "equity-value": [["shares","Number of shares","0"],["price","Price per share","0"]],
  "gain-loss": [["purchase","Purchase cost","0"],["sale","Sale proceeds","0"],["costs","Additional costs","0"]],
  "property": [["area","Area","1000"],["rate","Rate per area unit","0"],["costs","Additional costs","0"]],
  "roi": [["investment","Investment","100000"],["gain","Gain / loss","0"]],
  "rental-yield": [["rent","Annual rent","0"],["value","Property value","1"]]
};
function renderCalcFields() {
  const operation = $("calc-operation").value;
  $("calc-fields").innerHTML = CALC_FIELDS[operation].map(([key,label,value]) => '<label class="field-label" for="calc-' + key + '">' + label + '</label><input class="field calc-input" id="calc-' + key + '" type="number" step="any" value="' + value + '">').join("");
  $("calc-result").innerHTML = '<div class="empty-state">Enter explicit inputs and calculate.</div>';
}
function numberField(key) {
  const value = Number($("calc-" + key).value);
  if (!Number.isFinite(value)) throw new Error("Enter a valid number for " + key + ".");
  return value;
}
function money(value) {
  return new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(value);
}
function calculate() {
  try {
    const op = $("calc-operation").value;
    let result, formula;
    if (["simple-interest","compound-interest","emi"].includes(op)) {
      const p = numberField("principal"), annual = numberField("rate"), months = numberField("months");
      if (p <= 0 || annual < 0 || months <= 0) throw new Error("Principal and period must be positive; rate cannot be negative.");
      const r = annual / 1200, years = months / 12;
      if (op === "simple-interest") { result = p * annual * years / 100; formula = "Interest = Principal × annual rate × years ÷ 100"; }
      else if (op === "compound-interest") {
        const n = numberField("frequency"); if (n <= 0) throw new Error("Compounding frequency must be greater than zero.");
        result = p * Math.pow(1 + annual / 100 / n, n * years) - p; formula = "CI = P × (1 + annual rate / n)^(n × years) − P";
      } else {
        result = r === 0 ? p / months : p * r * Math.pow(1+r,months) / (Math.pow(1+r,months)-1);
        formula = "EMI = P × r × (1+r)^n ÷ ((1+r)^n − 1)";
      }
      if (op === "emi") result = {emi:result,totalPayment:result*months,totalInterest:result*months-p};
      else result = {interest:result,totalAmount:p+result};
    } else if (op === "transaction") {
      const total = numberField("quantity") * numberField("unit") + numberField("costs");
      result = {transactionTotal:total}; formula = "Quantity × unit price + additional costs";
    } else if (op === "ownership") {
      const owned=numberField("owned"),total=numberField("total"); if(total<=0 || owned<0) throw new Error("Total shares must be positive and owned shares non-negative.");
      result={ownershipPercent:owned/total*100}; formula="Shares owned ÷ total shares × 100";
    } else if (op === "equity-value") {
      result={equityValue:numberField("shares")*numberField("price")}; formula="Number of shares × price per share";
    } else if (op === "gain-loss") {
      result={gainLoss:numberField("sale")-numberField("purchase")-numberField("costs")}; formula="Sale proceeds − purchase cost − additional costs";
    } else if (op === "property") {
      result={propertyValue:numberField("area")*numberField("rate")+numberField("costs")}; formula="Area × rate per unit + additional costs";
    } else if (op === "roi") {
      const investment=numberField("investment"); if(investment<=0) throw new Error("Investment must be greater than zero.");
      result={roiPercent:numberField("gain")/investment*100}; formula="Gain or loss ÷ investment × 100";
    } else {
      const value=numberField("value"); if(value<=0) throw new Error("Property value must be greater than zero.");
      result={grossRentalYieldPercent:numberField("rent")/value*100}; formula="Annual rent ÷ property value × 100";
    }
    $("calc-result").innerHTML = '<div class="result-number">' + (typeof result === "number" ? result.toFixed(4) : Object.entries(result).map(([key,value]) => '<div><b>' + esc(key.replace(/[A-Z]/g,m=>" "+m)) + '</b><strong>' + (key.toLowerCase().includes("percent") ? Number(value).toFixed(4) + "%" : money(value)) + '</strong></div>').join("")) + '</div><p><b>Formula</b><br>' + esc(formula) + '</p><p class="micro-note">Arithmetic result only. Input validity and legal/contractual meaning are not verified.</p>';
  } catch (error) { $("calc-result").textContent = error.message; }
}
async function installOcr(lang = "eng") {
  if (!navigator.onLine) throw new Error("Connect to the internet once to download the OCR language model. After installation it is cached on this device.");
  if (ocrWorker) await ocrWorker.terminate();
  ocrWorker = await createWorker(lang, 1, {
    logger: message => { if (message.status === "recognizing text") notify("OCR " + Math.round(message.progress * 100) + "%"); },
    langPath: "https://tessdata.projectnaptha.com/4.0.0_best",
    cacheMethod: "write"
  });
  return ocrWorker;
}
async function runOcrForDocument(documentId, language = "eng") {
  const item = docs.find(d => d.id === documentId);
  if (!item || !item.original) return;
  const worker = await installOcr(language);
  let segments = [];
  if (item.extension === "pdf") {
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await item.original.arrayBuffer()) }).promise;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.6 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      const result = await worker.recognize(canvas);
      if (result.data.text.trim()) segments.push({ location: "OCR · Page " + pageNumber, text: result.data.text.trim() });
      notify("OCR page " + pageNumber + " of " + pdf.numPages + " · " + item.name);
      canvas.width = 0; canvas.height = 0;
    }
  } else {
    const result = await worker.recognize(item.original);
    if (result.data.text.trim()) segments = evidenceSegments(result.data.text, "OCR text");
  }
  item.segments = segments;
  item.text = segments.map(segment => segment.text).join("\n");
  item.status = item.text.trim() ? "extracted" : "needs_ocr";
  item.language = languageHint(item.text);
  await saveDoc(item);
  await refresh();
}
function bytesAndCapabilityNotice() {
  if (location.protocol === "file:" && typeof indexedDB === "undefined") notify("This device does not support local storage. Use the installed application on a supported device.", true);
}
async function init() {
  try {
    db = await openDB();
    await refresh();
    setupInteractions();
    renderCalcFields();
    bytesAndCapabilityNotice();
  } catch (error) {
    notify("Local workspace could not open: " + error.message, true);
  }
}
init();
