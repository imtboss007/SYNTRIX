# SYNTRIX Architecture — Current Foundation

## Processing flow
1. Upload file streams in 1 MiB chunks to a local data directory while computing SHA-256.
2. Reject unsupported extensions and enforce a configurable 1 GiB per-file guard.
3. Detect duplicate content by SHA-256.
4. Extract native text from PDF, DOCX, XLSX, CSV and TXT.
5. Use local Tesseract for images and image-only PDF pages when configured.
6. Preserve document ID, filename, page/table/sheet location and extraction method.
7. Run heuristic classification, script-based language detection with optional Lingua confidence, and candidate entity extraction.
8. Persist metadata, extracted chunks, candidate entities and processing-job states in SQLite.
9. Search retrieved evidence and return source-linked snippets.
10. Run domain-specific evidence checklists and explicit-input financial calculations.
11. Publish DOCX/PDF using selectable report profiles and colour themes.

## Persistence
- SQLite database: `data/syntrix.sqlite3`.
- Original source files: `data/<document-uuid>.<extension>`.
- Extracted content and metadata are persisted in SQLite.
- The data directory is ignored by Git and remains local.

## Integrity boundaries
- Extracted text is evidence, not a verified conclusion.
- Classification and entity extraction are heuristic candidates.
- Unicode script detection is a fallback; optional Lingua improves language identification. Offline translation requires separately installed Argos language-pair models.
- The current synopsis endpoint is keyword retrieval, not semantic reasoning.
- Calculations, assumptions, estimates and extracted facts must be separate data types.
- Financial calculations must use explicit user inputs; no hidden principal, rate or period is inferred.
- Specialist agents are deterministic checklist modules and must not present themselves as licensed professional advice.
- Conflicting values must be shown with source references, not silently reconciled.
- External web research must require explicit user instruction.

## Implemented increments
- Resumable upload sessions with SHA-256 verification and 1 GiB configurable total workspace reservation.
- SQLite processing-job ledger with startup recovery of queued/interrupted work; workers still execute inside the API process.
- Optional Lingua language identification and Argos offline translation integration, including source-location-preserving document translation.
- Tamil, Kannada and Hindi domain vocabulary in the initial classifier fallback.
- Domain checklist modules for loan/banking, property, equity, legal and financial records.
- Optional loopback-only Ollama synopsis generation with source-coordinate validation; remote model endpoints are blocked by default.
- Explicit-input simple-interest, compound-interest and EMI calculators, plus transaction consideration, ownership percentage, equity value and gain/loss arithmetic.
- Selectable professional, loan, property, legal, equity and financial report profiles with template-specific evidence sections and theme colours.
- Configurable Unicode TTF font embedding in PDF reports.
- PDF and DOCX outputs with source references, category chart, specialist checklist results and selected theme.

## Remaining production hardening
- Dedicated isolated worker service and distributed queue for multi-process deployments.
- OCR worker isolation, language-pack diagnostics and high-volume memory/performance profiling.
- Layout-aware PDF/DOCX parsing and cell-level provenance for all spreadsheet/table formats.
- Evidence graph, stronger semantic conflict review and human approval workflow.
- Template-specific section composition, richer chart types and full multilingual font embedding.
- Authentication, role-based access, encryption at rest/in transit, audit trail and retention controls.
- Model-specific structured-output validation and larger-context orchestration for local expert synopsis generation.

## Large-file caveat
Uploads are written to disk in chunks, avoiding one full-file byte buffer in the route. FastAPI/Starlette may spool multipart bodies before route execution. Resumable uploads are available. Extraction runs as a persisted in-process job with startup recovery, not as a distributed worker service; an unclean shutdown during a job may require retry. Actual limits depend on disk, RAM, file format and OCR workload. The 1 GiB guard is a configuration ceiling, not a performance guarantee.
