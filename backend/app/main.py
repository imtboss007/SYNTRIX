from __future__ import annotations
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import HTMLResponse
from pathlib import Path
from datetime import datetime, timezone
import hashlib, re, uuid, sqlite3, json, shutil

BASE = Path(__file__).resolve().parents[2]
DATA = BASE / "data"
DATA.mkdir(exist_ok=True)
DB_PATH = DATA / "syntrix.sqlite3"
app = FastAPI(title="SYNTRIX", version="0.3.0")
records: dict[str, dict] = {}
ALLOWED = {".pdf", ".docx", ".xlsx", ".txt", ".csv", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp"}
MAX_FILE_BYTES = 1024 * 1024 * 1024  # configurable 1 GiB per-file guard; not a promise of processing speed

def connect():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    return db

def init_db():
    with connect() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS documents (
            id TEXT PRIMARY KEY, filename TEXT NOT NULL, type TEXT NOT NULL,
            bytes INTEGER NOT NULL, sha256 TEXT NOT NULL UNIQUE, uploaded_at TEXT NOT NULL,
            status TEXT NOT NULL, ocr_languages TEXT NOT NULL, chunks_json TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'general', language_hint TEXT NOT NULL DEFAULT 'und',
            entities_json TEXT NOT NULL DEFAULT '{}'
        )""")
        db.commit()
    with connect() as db:
        for row in db.execute("SELECT * FROM documents"):
            rec = dict(row)
            rec["chunks"] = json.loads(rec.pop("chunks_json"))
            rec["entities"] = json.loads(rec.pop("entities_json"))
            records[rec["id"]] = rec

init_db()

def persist(rec: dict):
    with connect() as db:
        db.execute("""INSERT OR REPLACE INTO documents
          (id,filename,type,bytes,sha256,uploaded_at,status,ocr_languages,chunks_json,category,language_hint,entities_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
          (rec["id"],rec["filename"],rec["type"],rec["bytes"],rec["sha256"],rec["uploaded_at"],
           rec["status"],rec["ocr_languages"],json.dumps(rec["chunks"],ensure_ascii=False),
           rec["category"],rec["language_hint"],json.dumps({**rec["entities"], "__classification_scores": rec.get("classification_scores", {})},ensure_ascii=False)))
        db.commit()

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

def classify_document(text: str, filename: str):
    sample = (filename + " " + text[:30000]).lower()
    rules = {
      "loan_banking": ["loan", "emi", "interest rate", "sanction letter", "repayment", "bank statement", "principal"],
      "property": ["sale deed", "property", "schedule property", "survey number", "khata", "valuation", "rent receipt"],
      "equity": ["shareholding", "equity", "share capital", "shareholder", "demat", "dividend"],
      "legal": ["agreement", "petition", "plaint", "affidavit", "notice", "court", "whereas"],
      "financial": ["balance sheet", "profit and loss", "cash flow", "assets", "liabilities", "revenue", "expenses"],
      "identity": ["passport", "identity card", "date of birth", "driving licence"]
    }
    scores = {k: sum(1 for term in terms if term in sample) for k, terms in rules.items()}
    category = max(scores, key=scores.get) if scores and max(scores.values()) else "general"
    return {"category": category, "scores": scores}

def detect_language_hint(text: str):
    # Script-based hint only; not full language identification or translation.
    if re.search(r"[\u0B80-\u0BFF]", text): return "ta"
    if re.search(r"[\u0C80-\u0CFF]", text): return "kn"
    if re.search(r"[\u0900-\u097F]", text): return "hi-or-related-deva"
    if re.search(r"[\u0C00-\u0C7F]", text): return "te"
    if re.search(r"[\u0980-\u09FF]", text): return "bn"
    if re.search(r"[A-Za-z]", text): return "en-or-latin-script"
    return "und"

def extract_entities(text: str):
    dates = sorted(set(re.findall(
      r"\b(?:\d{1,2}[/-]\d{1,2}[/-](?:\d{2,4})|\d{4}-\d{2}-\d{2}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4})\b",
      text, re.I)))
    amounts = sorted(set(re.findall(
      r"(?<!\w)(?:₹|Rs\.?\s?|INR\s?|USD\s?|\$|€|£)\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?(?:crore|lakh|lakhs|million|billion))?",
      text, re.I)))
    emails = sorted(set(re.findall(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b", text)))
    phones = sorted(set(re.findall(r"(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)", text)))
    return {"dates": dates[:300], "amounts": amounts[:500], "emails": emails[:200], "phone_like_strings": phones[:200],
            "note": "Pattern-extracted candidates; verify against the cited source. Names and legal identities are not inferred."}

def full_text(chunks):
    return "\n".join(c.get("text", "") for c in chunks)

@app.get("/", response_class=HTMLResponse)
def home():
    return (BASE / "frontend" / "index.html").read_text(encoding="utf-8")

@app.get("/api/health")
def health():
    return {"status":"ok","product":"SYNTRIX","version":"0.3.0","database":"sqlite"}

@app.post("/api/upload")
async def upload(files: list[UploadFile] = File(...), ocr_languages: str = "eng"):
    result = []
    for f in files:
        suffix = Path(f.filename or "").suffix.lower()
        if suffix not in ALLOWED:
            raise HTTPException(415, f"Unsupported file type: {suffix or 'unknown'}")
        doc_id = str(uuid.uuid4())
        stored = DATA / f"{doc_id}{suffix}"
        digest = hashlib.sha256()
        size = 0
        try:
            with stored.open("wb") as target:
                while True:
                    block = await f.read(1024 * 1024)
                    if not block: break
                    size += len(block)
                    if size > MAX_FILE_BYTES:
                        raise HTTPException(413, "File exceeds the configured 1 GiB per-file limit.")
                    digest.update(block)
                    target.write(block)
            if size == 0:
                stored.unlink(missing_ok=True)
                continue
            sha = digest.hexdigest()
            with connect() as db:
                existing = db.execute("SELECT id,filename FROM documents WHERE sha256=?", (sha,)).fetchone()
            if existing:
                stored.unlink(missing_ok=True)
                result.append({"id":existing["id"],"filename":existing["filename"],"duplicate":True})
                continue
            chunks = extract_text(stored, suffix, ocr_languages)
            text = full_text(chunks)
            classification = classify_document(text, f.filename or "")
            rec = {"id":doc_id,"filename":f.filename or stored.name,"type":suffix[1:],"bytes":size,
                   "sha256":sha,"uploaded_at":datetime.now(timezone.utc).isoformat(),
                   "chunks":chunks,"status":"processed" if text.strip() else "no_text_extracted",
                   "ocr_languages":ocr_languages,"category":classification["category"],
                   "classification_scores":classification["scores"],
                   "language_hint":detect_language_hint(text),"entities":extract_entities(text)}
            persist(rec)
            records[doc_id] = rec
            result.append({k:v for k,v in rec.items() if k not in {"chunks","entities"}})
        except HTTPException:
            stored.unlink(missing_ok=True)
            raise
        except Exception as e:
            stored.unlink(missing_ok=True)
            raise HTTPException(422, f"{f.filename}: {e}")
        finally:
            await f.close()
    return {"documents":result}

@app.get("/api/documents")
def list_documents():
    return [{"id":r["id"],"filename":r["filename"],"type":r["type"],"bytes":r["bytes"],
             "status":r["status"],"uploaded_at":r["uploaded_at"],"category":r["category"],
             "language_hint":r["language_hint"]} for r in records.values()]

@app.get("/api/documents/{doc_id}")
def document_detail(doc_id: str):
    r = records.get(doc_id)
    if not r: raise HTTPException(404,"Document not found")
    return {k:v for k,v in r.items() if k not in {"sha256"}}

@app.get("/api/documents/{doc_id}/analysis")
def document_analysis(doc_id: str):
    r = records.get(doc_id)
    if not r: raise HTTPException(404,"Document not found")
    return {"id":doc_id,"filename":r["filename"],"category":r["category"],
            "language_hint":r["language_hint"],"entities":r["entities"],
            "classification_scores":r.get("classification_scores",{}),
            "extraction_locations":[{"location":c["location"],"method":c.get("method")} for c in r["chunks"]]}

@app.get("/api/analytics/overview")
def overview():
    cats={}
    for r in records.values(): cats[r["category"]]=cats.get(r["category"],0)+1
    return {"document_count":len(records),"total_bytes":sum(r["bytes"] for r in records.values()),
            "categories":cats,"database":"sqlite","external_verification":"disabled"}

@app.post("/api/synopsis")
def synopsis(payload: dict):
    query=str(payload.get("question","")).strip()
    if not query: raise HTTPException(400,"Enter a synopsis question or subject.")
    terms=[t.lower() for t in re.findall(r"[A-Za-z0-9₹$€£]+",query) if len(t)>2]
    evidence=[]
    for r in records.values():
        for chunk in r["chunks"]:
            for line in chunk["text"].splitlines():
                if not line.strip(): continue
                score=sum(1 for t in terms if t in line.lower())
                if score:
                    evidence.append({"document":r["filename"],"document_id":r["id"],
                     "location":chunk["location"],"method":chunk.get("method","unknown"),
                     "category":r["category"],"text":line.strip(),"score":score})
    evidence.sort(key=lambda x:x["score"],reverse=True)
    return {"question":query,"result":"Evidence located" if evidence else "Not found in uploaded documents",
      "notice":"Evidence retrieval only; not an independent legal, financial or valuation opinion.",
      "evidence":evidence[:100],"documents_considered":len(records)}

@app.get("/api/search")
def search(q: str = ""):
    q=q.strip().lower()
    if not q: return {"results":[]}
    out=[]
    for r in records.values():
        for c in r["chunks"]:
            for line in c["text"].splitlines():
                if q in line.lower():
                    out.append({"filename":r["filename"],"document_id":r["id"],
                                "location":c["location"],"category":r["category"],"text":line.strip()})
    return {"results":out[:200]}
