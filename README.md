# SYNTRIX
**Universal Intelligence & Synopsis Platform** — *From documents to decisions.*

SYNTRIX is a local-first, evidence-oriented document intelligence and synopsis platform.

## MVP foundation
- Multi-file intake for PDF, DOCX, XLSX, CSV, TXT and common image formats.
- Native PDF text extraction, DOCX paragraphs/tables and XLSX worksheets.
- Optional local Tesseract OCR for images and scanned PDF pages.
- Source-aware evidence retrieval and exact-text search.
- Duplicate detection using SHA-256.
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
Install Python dependencies with `pip install -r requirements-ocr.txt`, then install the Tesseract system binary and required language data. Example language codes: `eng`, `hin`, `tam`, `kan`. The upload endpoint accepts `ocr_languages`, e.g. `eng+hin`.

## Limitations
This is an early executable foundation, not a production-ready 1 GB ingestion service. Resumable uploads, persistent database-backed jobs, scalable storage, OCR worker isolation, authentication, encryption, advanced multilingual semantic analysis, financial reconciliation and polished DOCX/PDF publishing remain future work. OCR requires locally installed Tesseract language packs. The synopsis endpoint retrieves evidence; it does not make professional legal, financial or valuation conclusions.

## Principles
- No fabricated facts, figures or references.
- Missing information is explicitly labelled.
- Keep extracted evidence separate from calculations, estimates and assumptions.
- External verification is opt-in only.
- Review third-party dependency licences before redistribution.

## Licence
MIT for this project code. Third-party dependencies retain their own licences.
