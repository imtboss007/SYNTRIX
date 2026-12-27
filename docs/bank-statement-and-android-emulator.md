# SYNTRIX bank-statement extraction and Android verification standard

Version: 1.0.4

## PDF layout extraction

PDF text is no longer collapsed into one text block per page. Text items are grouped into visual lines by baseline, sorted by horizontal position, and split into separate cells where the horizontal gap indicates a column boundary. Every line retains its page and line location; column cells are retained as supplemental structure.

A legacy PDF record created by a previous extractor version is re-extracted locally at next start when its original file is retained in application storage and is no larger than 100 MB. Larger or unavailable originals are not silently altered; the file should be re-imported to gain the new layout extraction.

## Bank statement schedule

The loan/banking and financial report templates can reconstruct candidate transaction rows when the PDF exposes a table header identifying date, description/narration, debit/withdrawal and credit/deposit columns. Balance and cheque/reference columns are retained when detected.

- Each row keeps its source document, page/line and evidence identifier.
- Values are copied from their detected source columns.
- The app does not decide a debit/credit direction from a number's sign or position if the column mapping cannot be supported.
- Continuation lines may be joined to the prior narration, but footer and page-number text is excluded.
- If the header/columns are not sufficiently readable, the report explicitly says that a schedule could not be reconstructed and recommends inspecting the original or running OCR.
- Rows are capped at 1,000 for preview/export safety; large statements should be processed by date ranges or statement files.

## Chronology integrity

The chronology uses a local excerpt around each identified date rather than duplicating an entire page's text beside every date. Bank transaction dates are displayed in the bank transaction schedule and excluded from the general case/event chronology to avoid a misleading repeated page narrative.

## Android emulator smoke tests

The Android build runs instrumented Espresso-Web tests against the actual bundled WebView on an API 35 emulator. Tests verify:
- the local offline workspace loads in the WebView;
- the SYNTRIX brand and overview content are present;
- the Synopsis Studio navigation opens;
- the synopsis template control is available.

The workflow captures a screenshot of the emulator launch screen and uploads it together with Android test results. Emulator smoke tests prove startup/navigation integration; they do not replace manual testing on physical phones or validate every generated report against a real bank statement.

## Responsive report preview

On narrow screens, HTML report tables become labelled row cards to keep field names visible and avoid compressing many columns into tiny text. DOCX and PDF exports retain conventional report tables.

## Quality checks

- PDF visual-line grouping keeps horizontal order and column cells.
- Bank-statement columns are mapped only from the extracted source header.
- Transaction candidate rows retain the exact source locator and are not inserted into the general event chronology.
- Page-footer dates are excluded from the chronology.
- Android instrumented tests exercise the installed client on an emulator.
