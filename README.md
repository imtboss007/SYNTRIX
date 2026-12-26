# SYNTRIX
**Universal Intelligence & Synopsis Platform** — *From documents to decisions.*

SYNTRIX is a local-first, evidence-oriented document intelligence and synopsis platform.

## Current foundation
- Multi-file intake for PDF, DOCX, XLSX, CSV, TXT and common image formats.
- Direct multi-file intake plus resumable chunk-upload sessions with SHA-256 integrity checks and duplicate detection.
- Background document extraction scheduled after resumable upload completion (in-process FastAPI background task).
- SQLite metadata and extracted-text persistence across application restarts.
- Native PDF, DOCX, XLSX and text extraction.
- Optional local Tesseract OCR for images and scanned PDF pages.
- Heuristic document classification (loan/banking, property, equity, legal, financial, identity, general).
- Script-based language hints and candidate extraction for dates, currency amounts, emails and phone-like strings.
- Table extraction endpoints with sheet/table location context; spreadsheet extraction retains cell-coordinate markers.
- Source-aware evidence retrieval and exact-text search.
- No external AI API, cloud upload, telemetry or web verification.

## Run locally
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```
Open http://127.0.0.1:8000

## Optional OCR
Install Python dependencies with `pip install -r requirements-ocr.txt`, then install the Tesseract system binary and required language data. Example language codes: `eng`, `hin`, `tam`, `kan`. Upload accepts `ocr_languages`, e.g. `eng+hin`.

## API
- `GET /api/health`
- `POST /api/upload` (multipart files; optional ocr_languages)
- `POST /api/uploads/init`, `PUT /api/uploads/{session_id}/chunks/{index}`, `POST /api/uploads/{session_id}/complete`, `GET /api/uploads/{session_id}`
- `GET /api/documents/{id}/tables`
- `GET /api/documents`
- `GET /api/documents/{id}`
- `GET /api/documents/{id}/analysis`
- `GET /api/analytics/overview`
- `GET /api/search?q=...`
- `POST /api/synopsis` with `{"question":"..." }` (evidence retrieval)
- `POST /api/synopsis/structured` (source register, evidence excerpts, figure/date candidates and repeated-value review)
- `POST /api/reports/synopsis.docx` (professionally formatted, editable DOCX export)
- `POST /api/reports/synopsis.pdf` (paginated PDF export with source tables and category chart)
- `POST /api/analysis/financial-reconciliation` (currency-aware INR amount normalization and evidence-linked potential conflict review)

## Limitations
This remains an early MVP. The 1 GiB per-file guard is not a guarantee that any machine can process a 1 GiB document quickly or successfully. Upload chunks are written to disk, but the resumable upload path is implemented, while the legacy multipart endpoint remains synchronous. Background processing currently uses in-process FastAPI tasks, not a durable distributed queue; a process crash can interrupt active processing. Full multilingual language identification and translation are not yet implemented. OCR requires locally installed Tesseract language packs. Script-based language hints are not full language identification. Entity extraction uses conservative regular expressions and can produce false positives or miss values. Classification is heuristic, not an expert decision. The synopsis engine is deterministic and evidence-organising, not generative expert judgement. It produces a structured evidence synopsis and editable DOCX report, but does not make professional legal, financial or valuation conclusions. Repeated amounts/dates are review candidates, not confirmed contradictions. Financial reconciliation expands INR lakh/crore values to rupees and flags differing values under heuristic labels for human review; it does not convert foreign currencies or calculate interest/EMI without complete verified inputs. Report formatting now includes first DOCX and PDF templates; advanced template selection, page-layout QA across large reports, richer charts and multilingual typography remain future work.

## Integrity principles
- No fabricated facts, figures or references.
- Missing information is explicitly labelled.
- Extracted candidates are not verified conclusions.
- Keep extracted facts separate from calculations, estimates and assumptions.
- Conflicting values must remain visible with their source references.
- External verification is opt-in only.

## Licence
MIT for this project code. Third-party dependencies retain their own licences.
