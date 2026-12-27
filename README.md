# SYNTRIX
**From documents to decisions.**

SYNTRIX is a standalone document-intelligence application for Windows and Android. Its core workflow runs locally on the device: add documents, extract text, search evidence, organise a source-linked synopsis, run explicit-input financial calculations and export DOCX/PDF reports. You do not need to enter a server address, create an account or deploy a server to use the standalone clients.

## Standalone applications

The Windows EXE and Android APK package the same shared offline application. The UI, document parsers, deterministic synopsis rules, calculators and report generators are bundled into the clients. The app stores document files and extracted content in device application storage using IndexedDB.

### Windows
The Windows installer and portable executable open the bundled SYNTRIX workspace from the local application package, not a remote URL.

### Android
The Android APK embeds the same built application in an Android local asset origin. File selection uses the Android document picker. Generated reports can be saved to Downloads/SYNTRIX.

### Offline and privacy behaviour
- Core operation requires no server, login, API key or hosted AI service.
- Uploaded file bytes and extracted text remain in local application storage.
- No automatic document upload or remote analytics is configured.
- Optional OCR downloads the selected Tesseract language model and OCR runtime from the official project CDN when the user explicitly runs OCR. The first download requires internet; it may be cached for later offline use.
- Android internet permission is used only for optional OCR model/runtime downloads and user-requested external links; the app does not connect to a SYNTRIX backend.

## Supported intake and local processing

- PDF: local text extraction with page and line references, preserving positioned text cells where available. Bank statement debit/credit/balance schedules are reconstructed only when the PDF exposes a readable table header and column layout. Scanned PDFs can be rasterised page-by-page for OCR after the user installs a language pack.
- DOCX: local WordprocessingML text extraction with paragraph references.
- PPTX: local slide text extraction with slide references.
- XLSX/XLS/CSV: local cell/row extraction, retaining sheet and cell references where available.
- TXT/MD/JSON/XML/HTML/LOG: local text extraction.
- PNG/JPG/JPEG/WEBP/BMP/TIFF: stored locally; OCR is available after the language data is downloaded.
- Unicode script hints for common Indian and international scripts are heuristic hints, not certified language identification or translation.

## Evidence and synopsis integrity

SYNTRIX produces a deterministic evidence-organising draft. It preserves source wording and extraction locations, identifies date and currency candidates, and states when information is not found. Keyword matching is not semantic legal or financial reasoning. Candidate amounts and dates are not verified facts; differing figures need human review. No external research is performed. No hosted generative-AI model is called by the standalone app.

## Discipline-specific synopsis formats

SYNTRIX 1.0.4 adds separate formats for a short court filing synopsis and list of dates, a full legal evidence brief, property title and transaction review, loan and banking review, credit appraisal memorandum, financial reconciliation, equity and shareholding report, business/project report, academic research synopsis and professional evidence report. Each format has its own section plan, evidence selection rules, source register and limitations. Version 1.0.3 adds a source-grounded executive summary, evidence-level identifiers, a dated narrative sequence, cross-document amount comparison flags, a report contents page, improved typography, structured DOCX tables and paginated PDF output. Version 1.0.4 extracts positioned PDF text as separate lines and table cells, reconstructs bank transaction schedules only when source column headings and positions support them, removes repeated statement-page dumps from chronology, and renders report tables as labelled cards on mobile. The generated synopsis quotes extracted source material with document/location references; it does not present a legal opinion, credit decision, certified title opinion, audit or academic literature gap unless supported and verified by the responsible professional/researcher. Review `docs/synopsis-format-standards.md` for the design basis and consulted source guidance.

## Reports and calculations

- DOCX and PDF exports include a cover, executive summary, report contents, numbered sections, document/location/evidence-level citations, source registers, chronology, amount comparison flags and methodology notes. The DOCX uses running headers/footers and dynamic page numbers.
- Calculators cover simple and compound interest, EMI, transaction totals, shareholding percentage, equity value, gain/loss, property arithmetic, ROI and gross rental yield.
- Calculators use explicit user-entered inputs only. Results are arithmetic aids and do not verify legal, contractual, tax, valuation or investment inputs.

## Build from source

Prerequisites: Node.js 20+, npm, JDK 17 and Android SDK for Android builds.

Build the shared offline application:
```bash
cd client
npm install
npm run build
```

Windows:
```bash
cd desktop
npm install
npm run build:win
```

Android (after building the shared client):
```bash
mkdir -p android/app/src/main/assets/app
cp -R client/dist/. android/app/src/main/assets/app/
cd android
gradle assembleDebug
```

GitHub Actions builds the Windows installer, portable EXE and Android debug APK from the shared client. The Android workflow also runs instrumented Espresso-Web smoke tests on an API 35 Android emulator and captures an emulator launch screenshot. Debug APKs are for testing and are not Play Store release-signed. Windows binaries are not Authenticode-signed; SmartScreen may warn.

## Existing server backend

The repository's FastAPI/Docker backend remains available as a separate development/deployment path for advanced server workflows. It is not required by the standalone Windows or Android application and is not contacted by those clients.

## Known MVP limitations

- The local synopsis uses deterministic extraction and keyword matching, not generative AI or professional reasoning.
- OCR model/runtime downloads require internet the first time. Coverage depends on the Tesseract language pack selected; handwriting is not guaranteed.
- Offline translation is not included in this standalone build.
- Local storage is limited by device/browser quotas and available free space. The starter 1 GiB workspace limit is a guard, not a guarantee that every device can safely store or process a 1 GiB collection.
- PDF export uses standard built-in PDF fonts; complex scripts may not render correctly in PDF. DOCX is editable and preferable for multilingual post-formatting.
- There is no automatic cloud sync between separate PC and mobile devices. Each device has its own private library.
- Validate every extracted figure and synopsis before relying on it in legal, financial or business decisions.

## Integrity rules

- No fabricated facts, figures or source references.
- Missing information is labelled rather than guessed.
- Extracted candidates are not verified conclusions.
- Facts, calculations, estimates and assumptions remain distinguishable.
- Conflicting source values remain visible for human review.

## Licence

MIT for this project code. Third-party dependencies retain their own licences.
