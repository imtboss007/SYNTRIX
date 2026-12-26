# SYNTRIX
**Universal Intelligence & Synopsis Platform** — *From documents to decisions.*

SYNTRIX is a server-hosted, evidence-oriented document intelligence and synopsis platform. End users open it in an ordinary browser from Windows, macOS, Linux, tablets or phones; OCR, language detection, extraction, report generation and optional local AI run on the central server. End-user devices do not need Python, Tesseract, language packs, Ollama or any SYNTRIX software installation.

## Current foundation
- Multi-file intake for PDF, DOCX, PPTX, XLSX, CSV, TXT and common image formats.
- Direct multi-file intake plus resumable chunk-upload sessions with SHA-256 integrity checks and duplicate detection.
- Background document extraction scheduled after resumable upload completion (in-process FastAPI background task).
- SQLite metadata, extracted-text persistence and a recoverable processing-job ledger across application restarts.
- Configurable 1 GiB total workspace reservation by default (`SYNTRIX_MAX_WORKSPACE_BYTES`); per-file limit is configurable with `SYNTRIX_MAX_FILE_BYTES`.
- Native PDF, DOCX, XLSX and text extraction.
- Optional local Tesseract OCR for images and scanned PDF pages.
- Heuristic document classification (loan/banking, property, equity, legal, financial, identity, general).
- Unicode-script language identification with optional Lingua language confidence for supported languages.
- Optional Argos Translate integration; server deployment attempts to provision configured offline language pairs, and no hosted API is used.
- Candidate extraction for dates, currency amounts, emails and phone-like strings.
- Table extraction endpoints with sheet/table location context; spreadsheet extraction retains cell-coordinate markers.
- Source-aware evidence retrieval and exact-text search.
- Domain specialist checklists for loan/banking, property, equity, legal and financial documents.
- Explicit-input simple-interest, compound-interest and EMI calculations with amortisation schedule output, plus sale/purchase consideration, equity ownership percentage, share value, gain/loss, property value, ROI and rental yield arithmetic.
- Six report template profiles with distinct section plans and theme colours.
- No external AI API, cloud upload, telemetry or web verification.

## Server installation (recommended)

**Install once on the server; users access SYNTRIX through a browser.** The server installer builds a container image and provisions the OCR engine, Debian's `tesseract-ocr-all` metapackage (all Tesseract-supported language and script packs), Noto multilingual/CJK fonts, offline language-processing packages, configured Argos translation pairs, a private Ollama model service, persistent storage and an authenticated Caddy web gateway. Ollama and the API are not published directly to the internet.

Requirements for the server:
- A Linux server or Windows machine running Docker Desktop/Engine with Docker Compose v2.
- Recommended starting point: 8 CPU cores, 16 GB RAM and 100 GB free SSD because all OCR language packs and a local model are downloaded; 32 GB RAM is preferable for larger documents and local AI. Model inference is CPU-capable but faster with a supported GPU.
- A public DNS name pointing to the server and inbound ports 80/443 for automatic HTTPS. For a private LAN test, localhost works without public TLS.

Linux:
```bash
git clone https://github.com/imtboss007/SYNTRIX.git
cd SYNTRIX
bash scripts/install_server.sh
```

Windows PowerShell (after installing Docker Desktop):
```powershell
git clone https://github.com/imtboss007/SYNTRIX.git
cd SYNTRIX
.\scripts\install_server.ps1
```

The installer creates a random administrator password and prints it once; save it securely. It then builds the API image, starts Ollama, downloads the default Qwen 2.5 3B model, and starts the authenticated gateway. Set `SYNTRIX_DOMAIN` in `.env` to your DNS hostname before starting the gateway if you want Caddy to obtain a trusted HTTPS certificate. Keep `.env` private and back up the Docker volumes `syntrix_data` and `syntrix_models`.

The deployment is server-managed: end-user devices need only a current browser and network access. Server-side language coverage is limited to the installed OCR packs; optional translation still needs the relevant Argos language-pair model. The 1 GiB workspace default is a configurable starting quota, not a promise that every 1 GiB file can be processed on any server. Size CPU, memory and disk for the real workload.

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

Copy `.env.example` into your local environment configuration and set the variables in your shell/service manager. The defaults reserve up to 1 GiB total workspace storage. PDF Unicode fonts and Tesseract language data are optional host-level assets.

## Optional local expert model

