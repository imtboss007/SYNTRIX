from __future__ import annotations
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import HTMLResponse
from pathlib import Path
from datetime import datetime, timezone
import hashlib, re, uuid

BASE = Path(__file__).resolve().parents[2]
DATA = BASE / "data"
DATA.mkdir(exist_ok=True)
app = FastAPI(title="SYNTRIX", version="0.2.0")
records: dict[str, dict] = {}
ALLOWED = {".pdf", ".docx", ".xlsx", ".txt", ".csv", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp"}

def ocr_image(image, languages: str = "eng"):
    try:
        import pytesseract
        return pytesseract.image_to_string(image, lang=languages)
    except ImportError:
        raise ValueError("OCR dependencies missing. Install backend/requirements-ocr.txt and Tesseract.")
    except Exception as e:
        raise ValueError(f"Tesseract OCR failed: {e}")

def extract_text(path: Path, suffix: str, languages: str = "eng"):
    chunks = []
    if suffix == ".pdf":
        import fitz
        with fitz.open(path) as doc:
            for i, page in enumerate(doc):
                text = page.get_text("text")
                if text.strip():
                    chunks.append({"location": f"Page {i+1}", "text": text, "method": "native_text"})
                else:
                    try:
                        from PIL import Image
                        pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
                        image = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                        text = ocr_image(image, languages)
                        chunks.append({"location": f"Page {i+1}", "text": text, "method": "ocr"})
                    except ImportError:
                        chunks.append({"location": f"Page {i+1}", "text": "", "method": "ocr_unavailable"})
    elif suffix == ".docx":
        from docx import Document
        doc = Document(path)
        body = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
        if body: chunks.append({"location": "Document body", "text": body, "method": "native_text"})
        for ti, table in enumerate(doc.tables, 1):
            rows = [" | ".join(c.text.strip() for c in row.cells) for row in table.rows]
            chunks.append({"location": f"Table {ti}", "text": "\n".join(rows), "method": "table_extraction"})
    elif suffix == ".xlsx":
        from openpyxl import load_workbook
        wb = load_workbook(path, read_only=True, data_only=True)
        for ws in wb.worksheets:
            lines = []
            for row in ws.iter_rows(values_only=True):
                vals = [str(v) for v in row if v is not None]
                if vals: lines.append(" | ".join(vals))
            if lines: chunks.append({"location": f"Sheet: {ws.title}", "text": "\n".join(lines), "method": "table_extraction"})
        wb.close()
    elif suffix in {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp"}:
        from PIL import Image
        with Image.open(path) as image:
            text = ocr_image(image, languages)
        chunks.append({"location": "Image", "text": text, "method": "ocr"})
    else:
        text = path.read_text(encoding="utf-8-sig", errors="replace")
        chunks.append({"location": "Text", "text": text, "method": "text"})
    return chunks

@app.get("/", response_class=HTMLResponse)
def home():
    return (BASE / "frontend" / "index.html").read_text(encoding="utf-8")

@app.get("/api/health")
def health():
    return {"status": "ok", "product": "SYNTRIX", "version": "0.2.0"}

@app.post("/api/upload")
async def upload(files: list[UploadFile] = File(...), ocr_languages: str = "eng"):
    result = []
    for f in files:
        suffix = Path(f.filename or "").suffix.lower()
        if suffix not in ALLOWED:
            raise HTTPException(415, f"Unsupported file type: {suffix or 'unknown'}")
        content = await f.read()
        if not content: continue
        digest = hashlib.sha256(content).hexdigest()
        existing = next((r for r in records.values() if r["sha256"] == digest), None)
        if existing:
            result.append({"id": existing["id"], "filename": existing["filename"], "duplicate": True})
            continue
        doc_id = str(uuid.uuid4())
        stored = DATA / f"{doc_id}{suffix}"
        stored.write_bytes(content)
        try:
            chunks = extract_text(stored, suffix, ocr_languages)
        except Exception as e:
            stored.unlink(missing_ok=True)
            raise HTTPException(422, f"{f.filename}: {e}")
        rec = {"id": doc_id, "filename": f.filename, "type": suffix[1:], "bytes": len(content),
               "sha256": digest, "uploaded_at": datetime.now(timezone.utc).isoformat(),
               "chunks": chunks, "status": "processed" if any(c.get("text", "").strip() for c in chunks) else "no_text_extracted",
               "ocr_languages": ocr_languages}
        records[doc_id] = rec
        result.append({k:v for k,v in rec.items() if k != "chunks"})
    return {"documents": result}

@app.get("/api/documents")
def list_documents():
    return [{"id":r["id"], "filename":r["filename"], "type":r["type"], "bytes":r["bytes"],
             "status":r["status"], "uploaded_at":r["uploaded_at"]} for r in records.values()]

@app.get("/api/documents/{doc_id}")
def document_detail(doc_id: str):
    r = records.get(doc_id)
    if not r: raise HTTPException(404, "Document not found")
    return r

@app.post("/api/synopsis")
def synopsis(payload: dict):
    query = str(payload.get("question", "")).strip()
    if not query: raise HTTPException(400, "Enter a synopsis question or subject.")
    terms = [t.lower() for t in re.findall(r"[A-Za-z0-9₹$€£]+", query) if len(t) > 2]
    evidence = []
    for r in records.values():
        for chunk in r["chunks"]:
            for line in chunk["text"].splitlines():
                if not line.strip(): continue
                score = sum(1 for t in terms if t in line.lower())
                if score:
                    evidence.append({"document":r["filename"], "document_id":r["id"],
                                     "location":chunk["location"], "method":chunk.get("method","unknown"),
                                     "text":line.strip(), "score":score})
    evidence.sort(key=lambda x: x["score"], reverse=True)
    return {"question":query, "result":"Evidence located" if evidence else "Not found in uploaded documents",
            "notice":"Evidence retrieval only; not an independent legal, financial or valuation opinion.",
            "evidence":evidence[:100], "documents_considered":len(records)}

@app.get("/api/search")
def search(q: str = ""):
    q = q.strip().lower()
    out = []
    if not q: return {"results":[]}
    for r in records.values():
        for c in r["chunks"]:
            for line in c["text"].splitlines():
                if q in line.lower():
                    out.append({"filename":r["filename"], "document_id":r["id"],
                                "location":c["location"], "text":line.strip()})
    return {"results":out[:200]}
