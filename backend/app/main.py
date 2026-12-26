from __future__ import annotations
from fastapi import FastAPI, UploadFile, File, HTTPException, Request, BackgroundTasks
from fastapi.responses import HTMLResponse, FileResponse
from pathlib import Path
from datetime import datetime, timezone
import hashlib, re, uuid, sqlite3, json, shutil, threading, os
from decimal import Decimal, InvalidOperation
from app.language import detect_language as identify_language
from app.specialists import analyse_specialists
from app.calculations import calculate as calculate_financial
from app.templates import get_template, TEMPLATES, build_template_sections

BASE = Path(__file__).resolve().parents[2]
DATA = BASE / "data"
DATA.mkdir(exist_ok=True)
DB_PATH = DATA / "syntrix.sqlite3"
app = FastAPI(title="SYNTRIX", version="0.7.0")
records: dict[str, dict] = {}
ALLOWED = {".pdf", ".docx", ".pptx", ".xlsx", ".txt", ".csv", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp"}
MAX_FILE_BYTES = int(os.getenv("SYNTRIX_MAX_FILE_BYTES", str(1024 * 1024 * 1024)))
MAX_WORKSPACE_BYTES = int(os.getenv("SYNTRIX_MAX_WORKSPACE_BYTES", str(1024 * 1024 * 1024)))

def connect():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    return db

def init_db():
    with connect() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS upload_sessions (
            id TEXT PRIMARY KEY, filename TEXT NOT NULL, suffix TEXT NOT NULL,
            expected_size INTEGER NOT NULL, expected_sha256 TEXT, chunk_size INTEGER NOT NULL,
            ocr_languages TEXT NOT NULL, uploaded_chunks_json TEXT NOT NULL,
            status TEXT NOT NULL, created_at TEXT NOT NULL
        )""")
        db.execute("""CREATE TABLE IF NOT EXISTS processing_jobs (
            document_id TEXT PRIMARY KEY, session_id TEXT NOT NULL,
            status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )""")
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
            rec["classification_scores"] = rec["entities"].pop("__classification_scores", {})
            rec["language_detection"] = rec["entities"].pop("__language_detection", {"code":rec["language_hint"],"name":"Stored language hint","confidence":0.0,"method":"stored_hint"})
            if "__processing_error" in rec["entities"]:
                rec["processing_error"] = rec["entities"].pop("__processing_error")
            records[rec["id"]] = rec

init_db()

def persist(rec: dict):
    with connect() as db:
        db.execute("""INSERT OR REPLACE INTO documents
          (id,filename,type,bytes,sha256,uploaded_at,status,ocr_languages,chunks_json,category,language_hint,entities_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
          (rec["id"],rec["filename"],rec["type"],rec["bytes"],rec["sha256"],rec["uploaded_at"],
           rec["status"],rec["ocr_languages"],json.dumps(rec["chunks"],ensure_ascii=False),
           rec["category"],rec["language_hint"],json.dumps({**rec["entities"], "__classification_scores": rec.get("classification_scores", {}), **({"__processing_error": rec["processing_error"]} if rec.get("processing_error") else {}), "__language_detection": rec.get("language_detection", {})},ensure_ascii=False)))
        db.commit()

def workspace_reserved_bytes():
    total=sum(int(r.get("bytes",0)) for r in records.values())
    try:
        with connect() as db:
            pending=db.execute("SELECT COALESCE(SUM(expected_size),0) FROM upload_sessions WHERE status='uploading'").fetchone()[0]
        return total+int(pending or 0)
    except sqlite3.Error:
        return total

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
                try:
                    for table_no, table in enumerate(page.find_tables().tables,1):
                        rows=[]
                        for row_no,row in enumerate(table.extract(),1):
                            cells=[f"R{row_no}C{col_no}={value.strip()}" for col_no,value in enumerate(row,1) if value and str(value).strip()]
                            if cells: rows.append(" | ".join(cells))
                        if rows:
                            chunks.append({"location":f"Page {i+1} Table {table_no}","text":"\n".join(rows),
                              "method":"table_extraction","cell_references":True})
                except Exception:
                    pass
    elif suffix == ".pptx":
        from pptx import Presentation
        presentation=Presentation(path)
        for slide_no,slide in enumerate(presentation.slides,1):
            parts=[]
            for shape in slide.shapes:
                if getattr(shape,"has_text_frame",False):
                    value=shape.text.strip()
                    if value: parts.append(value)
                if getattr(shape,"has_table",False):
                    for row_no,row in enumerate(shape.table.rows,1):
                        cells=[f"R{row_no}C{col_no}={cell.text.strip()}" for col_no,cell in enumerate(row.cells,1) if cell.text.strip()]
                        if cells: parts.append(" | ".join(cells))
            if parts:
                chunks.append({"location":f"Slide {slide_no}","text":"\n".join(parts),"method":"native_text"})
    elif suffix == ".docx":
        from docx import Document
        doc = Document(path)
        body = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
        if body: chunks.append({"location": "Document body", "text": body, "method": "native_text"})
        for ti, table in enumerate(doc.tables, 1):
            rows = []
            for ri, row in enumerate(table.rows, 1):
                cells = [f"R{ri}C{ci}={cell.text.strip()}" for ci, cell in enumerate(row.cells, 1) if cell.text.strip()]
                if cells: rows.append(" | ".join(cells))
            chunks.append({"location": f"Table {ti}", "text": "\n".join(rows), "method": "table_extraction", "cell_references": True})
    elif suffix == ".xlsx":
        from openpyxl import load_workbook
        wb = load_workbook(path, read_only=True, data_only=True)
        for ws in wb.worksheets:
            lines = []
            for row in ws.iter_rows():
                vals = [f"{cell.coordinate}={cell.value}" for cell in row if cell.value is not None]
                if vals: lines.append(" | ".join(vals))
            if lines: chunks.append({"location": f"Sheet: {ws.title}", "text": "\n".join(lines), "method": "table_extraction", "cell_references": True})
        wb.close()
    elif suffix in {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp"}:
        from PIL import Image
        with Image.open(path) as image:
            text = ocr_image(image, languages)
        chunks.append({"location": "Image", "text": text, "method": "ocr"})
    elif suffix == ".csv":
        import csv
        with path.open("r",encoding="utf-8-sig",errors="replace",newline="") as stream:
            rows=[]
            for ri,row in enumerate(csv.reader(stream),1):
                cells=[f"R{ri}C{ci}={value}" for ci,value in enumerate(row,1) if value.strip()]
                if cells: rows.append(" | ".join(cells))
        chunks.append({"location":"CSV table","text":"\n".join(rows),"method":"table_extraction","cell_references":True})
    else:
        text = path.read_text(encoding="utf-8-sig", errors="replace")
        chunks.append({"location": "Text", "text": text, "method": "text"})
    return chunks

def classify_document(text: str, filename: str):
    sample = (filename + " " + text[:30000]).lower()
    rules = {
      "loan_banking": ["loan", "emi", "interest rate", "sanction letter", "repayment", "bank statement", "principal", "கடன்", "வட்டி", "வங்கி", "தவணை", "ಸಾಲ", "ಬಡ್ಡಿ", "ಬ್ಯಾಂಕ್", "ಕಂತು", "ऋण", "ब्याज", "बैंक", "किस्त"],
      "property": ["sale deed", "property", "schedule property", "survey number", "khata", "valuation", "rent receipt", "சொத்து", "விற்பனை பத்திரம்", "ಆಸ್ತಿ", "ಮಾರಾಟ ಪತ್ರ", "संपत्ति", "बिक्री विलेख"],
      "equity": ["shareholding", "equity", "share capital", "shareholder", "demat", "dividend", "பங்கு", "பங்குதாரர்", "ಷೇರು", "शेयर", "हिस्सेदारी"],
      "legal": ["agreement", "petition", "plaint", "affidavit", "notice", "court", "whereas", "வழக்கு", "நீதிமன்றம்", "மனு", "ಮೊಕದ್ದಮೆ", "ನ್ಯಾಯಾಲಯ", "मुकदमा", "न्यायालय", "याचिका"],
      "financial": ["balance sheet", "profit and loss", "cash flow", "assets", "liabilities", "revenue", "expenses", "வருவாய்", "செலவு", "ஆதாயம்", "ಆದಾಯ", "ವೆಚ್ಚ", "राजस्व", "व्यय", "लाभ"],
      "identity": ["passport", "identity card", "date of birth", "driving licence"]
    }
    scores = {k: sum(1 for term in terms if term in sample) for k, terms in rules.items()}
    category = max(scores, key=scores.get) if scores and max(scores.values()) else "general"
    return {"category": category, "scores": scores}

def detect_language_hint(text: str):
    return identify_language(text).get("code","und")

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
    return {"status":"ok","product":"SYNTRIX","version":"0.7.0","database":"sqlite","workspace_limit_bytes":MAX_WORKSPACE_BYTES}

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
                        raise HTTPException(413, "File exceeds the configured per-file limit.")
                    if workspace_reserved_bytes()+size > MAX_WORKSPACE_BYTES:
                        raise HTTPException(413, "Total workspace storage limit would be exceeded.")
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
            "language_hint":r["language_hint"],"language_detection":r.get("language_detection",{}),"entities":r["entities"],
            "classification_scores":r.get("classification_scores",{}),
            "extraction_locations":[{"location":c["location"],"method":c.get("method")} for c in r["chunks"]]}

@app.get("/api/analytics/overview")
def overview():
    cats={}
    for r in records.values(): cats[r["category"]]=cats.get(r["category"],0)+1
    return {"document_count":len(records),"total_bytes":sum(r["bytes"] for r in records.values()),
            "workspace_limit_bytes":MAX_WORKSPACE_BYTES,"workspace_remaining_bytes":max(0,MAX_WORKSPACE_BYTES-workspace_reserved_bytes()),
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

# Resumable upload and background processing layer.
UPLOADS = DATA / "upload_sessions"
UPLOADS.mkdir(exist_ok=True)

def save_session(session: dict):
    with connect() as db:
        db.execute("""INSERT OR REPLACE INTO upload_sessions
          (id,filename,suffix,expected_size,expected_sha256,chunk_size,ocr_languages,uploaded_chunks_json,status,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)""",
          (session["id"],session["filename"],session["suffix"],session["expected_size"],
           session.get("expected_sha256"),session["chunk_size"],session["ocr_languages"],
           json.dumps(session["uploaded_chunks"]),session["status"],session["created_at"]))
        db.commit()

def load_session(session_id: str):
    with connect() as db:
        row=db.execute("SELECT * FROM upload_sessions WHERE id=?",(session_id,)).fetchone()
    if not row: return None
    s=dict(row); s["uploaded_chunks"]=json.loads(s.pop("uploaded_chunks_json"))
    return s

@app.post("/api/uploads/init")
def init_upload(payload: dict):
    filename=str(payload.get("filename", "")).strip()
    size=payload.get("size")
    suffix=Path(filename).suffix.lower()
    if not filename or suffix not in ALLOWED:
        raise HTTPException(415,"A supported filename is required.")
    if not isinstance(size,int) or size < 1 or size > MAX_FILE_BYTES:
        raise HTTPException(413,"Upload size must be between 1 byte and the configured 1 GiB per-file limit.")
    chunk_size=payload.get("chunk_size",4*1024*1024)
    if not isinstance(chunk_size,int) or not 256*1024 <= chunk_size <= 16*1024*1024:
        raise HTTPException(400,"chunk_size must be between 256 KiB and 16 MiB.")
    expected_sha=payload.get("sha256")
    if expected_sha and not re.fullmatch(r"[a-fA-F0-9]{64}",str(expected_sha)):
        raise HTTPException(400,"sha256 must be a 64-character hexadecimal digest.")
    if workspace_reserved_bytes()+size > MAX_WORKSPACE_BYTES:
        raise HTTPException(413,"Workspace storage reservation would exceed the configured total workspace limit.")
    sid=str(uuid.uuid4())
    session={"id":sid,"filename":Path(filename).name,"suffix":suffix,"expected_size":size,
      "expected_sha256":expected_sha.lower() if expected_sha else None,"chunk_size":chunk_size,
      "ocr_languages":str(payload.get("ocr_languages","eng")),"uploaded_chunks":[],
      "status":"uploading","created_at":datetime.now(timezone.utc).isoformat()}
    (UPLOADS/f"{sid}.part").touch()
    save_session(session)
    return {"session_id":sid,"chunk_size":chunk_size,"total_chunks":(size+chunk_size-1)//chunk_size,"status":"uploading"}

@app.put("/api/uploads/{session_id}/chunks/{chunk_index}")
async def put_upload_chunk(session_id: str, chunk_index: int, request: Request):
    session=load_session(session_id)
    if not session: raise HTTPException(404,"Upload session not found")
    if session["status"] != "uploading": raise HTTPException(409,"Upload session is not accepting chunks.")
    total=(session["expected_size"]+session["chunk_size"]-1)//session["chunk_size"]
    if chunk_index < 0 or chunk_index >= total: raise HTTPException(400,"Chunk index out of range.")
    data=await request.body()
    expected=min(session["chunk_size"],session["expected_size"]-chunk_index*session["chunk_size"])
    if len(data)!=expected: raise HTTPException(400,f"Chunk size mismatch; expected {expected} bytes.")
    path=UPLOADS/f"{session_id}.part"
    with path.open("r+b") as stream:
        stream.seek(chunk_index*session["chunk_size"]); stream.write(data)
    if chunk_index not in session["uploaded_chunks"]:
        session["uploaded_chunks"].append(chunk_index)
        session["uploaded_chunks"].sort()
        save_session(session)
    return {"session_id":session_id,"received_chunk":chunk_index,"received_chunks":len(session["uploaded_chunks"]),"total_chunks":total}

def update_job(doc_id: str, status: str, error=None):
    with connect() as db:
        db.execute("UPDATE processing_jobs SET status=?,error=?,updated_at=? WHERE document_id=?",
          (status,error,datetime.now(timezone.utc).isoformat(),doc_id))
        db.commit()

def process_uploaded_document(doc_id: str, stored_path: str, suffix: str, languages: str, session_id: str):
    rec=records.get(doc_id)
    if not rec: return
    update_job(doc_id,"processing")
    rec["status"]="processing"
    persist(rec)
    try:
        chunks=extract_text(Path(stored_path),suffix,languages)
        text=full_text(chunks)
        classification=classify_document(text,rec["filename"])
        language=identify_language(text)
        rec.update({"chunks":chunks,"status":"processed" if text.strip() else "no_text_extracted",
          "category":classification["category"],"classification_scores":classification["scores"],
          "language_hint":language["code"],"language_detection":language,
          "entities":extract_entities(text)})
        persist(rec)
        update_job(doc_id,"completed")
        session=load_session(session_id)
        if session:
            session["status"]="completed"
            save_session(session)
    except Exception as exc:
        rec["status"]="failed"
        rec["processing_error"]=str(exc)
        persist(rec)
        update_job(doc_id,"failed",str(exc))
        session=load_session(session_id)
        if session:
            session["status"]="failed"
            save_session(session)

@app.post("/api/uploads/{session_id}/complete")
def complete_upload(session_id: str, background_tasks: BackgroundTasks):
    session=load_session(session_id)
    if not session: raise HTTPException(404,"Upload session not found")
    if session["status"] in {"queued","completed"}:
        return {"session_id":session_id,"status":session["status"]}
    total=(session["expected_size"]+session["chunk_size"]-1)//session["chunk_size"]
    missing=sorted(set(range(total))-set(session["uploaded_chunks"]))
    if missing: raise HTTPException(409,{"message":"Upload incomplete","missing_chunks":missing[:100]})
    part=UPLOADS/f"{session_id}.part"
    digest=hashlib.sha256()
    with part.open("rb") as stream:
        for block in iter(lambda:stream.read(1024*1024),b""): digest.update(block)
    if part.stat().st_size != session["expected_size"]:
        raise HTTPException(422,"Assembled upload size does not match the declared size.")
    if session.get("expected_sha256") and digest.hexdigest()!=session["expected_sha256"]:
        raise HTTPException(422,"SHA-256 verification failed.")
    with connect() as db:
        duplicate=db.execute("SELECT id,filename FROM documents WHERE sha256=?",(digest.hexdigest(),)).fetchone()
    if duplicate:
        session["status"]="completed"; save_session(session); part.unlink(missing_ok=True)
        return {"session_id":session_id,"status":"duplicate","document_id":duplicate["id"]}
    doc_id=str(uuid.uuid4()); stored=DATA/f"{doc_id}{session['suffix']}"
    shutil.move(str(part),str(stored))
    rec={"id":doc_id,"filename":session["filename"],"type":session["suffix"][1:],
      "bytes":session["expected_size"],"sha256":digest.hexdigest(),
      "uploaded_at":datetime.now(timezone.utc).isoformat(),"chunks":[],"status":"queued",
      "ocr_languages":session["ocr_languages"],"category":"general","classification_scores":{},
      "language_hint":"und","entities":{}}
    records[doc_id]=rec; persist(rec)
    now=datetime.now(timezone.utc).isoformat()
    with connect() as db:
        db.execute("INSERT OR REPLACE INTO processing_jobs(document_id,session_id,status,error,created_at,updated_at) VALUES(?,?,?,?,?,?)",
          (doc_id,session_id,"queued",None,now,now))
        db.commit()
    session["status"]="queued"; save_session(session)
    background_tasks.add_task(process_uploaded_document,doc_id,str(stored),session["suffix"],session["ocr_languages"],session_id)
    return {"session_id":session_id,"document_id":doc_id,"status":"queued","message":"Processing scheduled in the API process."}

@app.get("/api/uploads/{session_id}")
def upload_status(session_id: str):
    session=load_session(session_id)
    if not session: raise HTTPException(404,"Upload session not found")
    return {"session_id":session_id,"status":session["status"],"received_chunks":len(session["uploaded_chunks"]),
      "total_chunks":(session["expected_size"]+session["chunk_size"]-1)//session["chunk_size"]}

@app.get("/api/documents/{doc_id}/tables")
def document_tables(doc_id: str):
    rec=records.get(doc_id)
    if not rec: raise HTTPException(404,"Document not found")
    return {"document_id":doc_id,"filename":rec["filename"],"tables":[
      {"location":chunk["location"],"method":chunk.get("method"),"text":chunk["text"],
       "cell_references":bool(chunk.get("cell_references"))}
      for chunk in rec["chunks"] if chunk.get("method")=="table_extraction"]}

# Deterministic synopsis and editable professional DOCX report generation.
REPORTS = DATA / "reports"
REPORTS.mkdir(exist_ok=True)

def build_synopsis(document_ids=None, title="Document Synopsis", template_id="professional"):
    template=get_template(template_id)
    selected = [r for r in records.values() if document_ids is None or r["id"] in set(document_ids)]
    evidence = []
    for rec in selected:
        for chunk in rec.get("chunks", []):
            for line_no, line in enumerate(chunk.get("text", "").splitlines(), 1):
                text = line.strip()
                if not text:
                    continue
                evidence.append({
                    "document_id": rec["id"], "document": rec["filename"],
                    "category": rec["category"], "location": chunk["location"],
                    "line": line_no, "method": chunk.get("method", "unknown"),
                    "text": text, "dates": extract_entities(text)["dates"],
                    "amounts": extract_entities(text)["amounts"]
                })
    amount_map = {}
    date_map = {}
    for item in evidence:
        for value in item["amounts"]:
            amount_map.setdefault(value, []).append(item)
        for value in item["dates"]:
            date_map.setdefault(value, []).append(item)
    repeated_amounts = {k:v for k,v in amount_map.items() if len(v)>1}
    repeated_dates = {k:v for k,v in date_map.items() if len(v)>1}
    categories = {}
    for rec in selected:
        categories[rec["category"]] = categories.get(rec["category"], 0) + 1
    specialist_analysis=analyse_specialists([r for r in selected if r.get("status") in {"processed","no_text_extracted"}])
    financial_reconciliation=reconcile_financial_evidence(document_ids)
    template_sections=build_template_sections(template_id,evidence,financial_reconciliation,specialist_analysis)
    return {
        "title": title, "template": template, "generated_at": datetime.now(timezone.utc).isoformat(),
        "document_count": len(selected), "categories": categories,
        "executive_summary": [
            f"{len(selected)} source document(s) selected.",
            f"{len(evidence)} non-empty evidence line(s) extracted.",
            "This report organises source text; it does not establish truth, legal conclusions, creditworthiness or valuation."
        ],
        "key_evidence": evidence[:1000],
        "financial_figures": [{"value":k,"references":[{"document":x["document"],"location":x["location"],"line":x["line"]} for x in v]} for k,v in amount_map.items()],
        "financial_reconciliation": financial_reconciliation,
        "timeline_candidates": [{"date":k,"references":[{"document":x["document"],"location":x["location"],"line":x["line"],"text":x["text"]} for x in v]} for k,v in date_map.items()],
        "repeated_values": {
            "amounts_repeated_across_evidence": [{"value":k,"references":[{"document":x["document"],"location":x["location"],"line":x["line"]} for x in v]} for k,v in repeated_amounts.items()],
            "dates_repeated_across_evidence": [{"value":k,"references":[{"document":x["document"],"location":x["location"],"line":x["line"]} for x in v]} for k,v in repeated_dates.items()],
            "interpretation": "Repeated values are not necessarily conflicts. Confirm context and source authority manually."
        },
        "limitations": [
            "No independent external verification was performed.",
            "No absent value has been inferred; missing facts should be treated as not found in uploaded documents.",
            "Pattern-extracted amounts and dates are candidates and may include false positives.",
            "Repeated values are surfaced for review, not automatically resolved."
        ],
        "specialist_analysis": specialist_analysis,
        "template_sections": template_sections,
        "sources": [{"id":r["id"],"filename":r["filename"],"category":r["category"],"language_hint":r["language_hint"],"status":r["status"]} for r in selected]
    }

@app.post("/api/synopsis/structured")
def structured_synopsis(payload: dict):
    ids = payload.get("document_ids")
    if ids is not None and (not isinstance(ids,list) or any(x not in records for x in ids)):
        raise HTTPException(400,"document_ids must be a list of existing document IDs.")
    return build_synopsis(ids, str(payload.get("title","Document Synopsis")), str(payload.get("template_id","professional")))

def make_synopsis_docx(report: dict, path: Path):
    from docx import Document
    from docx.shared import Inches, Pt, RGBColor
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.enum.section import WD_SECTION
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    doc = Document()
    sec = doc.sections[0]
    sec.top_margin = Inches(0.72); sec.bottom_margin = Inches(0.72)
    sec.left_margin = Inches(0.78); sec.right_margin = Inches(0.78)
    normal = doc.styles["Normal"]
    normal.font.name = "Aptos"; normal.font.size = Pt(9.5)
    normal.font.color.rgb = RGBColor(43, 54, 72)
    accent=report.get("template",{}).get("accent","1E5C82")
    accent_rgb=tuple(int(accent[i:i+2],16) for i in (0,2,4))
    for style_name, size, color in [("Title",25,(20,43,76)),("Heading 1",16,accent_rgb),("Heading 2",11,accent_rgb)]:
        st=doc.styles[style_name]; st.font.name="Aptos Display"; st.font.size=Pt(size); st.font.bold=True
        st.font.color.rgb=RGBColor(*color)
    header=sec.header.paragraphs[0]
    header.text="SYNTRIX  |  DOCUMENT INTELLIGENCE"
    header.alignment=WD_ALIGN_PARAGRAPH.RIGHT
    for run in header.runs:
        run.font.size=Pt(8); run.font.color.rgb=RGBColor(105,119,139)
    footer=sec.footer.paragraphs[0]
    footer.text="CONFIDENTIAL WORKSPACE OUTPUT  •  Evidence-linked synopsis  •  Verify against original sources"
    footer.alignment=WD_ALIGN_PARAGRAPH.CENTER
    for run in footer.runs:
        run.font.size=Pt(7); run.font.color.rgb=RGBColor(115,126,142)
    page_run=footer.add_run("  |  Page ")
    begin=OxmlElement("w:fldChar"); begin.set(qn("w:fldCharType"),"begin")
    instruction=OxmlElement("w:instrText"); instruction.set(qn("xml:space"),"preserve"); instruction.text=" PAGE "
    separate=OxmlElement("w:fldChar"); separate.set(qn("w:fldCharType"),"separate")
    value=OxmlElement("w:t"); value.text="1"
    end=OxmlElement("w:fldChar"); end.set(qn("w:fldCharType"),"end")
    for element in (begin,instruction,separate,value,end): page_run._r.append(element)
    page_run.font.size=Pt(7); page_run.font.color.rgb=RGBColor(115,126,142)
    p=doc.add_paragraph(style="Title"); p.add_run(report["title"])
    p=doc.add_paragraph()
    p.add_run("Generated: ").bold=True; p.add_run(report["generated_at"])
    p=doc.add_paragraph()
    p.add_run("Coverage: ").bold=True; p.add_run(f'{report["document_count"]} document(s)')
    doc.add_heading("1. Executive overview",level=1)
    for line in report["executive_summary"]: doc.add_paragraph(line,style="List Bullet")
    doc.add_heading("2. Source register",level=1)
    table=doc.add_table(rows=1, cols=4); table.style="Light Shading Accent 1"
    for cell,text in zip(table.rows[0].cells,["Source file","Category","Language hint","Status"]): cell.text=text
    for source in report["sources"]:
        cells=table.add_row().cells
        for cell,text in zip(cells,[source["filename"],source["category"],source["language_hint"],source["status"]]): cell.text=str(text)
    doc.add_heading("3. Document category summary",level=1)
    category_table=doc.add_table(rows=1,cols=2); category_table.style="Light Shading Accent 1"
    category_table.rows[0].cells[0].text="Category"
    category_table.rows[0].cells[1].text="Document count"
    for category,count in report["categories"].items():
        cells=category_table.add_row().cells
        cells[0].text=str(category); cells[1].text=str(count)
    doc.add_heading("4. Specialist checklist review",level=1)
    for specialist in report.get("specialist_analysis",{}).get("results",[]):
        doc.add_heading(specialist["specialist"],level=2)
        for check in specialist["checks"]:
            p=doc.add_paragraph(style="List Bullet")
            p.add_run(check["item"]+" — "+check["status"]).bold=True
            for evidence in check["evidence"][:5]:
                doc.add_paragraph(f'{evidence["document"]} | {evidence["location"]} | line {evidence["line"]}: {evidence["text"]}',style="List Bullet 2")
    doc.add_heading("5. Template-specific analysis",level=1)
    for section in report.get("template_sections",[]):
        doc.add_heading(section["label"],level=2)
        if section["evidence"]:
            for evidence in section["evidence"][:40]:
                doc.add_paragraph(f'{evidence["document"]} | {evidence["location"]} | line {evidence["line"]}: {evidence["text"]}',style="List Bullet")
        elif section["status"]=="not_found":
            doc.add_paragraph("Not found in uploaded documents.")
    doc.add_heading("6. Extracted financial figures",level=1)
    if report["financial_figures"]:
        table=doc.add_table(rows=1,cols=3); table.style="Light Shading Accent 1"
        for cell,text in zip(table.rows[0].cells,["Extracted value","Source","Location / line"]): cell.text=text
        for item in report["financial_figures"]:
            for ref in item["references"]:
                cells=table.add_row().cells
                cells[0].text=item["value"]; cells[1].text=ref["document"]; cells[2].text=f'{ref["location"]} / line {ref["line"]}'
    else: doc.add_paragraph("Not found in uploaded documents.")
    doc.add_heading("7. Timeline candidates",level=1)
    if report["timeline_candidates"]:
        for item in report["timeline_candidates"]:
            doc.add_heading(item["date"],level=2)
            for ref in item["references"]:
                p=doc.add_paragraph(style="List Bullet")
                p.add_run(f'{ref["document"]} — {ref["location"]}, line {ref["line"]}: ').bold=True
                p.add_run(ref["text"])
    else: doc.add_paragraph("Not found in uploaded documents.")
    doc.add_heading("8. Evidence excerpts",level=1)
    for item in report["key_evidence"]:
        p=doc.add_paragraph()
        p.paragraph_format.space_after=Pt(3)
        p.add_run(f'{item["document"]} | {item["location"]} | line {item["line"]}').bold=True
        doc.add_paragraph(item["text"])
    doc.add_heading("9. Repeated values requiring review",level=1)
    doc.add_paragraph(report["repeated_values"]["interpretation"])
    for group_name in ["amounts_repeated_across_evidence","dates_repeated_across_evidence"]:
        doc.add_heading(group_name.replace("_"," ").title(),level=2)
        group=report["repeated_values"][group_name]
        if not group: doc.add_paragraph("No repeated candidates detected.")
        for item in group:
            doc.add_paragraph(f'{item["value"]}: '+ "; ".join(f'{ref["document"]} ({ref["location"]}, line {ref["line"]})' for ref in item["references"]),style="List Bullet")
    doc.add_heading("10. Scope and limitations",level=1)
    for line in report["limitations"]: doc.add_paragraph(line,style="List Bullet")
    doc.add_paragraph("Important: this synopsis is a structured index of extracted evidence, not a substitute for reviewing the complete original documents.")
    doc.save(path)

@app.post("/api/reports/synopsis.docx")
def export_synopsis_docx(payload: dict):
    ids=payload.get("document_ids")
    if ids is not None and (not isinstance(ids,list) or any(x not in records for x in ids)):
        raise HTTPException(400,"document_ids must be a list of existing document IDs.")
    report=build_synopsis(ids,str(payload.get("title","Document Synopsis")),str(payload.get("template_id","professional")))
    report_id=str(uuid.uuid4())
    path=REPORTS/f"syntrix-synopsis-{report_id}.docx"
    make_synopsis_docx(report,path)
    return FileResponse(path,media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        filename="SYNTRIX-Document-Synopsis.docx")


# Evidence-first financial extraction and reconciliation candidates.
MONEY_RE = re.compile(
    r"(?P<currency>₹|Rs\.?|INR|USD|US\$|\$|EUR|€|GBP|£)\s*"
    r"(?P<number>\d[\d,]*(?:\.\d{1,4})?)"
    r"(?:\s*(?P<unit>crore|crores|cr|lakh|lakhs|lac|lacs|million|mn|billion|bn))?",
    re.IGNORECASE
)

def financial_label(line: str, start: int):
    context=line[max(0,start-65):start].lower()
    rules=[
      ("loan_principal",("principal","loan amount","sanctioned amount","facility amount")),
      ("outstanding_balance",("outstanding","balance payable","dues","amount due")),
      ("interest",("interest","finance charge")),
      ("emi_or_installment",("emi","installment","instalment","monthly payment")),
      ("sale_consideration",("sale consideration","consideration","purchase price","sale price")),
      ("property_valuation",("valuation","market value","guideline value","fair value")),
      ("share_capital",("share capital","paid-up capital","paid up capital")),
      ("revenue",("revenue","turnover","sales")),
      ("assets",("total assets","fixed assets","current assets")),
      ("liabilities",("total liabilities","liabilities","borrowings")),
      ("expenses",("expenses","expenditure","cost")),
      ("rent",("rent","monthly rental","lease amount"))
    ]
    for label, terms in rules:
        if any(term in context for term in terms):
            return label
    return "unclassified_amount"

def parse_financial_amounts(line: str):
    results=[]
    multipliers={"crore":Decimal("10000000"),"crores":Decimal("10000000"),"cr":Decimal("10000000"),
      "lakh":Decimal("100000"),"lakhs":Decimal("100000"),"lac":Decimal("100000"),"lacs":Decimal("100000"),
      "million":Decimal("1000000"),"mn":Decimal("1000000"),"billion":Decimal("1000000000"),"bn":Decimal("1000000000")}
    for match in MONEY_RE.finditer(line):
        currency=match.group("currency").upper().replace(".","").replace(" ","")
        number_text=match.group("number").replace(",","")
        unit=(match.group("unit") or "").lower()
        try:
            value=Decimal(number_text)
        except InvalidOperation:
            continue
        normalized=value*multipliers.get(unit,Decimal("1"))
        currency_code={"₹":"INR","RS":"INR","INR":"INR","USD":"USD","US$":"USD","$":"USD","EUR":"EUR","€":"EUR","GBP":"GBP","£":"GBP"}.get(currency,currency)
        results.append({
          "raw":match.group(0),"currency":currency_code,"numeric_value":str(value),
          "unit":unit or None,
          "normalized_value":str(normalized) if currency_code=="INR" else None,
          "normalized_unit":"INR" if currency_code=="INR" else None,
          "label":financial_label(line,match.start()),
          "normalization_note":"INR lakh/crore units expanded to rupees; no foreign-exchange conversion performed."
        })
    return results

def reconcile_financial_evidence(document_ids=None):
    selected=[r for r in records.values() if document_ids is None or r["id"] in set(document_ids)]
    candidates=[]
    grouped={}
    for rec in selected:
        for chunk in rec.get("chunks",[]):
            for line_no,line in enumerate(chunk.get("text","").splitlines(),1):
                for item in parse_financial_amounts(line):
                    evidence={**item,"document_id":rec["id"],"document":rec["filename"],
                      "location":chunk["location"],"line":line_no,"source_method":chunk.get("method","unknown"),
                      "source_text":line.strip()}
                    candidates.append(evidence)
                    if item["label"]!="unclassified_amount" and item["normalized_value"] is not None:
                        grouped.setdefault((item["label"],item["currency"]),[]).append(evidence)
    reviews=[]
    for (label,currency),items in grouped.items():
        values={x["normalized_value"] for x in items}
        if len(values)>1:
            reviews.append({
              "type":"potential_value_conflict","label":label,"currency":currency,
              "values":[{"value":v,"references":[{"document":x["document"],"document_id":x["document_id"],
                "location":x["location"],"line":x["line"],"source_text":x["source_text"]}
                for x in items if x["normalized_value"]==v]} for v in sorted(values,key=Decimal)],
              "warning":"Different extracted values share a heuristic label. This is a review flag, not proof of contradiction; dates, transaction stages and context may explain the difference."
            })
    return {
      "document_count":len(selected),"amount_candidate_count":len(candidates),
      "amount_candidates":candidates,"potential_conflicts":reviews,
      "calculation_policy":{
        "foreign_exchange":"not performed",
        "interest_or_emi_calculation":"not inferred without explicit principal, rate, period, compounding and payment schedule evidence",
        "missing_values":"Not found in uploaded documents",
        "status":"extraction and rule-based review only; no financial opinion"
      }
    }

@app.post("/api/analysis/financial-reconciliation")
def financial_reconciliation(payload: dict):
    ids=payload.get("document_ids")
    if ids is not None and (not isinstance(ids,list) or any(x not in records for x in ids)):
        raise HTTPException(400,"document_ids must be a list of existing document IDs.")
    return reconcile_financial_evidence(ids)

@app.post("/api/reports/synopsis.pdf")
def export_synopsis_pdf(payload: dict):
    from app.reporting import make_synopsis_pdf
    ids=payload.get("document_ids")
    if ids is not None and (not isinstance(ids,list) or any(x not in records for x in ids)):
        raise HTTPException(400,"document_ids must be a list of existing document IDs.")
    report=build_synopsis(ids,str(payload.get("title","Document Synopsis")),str(payload.get("template_id","professional")))
    report_id=str(uuid.uuid4())
    path=REPORTS/f"syntrix-synopsis-{report_id}.pdf"
    make_synopsis_pdf(report,path)
    return FileResponse(path,media_type="application/pdf",filename="SYNTRIX-Document-Synopsis.pdf")


@app.get("/api/templates")
def list_report_templates():
    return {"templates":[{"id":key,**value} for key,value in TEMPLATES.items()]}

@app.post("/api/languages/detect")
def language_detection(payload: dict):
    text=str(payload.get("text",""))
    if not text.strip(): raise HTTPException(400,"text is required.")
    if len(text)>200000: raise HTTPException(413,"Text exceeds the 200,000-character analysis limit.")
    return identify_language(text)

@app.post("/api/languages/translate")
def local_translation(payload: dict):
    text=str(payload.get("text",""))
    source=str(payload.get("source","")).lower()
    target=str(payload.get("target","")).lower()
    if not text.strip() or not source or not target: raise HTTPException(400,"text, source and target are required.")
    if len(text)>50000: raise HTTPException(413,"Translation request exceeds 50,000 characters.")
    try:
        from app.language import translate_local
        translated=translate_local(text,source,target)
    except RuntimeError as exc:
        raise HTTPException(409,str(exc))
    return {"source":source,"target":target,"translated_text":translated,
      "method":"local Argos Translate","external_service_used":False}

@app.post("/api/analysis/specialists")
def specialist_analysis(payload: dict):
    ids=payload.get("document_ids")
    if ids is not None and (not isinstance(ids,list) or any(x not in records for x in ids)):
        raise HTTPException(400,"document_ids must be a list of existing document IDs.")
    selected=[r for r in records.values() if ids is None or r["id"] in ids]
    selected=[r for r in selected if r.get("status") in {"processed","no_text_extracted"}]
    return analyse_specialists(selected)

@app.post("/api/analysis/calculate")
def financial_calculation(payload: dict):
    try:
        return {"result":calculate_financial(payload),"classification":"deterministic calculation",
          "warning":"Calculated only from the explicit inputs supplied. Not financial advice."}
    except (ValueError,TypeError) as exc:
        raise HTTPException(400,str(exc))

@app.get("/api/jobs/{document_id}")
def processing_job_status(document_id: str):
    if document_id not in records: raise HTTPException(404,"Document not found.")
    with connect() as db:
        row=db.execute("SELECT * FROM processing_jobs WHERE document_id=?",(document_id,)).fetchone()
    if not row: return {"document_id":document_id,"status":records[document_id]["status"],"durable_job_record":False}
    return dict(row)

@app.on_event("startup")
def recover_interrupted_jobs():
    with connect() as db:
        db.execute("UPDATE processing_jobs SET status='queued',updated_at=? WHERE status='processing'",
          (datetime.now(timezone.utc).isoformat(),))
        db.execute("UPDATE documents SET status='queued' WHERE status='processing'")
        rows=db.execute("SELECT document_id,session_id FROM processing_jobs WHERE status='queued'").fetchall()
        db.commit()
    for row in rows:
        rec=records.get(row["document_id"])
        if not rec: continue
        stored=DATA / (rec["id"] + "." + rec["type"])
        if stored.exists():
            threading.Thread(target=process_uploaded_document,
              args=(rec["id"],str(stored),"."+rec["type"],rec.get("ocr_languages","eng"),row["session_id"]),
              daemon=True).start()
        else:
            rec["status"]="failed"
            rec["processing_error"]="Source file missing during job recovery."
            persist(rec)
            update_job(rec["id"],"failed",rec["processing_error"])


@app.get("/api/ocr/diagnostics")
def ocr_diagnostics():
    binary=shutil.which("tesseract")
    result={"tesseract_binary":binary,"python_packages":{},"available_languages":[],"ready":False}
    for package in ("PIL","pytesseract"):
        try:
            __import__(package)
            result["python_packages"][package]=True
        except ImportError:
            result["python_packages"][package]=False
    if binary and result["python_packages"]["PIL"] and result["python_packages"]["pytesseract"]:
        try:
            import pytesseract
            result["available_languages"]=pytesseract.get_languages(config="")
            result["ready"]=True
        except Exception as exc:
            result["error"]=str(exc)
    result["note"]="OCR readiness depends on installed Tesseract language data. Missing language packs are not downloaded automatically."
    return result


@app.post("/api/documents/{document_id}/translate")
def translate_document(document_id: str, payload: dict):
    rec=records.get(document_id)
    if not rec:
        raise HTTPException(404,"Document not found.")
    target=str(payload.get("target","en")).lower()
    source=str(payload.get("source","auto")).lower()
    if not target:
        raise HTTPException(400,"target language code is required.")
    translated=[]
    total=0
    from app.language import translate_local
    for chunk in rec.get("chunks",[]):
        original=chunk.get("text","")
        if not original.strip():
            continue
        total += len(original)
        if total > 200000:
            raise HTTPException(413,"Document translation is limited to 200,000 extracted characters.")
        detected=identify_language(original)
        source_code=detected["code"] if source=="auto" else source
        if source_code=="und":
            raise HTTPException(422,"Source language could not be identified; provide a source language code.")
        try:
            translated_text=translate_local(original,source_code,target)
        except RuntimeError as exc:
            raise HTTPException(409,str(exc))
        translated.append({"location":chunk["location"],"source_language":source_code,
            "target_language":target,"translated_text":translated_text,
            "source_method":chunk.get("method","unknown")})
    return {"document_id":document_id,"filename":rec["filename"],"translated_chunks":translated,
        "external_service_used":False,
        "notice":"Offline machine translation can contain errors. Retain the original source for verification."}


@app.post("/api/synopsis/expert")
def expert_synopsis(payload: dict):
    ids=payload.get("document_ids")
    if ids is not None and (not isinstance(ids,list) or any(x not in records for x in ids)):
        raise HTTPException(400,"document_ids must be a list of existing document IDs.")
    template_id=str(payload.get("template_id","professional"))
    try:
        template=get_template(template_id)
    except ValueError as exc:
        raise HTTPException(400,str(exc))
    structured=build_synopsis(ids,str(payload.get("title","Expert Document Synopsis")),template_id)
    try:
        from app.local_llm import generate_expert_synopsis
        return generate_expert_synopsis(structured["key_evidence"],template,payload.get("model"))
    except ValueError as exc:
        raise HTTPException(400,str(exc))
    except RuntimeError as exc:
        raise HTTPException(503,str(exc))