SYNTRIX can use a locally running Ollama model for a narrative expert-style synopsis without sending documents to a hosted API. The repository includes `docker-compose.ollama.yml` and setup scripts (`scripts/setup_local_ollama.sh` or `scripts/setup_local_ollama.ps1`) to start a loopback-only Ollama container and pull the default Qwen model. Install Ollama on the same machine, pull a model such as qwen2.5:7b, and set SYNTRIX_OLLAMA_MODEL if you choose a different model. The model must support JSON-style output for the structured synopsis route. Use the Generate expert synopsis (local AI) action in Synopsis Studio or call POST /api/synopsis/expert.

The prompt requires evidence-only claims, separate facts/calculations/assumptions, and source references. SYNTRIX checks returned citation coordinates against extracted evidence, but this is not a guarantee that the model's interpretation is correct. Human review remains required. If Ollama is not running, deterministic evidence synopsis and exports remain available.

## Optional multilingual tooling

Install the optional language packages with `pip install -r requirements-language.txt` from the `backend` directory (or `pip install -r backend/requirements-language.txt` from the repository root). Lingua improves offline language identification. Argos Translate runs offline only when the required source/target language-pair models are available. The server installer attempts to download configured pairs; unavailable pairs are skipped and logged. Model packages are not bundled with the source repository. The core application remains usable without these optional packages.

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
- `POST /api/synopsis/expert` (optional local Ollama synopsis with source-reference validation)
- `POST /api/reports/synopsis.docx` (professionally formatted, editable DOCX export)
- `POST /api/reports/synopsis.pdf` (paginated PDF export with source tables and category chart)
- `POST /api/analysis/financial-reconciliation` (currency-aware INR amount normalization and evidence-linked potential conflict review)
- `POST /api/analysis/specialists` (domain checklist evidence review)
- `POST /api/analysis/calculate` (interest, EMI, transaction consideration, equity ownership/value, gain/loss, property value, ROI and rental yield using explicit inputs)
- `GET /api/templates`
- `POST /api/languages/detect`
- `POST /api/languages/translate` (optional local Argos models only)
- `POST /api/documents/{id}/translate` (translate extracted document chunks while retaining source locations)
- `GET /api/jobs/{document_id}`

## Limitations
This remains an early MVP. The server installer and container configuration are committed, but the server has not been provisioned or deployed by this repository change. Production hosting still requires an operator-controlled server, DNS and firewall configuration. The 1 GiB per-file guard is not a guarantee that any machine can process a 1 GiB document quickly or successfully. Upload chunks are written to disk, but the resumable upload path is implemented, while the legacy multipart endpoint remains synchronous. Processing job state is persisted in SQLite and queued/interrupted work is retried on application startup. Execution still uses in-process tasks/threads, not a distributed worker service; a crash during a job may restart that document's extraction from the beginning. Language coverage depends on installed OCR language packs and optional Lingua/Argos packages. Offline translation requires a separately installed language-pair model; no model is bundled. Script-based fallback detection is not full language identification. Entity extraction uses conservative regular expressions and can produce false positives or miss values. Classification is heuristic, not an expert decision. The default structured synopsis is deterministic and evidence-organising. Optional local Ollama can produce a narrative expert-style draft, but model output is not a professional opinion and remains subject to human review. Domain specialists are transparent pattern-based checklists, not qualified professional reviews. Financial calculators use only explicitly supplied inputs and do not validate whether those inputs are legally or contractually correct. It produces a structured evidence synopsis and editable DOCX report, but does not make professional legal, financial or valuation conclusions. Repeated amounts/dates are review candidates, not confirmed contradictions. Financial reconciliation expands INR lakh/crore values to rupees and flags differing values under heuristic labels for human review; it does not convert foreign currencies or calculate interest/EMI without complete verified inputs. Report formatting now includes first DOCX and PDF templates; user-editable template designer, page-layout QA across very large reports and richer chart types remain future work. PDF supports configurable Unicode TTF embedding via `SYNTRIX_FONT_PATH` and optional `SYNTRIX_FONT_BOLD_PATH`; install a suitable Noto font for the scripts you need.

## Integrity principles
- No fabricated facts, figures or references.
- Missing information is explicitly labelled.
- Extracted candidates are not verified conclusions.
- Keep extracted facts separate from calculations, estimates and assumptions.
- Conflicting values must remain visible with their source references.
- External verification is opt-in only.

## Licence
MIT for this project code. Third-party dependencies retain their own licences.
