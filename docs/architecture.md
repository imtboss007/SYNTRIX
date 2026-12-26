# SYNTRIX Architecture — Foundation

## Processing flow
1. Upload files and calculate SHA-256.
2. Reject unsupported file extensions and deduplicate identical content.
3. Extract native text from PDF, DOCX, XLSX, CSV and TXT.
4. Use local Tesseract for image files and scanned PDF pages when configured.
5. Preserve source document ID, filename, page/table/sheet location and extraction method.
6. Search retrieved evidence and return source-linked snippets.
7. Report absence as "Not found in uploaded documents".

## Integrity boundaries
- Extracted text is evidence, not a verified conclusion.
- The current keyword-based synopsis endpoint is retrieval, not semantic reasoning.
- Calculations, assumptions, estimates and extracted facts must be separate data types in later versions.
- Conflicting values must be shown with their source references, not silently reconciled.
- External web research must require an explicit user instruction.

## Next architecture increments
- Persistent metadata database and file object store.
- Resumable/chunked uploads and asynchronous processing queue.
- OCR worker isolation and language-pack diagnostics.
- Layout-aware parsing and structured table/cell provenance.
- Multilingual language detection and optional local translation.
- Entity extraction, financial normalisation and deterministic calculation service.
- Evidence graph and conflict-resolution review UI.
- Template-driven DOCX/PDF/XLSX publishing.
- Authentication, role-based access, encryption and audit trail.

## Large-file design
Do not read multi-gigabyte uploads fully into RAM. Stream chunks to temporary storage, verify checksum, atomically finalise the file, and enqueue extraction. Apply configurable per-file, per-workspace and disk quotas. The current MVP endpoint is not yet a resumable upload implementation.
