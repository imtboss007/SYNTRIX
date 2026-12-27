# SYNTRIX professional report editorial and layout standard

Version: 1.0.3

## Editorial principles

1. Reader and purpose first. Every report identifies the intended audience, the requested scope and the selected discipline-specific format.
2. Executive summary last in the editorial process. It must be derived from the actual source set and report sections; it must not introduce facts absent from the body.
3. Narrative before data dump. Present a short source-grounded account, followed by chronological and thematic evidence schedules.
4. Preserve attribution. Every extracted proposition includes a document reference, extraction location and evidence-level identifier.
5. Separate evidence from inference. Source wording, calculations, estimates, assumptions, issue flags and professional conclusions remain distinct.
6. Compare; do not silently reconcile. Differing candidate amounts are shown with their source context. Similar labels are broad machine-generated categories, not proof that two amounts refer to the same obligation.
7. Make absence precise. “Not located in the extracted text” is not the same as “does not exist”.
8. Declare the boundary of review. An offline report only reviews uploaded files and extraction outputs; it does not certify authenticity, admissibility, legal effect, title, creditworthiness, audit accuracy or regulatory compliance.

## Narrative and traceability

Each source document is assigned a stable reference such as D01. Each extracted segment receives an evidence ID such as D01-E0001. Chronological event lines preserve source text and dates as written. Only unambiguous ISO and named-month dates are sorted as calendar dates; ambiguous numeric dates remain in their original form and are not used to claim a date range.

The executive summary includes source count, extracted segment count, identifiable date coverage, candidate amount count, comparison-flag count, selected source excerpts and unreadable/OCR-pending files. It uses conservative language and points readers to evidence references.

Cross-document comparisons only group candidate amounts with the same broad label and explicit currency, where different values occur in more than one source document. The output is a reconciliation flag. It must never declare a fraud, breach, contradiction, outstanding balance or correct figure.

## Report layout

### DOCX
- Professional cover block with product identity, report title, report type, intended audience, generation date and source/evidence counts.
- Executive summary and report contents.
- Numbered section headings.
- Repeating document header and confidentiality / working-draft footer.
- Dynamic page numbering.
- Readable evidence citations and shaded data tables.
- Review notes visually distinct from extracted content.
- Format guidance at the end.

### PDF
- Designed cover with report profile.
- Executive summary and scope.
- Separate contents page.
- Numbered section headings, repeatable page furniture, source-linked evidence panels and grid tables.
- Dynamic page numbers and a confidential working-draft footer.

## Content safeguards

- Machine labels are hints, not factual classifications.
- A date and amount candidate must retain its source context.
- Numeric values with different dates, stages, currencies or definitions must not be aggregated without explicit inputs and user review.
- No automatic legal theory, credit rating, title opinion, valuation, tax treatment, research gap, recommendation or conclusion is generated.
- Court, university, regulator, lender, client and employer prescribed formats override this general design standard.

## Quality checks

Automated checks cover:
- Discipline-specific template presence.
- Chronological event citations at evidence-segment level.
- Cross-document variation flags without contradiction claims.
- Executive-summary grounding and explicit scope.
- Property-title and credit-appraisal safeguards.
- Research-methodology and literature-gap missing-data behaviour.
- HTML escaping of untrusted document text.
- DOCX/PDF blob generation.
