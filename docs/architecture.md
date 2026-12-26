# SYNTRIX Architecture — Current Foundation

## Processing flow
1. Upload file streams in 1 MiB chunks to a local data directory while computing SHA-256.
2. Reject unsupported extensions and enforce a configurable 1 GiB per-file guard.
3. Detect duplicate content by SHA-256.
4. Extract native text from PDF, DOCX, XLSX, CSV and TXT.
5. Use local Tesseract for images and image-only PDF pages when configured.
6. Preserve document ID, filename, page/table/sheet location and extraction method.
7. Run heuristic classification, script-based language hints and candidate entity extraction.
8. Persist metadata, extracted chunks and candidate entities in SQLite.
9. Search retrieved evidence and return source-linked snippets.

## Persistence
- SQLite database: `data/syntrix.sqlite3`.
- Original source files: `data/<document-uuid>.<extension>`.
- Extracted content and metadata are persisted in SQLite.
- The data directory is ignored by Git and remains local.

## Integrity boundaries
- Extracted text is evidence, not a verified conclusion.
- Classification and entity extraction are heuristic candidates.
- Script detection is not full language identification or translation.
- The current synopsis endpoint is keyword retrieval, not semantic reasoning.
- Calculations, assumptions, estimates and extracted facts must be separate data types.
- Conflicting values must be shown with source references, not silently reconciled.
- External web research must require explicit user instruction.

## Next increments
- Resumable upload sessions and asynchronous job queue.
- OCR worker isolation and language-pack diagnostics.
- Layout-aware parsing and cell-level spreadsheet provenance.
- Full multilingual language identification and optional local translation.
- Improved entity linking and financial normalisation.
- Deterministic calculation service and reconciliation workflow.
- Evidence graph and conflict-review UI.
- Template-driven DOCX/PDF/XLSX publishing.
- Authentication, role-based access, encryption, audit trail and retention controls.

## Large-file caveat
Uploads are written to disk in chunks, avoiding one full-file byte buffer in the route. FastAPI/Starlette may spool multipart bodies before route execution. Uploads are not resumable, extraction remains synchronous, and actual limits depend on disk, RAM, file format and OCR workload. The 1 GiB guard is a configuration ceiling, not a performance guarantee.
