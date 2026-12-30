import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow,
  TableCell, WidthType, AlignmentType, Header, Footer, PageNumber, PageBreak
} from "docx";
import { jsPDF } from "jspdf";

const DATE_RE = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{2,4})\b/gi;
const MONEY_RE = /(?:₹|rs\.?\s?|inr\s?|\$\s?|usd\s?|€\s?|eur\s?|£\s?|gbp\s?)[\d,]+(?:\.\d{1,2})?|\b[\d,]+(?:\.\d{1,2})?\s*(?:rupees?|inr|usd|dollars?|euros?|gbp)\b/gi;

export const SYNOPSIS_TEMPLATES = [
  { id:"professional", label:"Professional Evidence Report", audience:"Management, client or decision-maker", description:"Executive overview, scope, findings, chronology, figures, issues, gaps and source register." },
  { id:"court_synopsis", label:"Court Filing Synopsis & List of Dates", audience:"Counsel and court filing preparation", description:"Concise case narrative, parties, procedural history, list of dates, issues, grounds and relief references." },
  { id:"legal_case", label:"Legal Case Analysis & Evidence Brief", audience:"Lawyer, client or litigation team", description:"Case background, party positions, procedural timeline, evidence map, issues, reliefs and missing proof." },
  { id:"property", label:"Property Title & Transaction Review", audience:"Buyer, owner, lender or property counsel", description:"Property schedule, submitted title documents, ownership chronology, payments, encumbrance records and due-diligence gaps." },
  { id:"loan_banking", label:"Loan & Banking Review", audience:"Borrower, lender, counsel or finance reviewer", description:"Facility, sanction, disbursement, contractual terms, repayment trail, account figures, security and notices." },
  { id:"credit_appraisal", label:"Credit Appraisal Memorandum", audience:"Credit analyst and approval committee", description:"Borrower, facility purpose, financial capacity, repayment, security, risk factors and appraisal gaps." },
  { id:"financial", label:"Financial Review & Reconciliation", audience:"Finance team, auditor or decision-maker", description:"Income, costs, assets, liabilities, cash flows, figures, candidate variances and reconciliation schedule." },
  { id:"equity", label:"Equity & Shareholding Report", audience:"Company, investor, shareholder or counsel", description:"Entity, capital, ownership records, allotments, transfers, valuation references and ownership gaps." },
  { id:"business", label:"Business & Project Report", audience:"Leadership, client or project sponsor", description:"Purpose, context, operating facts, performance evidence, risks, decision points and implementation gaps." },
  { id:"research", label:"Academic Research Synopsis", audience:"Research scholar, supervisor or review committee", description:"Background, research problem, literature gap, objectives, questions, methodology, scope and work plan." }
];

const TEMPLATE_META = Object.fromEntries(SYNOPSIS_TEMPLATES.map(item => [item.id,item]));
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const unique = items => [...new Map(items.map(item => [
  [item.sourceId || item.citation, item.location || "", item.text || ""].join("|"), item
])).values()];

function flattenDocuments(documents) {
  const output = [];
  documents.forEach((doc, docIndex) => {
    (doc.segments || []).forEach((segment, index) => {
      output.push({
        text: String(segment.text || "").trim(),
        source: doc.name,
        sourceId: doc.id,
        sourceNumber: docIndex + 1,
        sourceRef: "D" + String(docIndex + 1).padStart(2,"0"),
        citation: "D" + String(docIndex + 1).padStart(2,"0") + "-E" + String(index + 1).padStart(4,"0"),
        location: segment.location || ("Extracted segment " + (index + 1)),
        layoutCells: Array.isArray(segment.cells) ? segment.cells.map(value=>String(value??"").trim()) : [],
        layoutCellXs: Array.isArray(segment.cellXs) ? segment.cellXs.map(value=>Number(value)) : [],
        category: doc.category || "general",
        segmentIndex: index
      });
    });
  });
  return output.filter(item => item.text);
}

function regexMatches(pattern, text) {
  const flags = pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g";
  const matcher = new RegExp(pattern.source, flags);
  return [...String(text || "").matchAll(matcher)].map(match => match[0]);
}
function parseUnambiguousDate(value) {
  const iso = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return new Date(Number(iso[1]),Number(iso[2])-1,Number(iso[3])).getTime();
  const named = String(value).match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i);
  if (named) {
    const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
    const month = months.findIndex(m => named[2].toLowerCase().startsWith(m));
    if (month >= 0) return new Date(Number(named[3]),month,Number(named[1])).getTime();
  }
  return null;
}
function extractDateContext(text,value) {
  const source=String(text||"");
  const index=source.toLowerCase().indexOf(String(value||"").toLowerCase());
  if(index<0) return source.slice(0,240);
  const start=Math.max(0,index-90);
  const end=Math.min(source.length,index+String(value).length+150);
  return (start>0?"…":"")+source.slice(start,end).trim()+(end<source.length?"…":"");
}
function dateCandidates(segments) {
  const output = [];
  for (const segment of segments) {
    if (/statement generated|page\s+\d+\s+of\s+\d+/i.test(segment.text)) continue;
    for (const value of regexMatches(DATE_RE,segment.text)) {
      output.push({
        date:value, parsed:parseUnambiguousDate(value),
        text:extractDateContext(segment.text,value), source:segment.source, sourceId:segment.sourceId,
        sourceRef:segment.sourceRef, sourceNumber:segment.sourceNumber,
        segmentIndex:segment.segmentIndex, location:segment.location, citation:segment.citation
      });
    }
  }
  const seen = unique(output);
  return seen.sort((a,b) => a.parsed !== null && b.parsed !== null ? a.parsed-b.parsed : a.sourceNumber-b.sourceNumber || a.segmentIndex-b.segmentIndex);
}
function amountLabel(context) {
  const text = context.toLowerCase();
  const rules = [
    ["Outstanding / balance",/outstanding|balance payable|balance amount|dues|arrears|overdue/],
    ["Principal / loan amount",/principal|loan amount|facility amount|sanctioned amount|disbursed amount/],
    ["Interest / charges",/interest|penal|late fee|processing fee|charges/],
    ["EMI / instalment",/\bemi\b|instalment|installment|monthly payment|repayment/],
    ["Sale / purchase consideration",/sale consideration|purchase consideration|sale price|purchase price|consideration/],
    ["Property valuation",/valuation|market value|guideline value|circle rate/],
    ["Rent / lease",/\brent\b|lease amount|rental/],
    ["Share capital / equity",/share capital|equity capital|face value|share price|valuation per share/],
    ["Revenue / income",/revenue|turnover|income|sales/],
    ["Assets",/\bassets?\b|receivables|inventory/],
    ["Liabilities / debt",/liabilit|debt|payable|borrowings/],
    ["Expenses / costs",/expense|cost|expenditure/],
    ["Tax / statutory payment",/\bgst\b|\btax\b|stamp duty|registration fee/]
  ];
  return rules.find(([,pattern]) => pattern.test(text))?.[0] || "Other amount";
}
function amountCandidates(segments) {
  const output = [];
  for (const segment of segments) {
    for (const value of regexMatches(MONEY_RE,segment.text)) {
      output.push({
        value, label:amountLabel(segment.text), text:segment.text,
        source:segment.source, sourceId:segment.sourceId, sourceRef:segment.sourceRef,
        sourceNumber:segment.sourceNumber, segmentIndex:segment.segmentIndex,
        location:segment.location, citation:segment.citation
      });
    }
  }
  const seen = new Map();
  for (const item of output) seen.set([item.value,item.label,item.source,item.location].join("|"),item);
  return [...seen.values()];
}
function pick(segments, patterns, limit = 12) {
  const compiled = patterns.map(pattern => new RegExp(pattern,"i"));
  return unique(segments.filter(item => compiled.some(pattern => pattern.test(item.text))).map(item => ({
    ...item, text:item.text
  }))).slice(0,limit);
}
function statementHeaderMap(cells,text,cellXs=[]) {
  const values=(cells||[]).map(value=>String(value||"").toLowerCase().replace(/\s+/g," ").trim());
  const find=pattern=>values.findIndex(value=>pattern.test(value));
  let map={
    date:find(/^date$|transaction date/),
    description:find(/description|narration|particulars/),
    reference:find(/chq|cheque|ref(?:erence)?\.?\s*no|instrument/),
    debit:find(/\b(?:withdrawal|debit|dr\.?)\b/),
    credit:find(/\b(?:deposit|credit|cr\.?)\b/),
    balance:find(/balance/)
  };
  const raw=String(text||"").toLowerCase();
  const looksLikeHeader=/\bdate\b/.test(raw) && /(description|narration|particulars)/.test(raw) &&
    /(withdrawal|debit)/.test(raw) && /(deposit|credit)/.test(raw);
  if(!looksLikeHeader) return null;
  if(map.date<0 || map.description<0 || (map.debit<0 && map.credit<0)) {
    map={date:0,description:1,reference:2,debit:3,credit:4,balance:5};
  }
  map.positions={};
  for(const key of ["date","description","reference","debit","credit","balance"]){
    const index=map[key];
    if(index>=0 && index<cellXs.length) map.positions[key]=cellXs[index];
  }
  return map;
}
function cellAt(cells,index) {
  return index>=0 && index<cells.length ? String(cells[index]??"").trim() : "";
}
function statementCell(segment,header,column) {
  const target=header.positions?.[column];
  const xs=segment.layoutCellXs||[];
  const cells=segment.layoutCells||[];
  if(Number.isFinite(target) && xs.length===cells.length && xs.length){
    let nearest=-1, distance=Infinity;
    xs.forEach((x,index)=>{
      const delta=Math.abs(Number(x)-target);
      if(delta<distance){distance=delta;nearest=index;}
    });
    if(nearest>=0 && distance<=45) return cellAt(cells,nearest);
    return "";
  }
  return cellAt(cells,header[column]);
}
function firstDate(value) {
  const found=regexMatches(DATE_RE,String(value||""));
  return found[0] || "";
}
function looksLikeNumericAmount(value) {
  return /(?:^|\s)(?:₹|rs\.?\s*)?\d[\d,]*(?:\.\d{2})?(?:\s|$)/i.test(String(value||"").trim());
}
function buildBankStatementRows(segments) {
  const output=[];
  const byDocument=new Map();
  for(const segment of segments) {
    if(!segment.layoutCells || segment.layoutCells.length<2) continue;
    if(!byDocument.has(segment.sourceId)) byDocument.set(segment.sourceId,[]);
    byDocument.get(segment.sourceId).push(segment);
  }
  for(const rows of byDocument.values()) {
    let header=null;
    let current=null;
    const flush=()=>{if(current && (current.debit || current.credit || current.balance)) output.push(current);current=null;};
    for(const segment of rows) {
      const headerCandidate=statementHeaderMap(segment.layoutCells,segment.text,segment.layoutCellXs);
      if(headerCandidate){flush();header=headerCandidate;continue;}
      if(!header) continue;
      if(/statement generated|page\s+\d+\s+of\s+\d+|opening balance|closing balance|total debit|total credit/i.test(segment.text)){
        flush();
        continue;
      }
      const cells=segment.layoutCells;
      const date=firstDate(statementCell(segment,header,"date")) || firstDate(segment.text);
      const description=statementCell(segment,header,"description");
      const reference=statementCell(segment,header,"reference");
      const debit=statementCell(segment,header,"debit");
      const credit=statementCell(segment,header,"credit");
      const balance=statementCell(segment,header,"balance");
      const isDataRow=Boolean(date) && (
        Boolean(description || reference) ||
        looksLikeNumericAmount(debit) || looksLikeNumericAmount(credit) || looksLikeNumericAmount(balance)
      );
      if(isDataRow) {
        flush();
        current={
          date,
          description:[description,reference && "Ref: "+reference].filter(Boolean).join(" · "),
          debit,credit,balance,
          source:segment.source,
          sourceRef:segment.sourceRef,
          location:segment.location,
          citation:segment.citation
        };
      } else if(current) {
        const continuation=cells.filter(Boolean).join(" · ");
        const isFooter=/statement generated|page\s+\d+\s+of\s+\d+|opening balance|closing balance|total debit|total credit/i.test(continuation);
        if(continuation && !isFooter && !firstDate(continuation)) current.description=(current.description+" "+continuation).trim();
        else if(isFooter) flush();
      }
    }
    flush();
  }
  return output.slice(0,1000);
}
function bankStatementSection(rows) {
  if(!rows.length) return section("Bank statement transaction schedule",{
    paragraphs:["No transaction table could be confidently reconstructed from the extracted PDF layout. The source file may use a scanned image, unusual column layout or unsupported statement format. Review the original PDF and run OCR or re-import after checking the source."],
    note:"SYNTRIX will not guess debit, credit or balance columns when the PDF does not expose a usable table header and cell layout."
  });
  const tableRows=rows.map(row=>[
    row.date,
    row.description || "Description not extracted",
    row.debit || "—",
    row.credit || "—",
    row.balance || "—",
    row.sourceRef+" · "+row.source+" · "+row.location+" ["+row.citation+"]"
  ]);
  return section("Bank statement transaction schedule",{
    intro:rows.length+" transaction row candidate(s) were reconstructed from the PDF's positioned text cells. Column meanings are copied from the source header where detected; they have not been independently bank-verified.",
    table:{
      headers:["Date","Description / reference","Withdrawal (Dr.)","Deposit (Cr.)","Balance","Source locator"],
      rows:tableRows
    },
    note:"These are extracted candidate rows, not a certified bank ledger. Verify opening/closing balances, reversals, running balance and every debit/credit against the original bank statement."
  });
}

function parseAmountValue(value) {
  const numeric = String(value || "").replace(/,/g,"").match(/\d+(?:\.\d+)?/);
  if (!numeric) return null;
  const amount = Number(numeric[0]);
  return Number.isFinite(amount) ? amount : null;
}
function currencyCode(value) {
  const text = String(value || "").toLowerCase();
  if (text.includes("₹") || /\brs\.?|\binr\b/.test(text)) return "INR";
  if (text.includes("$") || /\busd\b|dollars?/.test(text)) return "USD";
  if (text.includes("€") || /\beur\b|euros?/.test(text)) return "EUR";
  if (text.includes("£") || /\bgbp\b/.test(text)) return "GBP";
  return "Unspecified";
}
function buildCrossDocumentComparisons(amounts) {
  const groups = new Map();
  for (const item of amounts) {
    const currency = currencyCode(item.value);
    if (item.label === "Other amount" || currency === "Unspecified") continue;
    const key = item.label + "|" + currency;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({...item,currency,numericValue:parseAmountValue(item.value)});
  }
  const comparisons = [];
  for (const items of groups.values()) {
    const distinctSources = new Set(items.map(item => item.sourceId || item.source));
    const distinctValues = new Set(items.map(item => item.numericValue).filter(value => value !== null));
    if (distinctSources.size < 2 || distinctValues.size < 2) continue;
    comparisons.push({
      label:items[0].label,
      currency:items[0].currency,
      values:items.map(item => ({
        value:item.value,source:item.source,sourceId:item.sourceId,
        location:item.location,citation:item.citation,text:item.text
      })),
      note:"Different candidate values appear in separate source records. This is a comparison flag, not proof of a contradiction. Check transaction stage, date, account, currency, gross/net basis and whether the figures refer to the same obligation."
    });
  }
  return comparisons.sort((a,b)=>a.label.localeCompare(b.label));
}
function buildNarrativeSection(ctx) {
  const transactionCitations=new Set((ctx.bankTransactions||[]).map(item=>item.citation));
  const materialDates=ctx.dates.filter(item=>!transactionCitations.has(item.citation));
  const ordered = materialDates.filter(item => item.parsed !== null);
  const ambiguous = materialDates.filter(item => item.parsed === null);
  const entries = [...ordered,...ambiguous].slice(0,30).map(item => ({
    ...item,text:"Date recorded: " + item.date + ". " + item.text
  }));
  const uniqueDocuments = new Set(entries.map(item => item.source)).size;
  const first = ordered[0], last = ordered[ordered.length-1];
  const paragraphs = [
    "This narrative is assembled from dated and otherwise relevant extracts in the uploaded records. Source wording is preserved rather than paraphrased into an unverified conclusion.",
    entries.length
      ? (ordered.length
        ? "The earliest unambiguously interpretable date located is " + first.date + " in " + first.source + "; the latest is " + last.date + " in " + last.source + ". " + entries.length + " event/date extracts from " + uniqueDocuments + " document(s) are set out below."
        : entries.length + " date references were located, but their formats are ambiguous or cannot safely be ordered.")
      : (ctx.bankTransactions?.length
        ? "Statement transaction dates are organised in the separate transaction schedule. No additional dated narrative event was identified outside those rows."
        : "No date references were identified. Selected evidence extracts are shown in source order; no chronology has been inferred.")
  ];
  return section("Evidence-led narrative and chronology",{
    intro:"A source-grounded account for readers who need to understand what the submitted records say, in what sequence and where each statement appears.",
    paragraphs,
    items:entries.length ? entries : (ctx.bankTransactions?.length ? [] : ctx.selected.filter(item=>!transactionCitations.has(item.citation)).slice(0,18)),
    note:"Chronological proximity does not establish causation. Dates are preserved as written; ambiguous formats are not converted. Check every extract against its original page or record."
  });
}
function buildComparisonSection(comparisons) {
  if (!comparisons.length) return section("Cross-document comparison and reconciliation flags",{
    paragraphs:["No cross-document amount variation met the comparison rule used in this draft. This does not establish that all records reconcile or that their figures are correct."]
  });
  const items = comparisons.map(group=>({
    source:"Multiple source documents",
    sourceId:group.values.map(value=>value.sourceId).join(","),
    location:group.values.map(value=>value.source+" · "+value.location).join("; "),
    citation:group.values.map(value=>value.citation).join(", "),
    text:group.label+" ("+group.currency+"): "+group.values.map(value=>value.value+" in "+value.source+" ["+value.citation+"]").join("; ")+". "+group.note
  }));
  return section("Cross-document comparison and reconciliation flags",{
    intro:"This schedule highlights candidate values with a shared broad label and currency that differ across uploaded documents. It does not decide which value is correct.",
    items,
    note:"Do not net, average, select or replace any value automatically. Confirm that records refer to the same party, account, date, period and transaction stage."
  });
}
function buildExecutiveSummary(ctx,meta) {
  const parsedDates=ctx.dates.filter(item=>item.parsed!==null);
  const documents=ctx.documents.length;
  const languageSet=[...new Set(ctx.documents.map(doc=>doc.language).filter(Boolean))];
  const summary=[
    "This "+meta.label.toLowerCase()+" is based on "+documents+" uploaded source document(s) and "+ctx.segments.length+" extracted evidence segment(s). The review is limited to the files listed in the source register and the scope entered by the user."
  ];
  if(parsedDates.length){
    const first=parsedDates[0],last=parsedDates[parsedDates.length-1];
    summary.push("The extracted material contains "+ctx.dates.length+" date references. The earliest and latest unambiguously interpreted dates are "+first.date+" ("+first.source+", "+first.location+") and "+last.date+" ("+last.source+", "+last.location+"), respectively. Other date strings remain as written where their format is ambiguous.");
  }else if(ctx.dates.length){
    summary.push(ctx.dates.length+" date strings were identified, but none could be safely ordered from the extracted format. They are preserved in the chronology without silently converting ambiguous dates.");
  }else{
    summary.push("No date references were identified in the extracted text; a chronological sequence could not be established from this upload set.");
  }
  summary.push(ctx.amounts.length+" candidate amount strings were extracted. "+ctx.comparisons.length+" cross-document comparison flag(s) identify different values under the same broad label and explicit currency; none has been selected, netted or declared a confirmed contradiction.");
  if(ctx.bankTransactions?.length) summary.push(ctx.bankTransactions.length+" bank statement transaction row candidate(s) were reconstructed from positioned PDF cells. Withdrawal, deposit and balance values are retained under the source statement's column headings.");
  const transactionCitations=new Set((ctx.bankTransactions||[]).map(item=>item.citation));
  const excerpts=ctx.selected.filter(item=>!transactionCitations.has(item.citation) && !/statement generated|page\s+\d+\s+of\s+\d+/i.test(item.text)).slice(0,3);
  if(excerpts.length){
    summary.push("Selected source material: "+excerpts.map(item=>"“"+item.text.slice(0,300)+(item.text.length>300?"…":"")+"” ("+item.source+", "+item.location+", "+item.citation+").").join(" "));
  }else if(ctx.bankTransactions?.length){
    summary.push("The uploaded bank statement contains transaction rows organised into a separate date/description/withdrawal/deposit/balance schedule. The raw page text is not repeated as a narrative finding.");
  }else{
    summary.push("No source extract matched the requested question. The report therefore presents the file register and the sections requiring human completion rather than inventing a finding.");
  }
  const unreadable=ctx.documents.filter(doc=>doc.status==="needs_ocr").map(doc=>doc.name);
  if(unreadable.length) summary.push("Text extraction remains incomplete for "+unreadable.length+" file(s): "+unreadable.join(", ")+". Their contents have not been included in the evidence narrative.");
  summary.push("Classification hints and language/script hints are automatic indicators only. The report does not establish authenticity, completeness, legal effect, accounting accuracy or external-record status.");
  if(languageSet.length>1) summary.push("The source set includes multiple detected script/language hints: "+languageSet.join(", ")+". Translation or semantic equivalence has not been assumed.");
  return summary.join("\n\n");
}


function section(title, options = {}) {
  return {
    title,
    intro:options.intro || "",
    items:options.items || [],
    table:options.table || null,
    paragraphs:options.paragraphs || [],
    note:options.note || "",
    empty:options.empty || "Not located in the uploaded documents."
  };
}
function evidenceTable(title, headers, rows, note = "") {
  return section(title,{table:{headers,rows},note,empty:"No matching records were located in the uploaded documents."});
}
function sourceTable(documents) {
  return documents.map((doc,index) => [
    "D" + String(index + 1).padStart(2,"0"),
    doc.name + " (" + (doc.extension || "").toUpperCase() + ")",
    String(doc.category || "general").replaceAll("_"," ") + " · " + (doc.language || "Script not identified"),
    String((doc.segments || []).length) + " segments · " + (doc.status === "needs_ocr" ? "OCR required" : "Text extracted")
  ]);
}
function buildTemplateSections(template, ctx) {
  const {segments,documents,dates,amounts,selected,sourceRows,parties,issueItems,reliefItems,proceedings,bankTransactions} = ctx;
  const transactionCitations=new Set((bankTransactions||[]).map(item=>item.citation));
  const narrativeDates=dates.filter(item=>!transactionCitations.has(item.citation));
  const dateRows = narrativeDates.map(item => [item.date,item.text,item.sourceRef + " · " + item.source + " · " + item.location,item.citation]);
  const amountRows = amounts.map(item => [item.label,item.value,item.text,item.source + " · " + item.location,item.citation]);
  const sources = sourceTable(documents);
  const gaps = documents.filter(doc => doc.status === "needs_ocr").map(doc => ({
    ...(segments.find(item => item.sourceId === doc.id) || {source:doc.name,location:"File-level status",citation:"D"}),
    text:doc.name + " was uploaded but no searchable text has been extracted. OCR is required."
  }));
  const sourceRegister = evidenceTable("Documents examined",["Ref","Document / format","Classification / language","Extraction coverage"],sources,
    "File presence and extraction status only. This does not verify authenticity, completeness or legal effect.");
  const datesSection = evidenceTable("Chronology / list of dates",["Date as written","Event extract","Source document · location","Evidence ref"],dateRows,
    bankTransactions?.length
      ? "Transaction dates are shown in the bank statement transaction schedule below. This chronology excludes those transaction rows to avoid repeating the same full statement page beside every date."
      : "Dates are transcribed as found. Ambiguous numeric dates are not silently converted into a calendar date.");
  const amountsSection = evidenceTable("Extracted financial figures",["Candidate label","Value as written","Source context","Source document · location","Evidence ref"],amountRows,
    "Values are candidate strings, not validated amounts. No foreign-exchange conversion or automatic reconciliation is applied.");
  const partySection = section("Parties, entities and roles",{items:parties,empty:"No party/role labels were identified. Confirm names and legal capacities from original documents."});
  const issuesSection = section("Issues / risk language to review",{items:issueItems,note:"Keyword flags identify text that may need human review. They are not findings of breach, fraud, defect or liability."});
  const reliefSection = section("Reliefs, prayers and proposed actions appearing in source material",{items:reliefItems,empty:"No explicit relief or prayer wording was located in the uploaded text. Do not infer the relief sought."});
  const procedureSection = section("Procedural history and notices",{items:proceedings,empty:"No procedural order, filing, notice or proceeding reference was identified."});
  const limitation = section("Methodology, boundaries and limitations",{
    paragraphs:[
      "This draft is generated from documents uploaded into this device's SYNTRIX workspace only.",
      "The report preserves source extracts and their extraction locations. It does not certify that a document is genuine, complete, admissible or legally effective.",
      "Date and amount candidates are copied from source text. Numeric date formats may be ambiguous; values with different transaction stages or contexts must not be treated as contradictions without review.",
      "No court, registrar, land-record, bank, credit-bureau, company, regulator or external database search has been performed by this offline report.",
      "The template is a preparation aid. Follow the current format required by the relevant court, bank, university, regulator or client."
    ],
    note:"Human review and independent verification remain necessary."
  });

  if (template === "court_synopsis") {
    return [
      section("Synopsis",{intro:"Concise narrative of the matter, prepared from source extracts. Counsel must finalise the facts, procedural posture and relief before filing.",items:selected.slice(0,10),empty:"No supporting facts were found for the requested synopsis."}),
      datesSection,
      partySection,
      procedureSection,
      section("Questions of law / issues for counsel",{items:pick(segments,["question of law","whether the","issue for consideration","legal issue","jurisdiction","limitation","maintainability","constitutional","section \\d+","article \\d+"],15),empty:"No formulated question of law was found. Questions must be framed and approved by counsel."}),
      section("Contentions / grounds recorded in source documents",{items:pick(segments,["it is submitted","the petitioner submits","the respondent submits","grounds?","contention","averred","alleged","denied","admitted","challenged","impugned"],15),empty:"No pleaded contention or ground was clearly identified in the extracted text."}),
      reliefSection,
      sourceRegister,
      limitation
    ];
  }
  if (template === "legal_case") {
    return [
      section("Case overview and scope",{paragraphs:[
        documents.length + " document(s) were reviewed from the local workspace.",
        "The requested scope was: " + (ctx.question || "General case-document review") + ".",
        "This is an evidence organisation brief, not a legal opinion, pleading or prediction of outcome."
      ]}),
      partySection,
      section("Material facts and supporting extracts",{items:selected.slice(0,20),empty:"No evidence segments matched the specified scope."}),
      datesSection,
      procedureSection,
      section("Claims, contentions, admissions and denials",{items:pick(segments,["claim","contend","submit","aver","allege","deny","admit","assert","dispute","version of","statement that"],20),empty:"No clear party-position language was identified."}),
      section("Issues and evidence requiring legal review",{items:issueItems,empty:"No issue-related wording was identified. Counsel should define the issues after reviewing the pleadings and original records."}),
      reliefSection,
      section("Authorities and statutory references appearing in uploaded material",{items:pick(segments,["section \\d+","article \\d+","act,? \\d{4}","judgment","citation","supreme court","high court","rule \\d+"],20),note:"References are extracted mentions only. Current validity, interpretation and applicability have not been verified."}),
      sourceRegister,limitation
    ];
  }
  if (template === "property") {
    return [
      section("Property schedule and identification",{items:pick(segments,["survey no","sy\\. no","khata","katha","site no","door no","property no","plot no","extent","sq\\.? ?ft","square feet","boundaries","village","ward","district","schedule property"],20),empty:"Property identifiers, extent and boundaries were not located. A complete schedule must be supplied."}),
      section("Documents reviewed and transaction instruments",{items:pick(segments,["sale deed","gift deed","partition deed","release deed","grant","allotment","will","agreement to sell","agreement of sale","power of attorney","conveyance","registered document","document no"],25),empty:"No title or transfer instrument references were located."}),
      section("Ownership / chain-of-title chronology",{items:pick(segments,["executed.*deed","registered.*deed","transferred","conveyed","purchased","acquired","allotted","inherited","partition","gifted","owner"],25),note:"This is a sequence of references from submitted text, not a verified chain of title. Each transfer must be checked against the original registered instrument and relevant public records."}),
      datesSection,
      section("Encumbrance, mortgage and litigation references",{items:pick(segments,["encumbrance","mortgage","charge","lien","attachment","lis pendens","court case","suit","litigation","injunction","acquisition notice","easement","lease"],25),empty:"No such references were identified. This does not establish that the property is free of encumbrances."}),
      section("Revenue, mutation, possession and statutory records",{items:pick(segments,["mutation","khata certificate","khata extract","property tax","tax paid","revenue record","rtc","pahani","patta","possession certificate","occupancy certificate","conversion order","plan sanction","rera"],25),empty:"No revenue, mutation, possession or statutory records were identified."}),
      evidenceTable("Consideration and payment trail",["Candidate label","Value","Source context","Source document · location","Evidence ref"],amountRows.filter(row=>/consideration|rent|valuation|tax|other/i.test(row[0])), "No bank-level verification or payment tracing has been carried out."),
      section("Potential title gaps / documents to verify",{items:pick(segments,["missing original","not available","unregistered","name mismatch","survey mismatch","boundary mismatch","minor","legal heir","succession","release deed","consent","no objection","noc","ec","encumbrance"],20),note:"These are text flags, not confirmed title defects."}),
      section("Advocate's title opinion",{paragraphs:[
        "No opinion on clear, marketable or encumbrance-free title is generated by this application.",
        "A qualified property lawyer must independently verify the original deeds, registration searches, revenue records, statutory approvals, litigation searches, applicable search period and local state requirements."
      ]}),
      sourceRegister,limitation
    ];
  }
  if (template === "loan_banking") {
    return [
      partySection,
      section("Facility, sanction and account identifiers",{items:pick(segments,["loan account","account no","facility","sanction letter","sanctioned","borrower","co-borrower","guarantor","lender","bank branch","limit"],25),empty:"Facility or account details were not located."}),
      section("Disbursement and use of funds",{items:pick(segments,["disburse","credited","credit to","loan proceeds","purpose of loan","end use","transfer to","released"],20),empty:"No disbursement or end-use references were identified."}),
      section("Contractual terms: principal, interest, charges and repayment",{items:pick(segments,["principal","interest rate","monthly interest","reducing balance","fixed rate","floating rate","penal interest","default interest","emi","instalment","repayment schedule","tenure","maturity","foreclosure","prepayment"],25),empty:"No clear loan-term wording was found."}),
      datesSection,
      bankStatementSection(bankTransactions||[]),
      evidenceTable("Extracted account and repayment figures",["Candidate label","Value","Source context","Source document · location","Evidence ref"],amountRows.filter(row=>/principal|outstanding|interest|emi|instalment|rent|other/i.test(row[0]))),
      section("Security, collateral and guarantees",{items:pick(segments,["mortgage","equitable mortgage","collateral","security interest","guarantee","guarantor","charge","pledge","hypothecation","title deed"],20),empty:"No security or collateral details were located."}),
      section("Notices, default and enforcement references",{items:pick(segments,["default","overdue","recall notice","demand notice","legal notice","sarfaesi","auction","possession notice","cheque return","dishonour","arbitration","recovery"],20),empty:"No default or enforcement references were identified."}),
      issuesSection,sourceRegister,limitation
    ];
  }
  if (template === "credit_appraisal") {
    return [
      section("Borrower, promoters and ownership",{items:pick(segments,["borrower","promoter","director","partner","shareholder","beneficial owner","group company","related party","management"],25),empty:"Borrower, promoter or ownership information was not identified."}),
      section("Facility request and purpose",{items:pick(segments,["facility requested","loan requested","working capital","term loan","cash credit","overdraft","project cost","loan purpose","means of finance","fund utilisation"],20),empty:"The requested facility and purpose were not found."}),
      section("Business / project background",{items:pick(segments,["business activity","nature of business","industry","project report","capacity","orders","customers","supplier","market","operations"],20),empty:"Business/project background was not found."}),
      section("Financial performance and capital structure",{items:pick(segments,["balance sheet","profit and loss","income statement","cash flow","revenue","ebitda","net profit","gross profit","debt equity","current ratio","working capital","net worth","capital employed"],25),empty:"Financial statements or financial performance figures were not found."}),
      evidenceTable("Key extracted financial figures",["Candidate label","Value","Context","Source document · location","Evidence ref"],amountRows),
      section("Repayment capacity and cash-flow evidence",{items:pick(segments,["debt service","dscr","interest coverage","repayment capacity","cash accrual","operating cash flow","instalment","repayment schedule","projected cash flow","working capital cycle"],20),empty:"No repayment-capacity or cash-flow evidence was located. DSCR, ICR and repayment capacity have not been calculated."}),
      section("Security, collateral and valuation",{items:pick(segments,["collateral","security","mortgage","charge","valuation report","valuer","guarantee","hypothecation","lien","c ersai","cersai"],20),empty:"No collateral or valuation records were located."}),
      section("Credit risk signals and mitigants to review",{items:pick(segments,["default","overdue","litigation","contingent liability","related party","concentration","delay","cost overrun","dispute","adverse","irregular","restructured","wilful"],20),note:"The RBI credit-risk framework emphasises independent, objective appraisal, assessment of capital sources and sensitivity/scenario analysis where relevant. This application does not perform a bank credit decision, credit bureau search or independent appraisal."}),
      section("Appraisal conditions and missing information",{paragraphs:[
        "No credit rating, sanction recommendation or probability of default is generated.",
        "Independent checks may be required for audited accounts, statutory filings, borrower credit information, end-use of funds, promoter capital source, collateral valuation, security perfection and sensitivity scenarios.",
        "Any ratios must be calculated from complete, comparable and verified financial statements. The presence of a number in a document is not sufficient."
      ]}),
      sourceRegister,limitation
    ];
  }
  if (template === "financial") {
    return [
      section("Financial review scope",{paragraphs:[
        "Documents in scope: " + documents.length + ".",
        "This review lists extracted financial candidates and source locations. It does not certify accounting accuracy or prepare audited financial statements."
      ]}),
      section("Income, revenue and sales",{items:pick(segments,["revenue","turnover","income","sales","receipts","service income","gross profit","net profit"],25),empty:"No income or revenue text was identified."}),
      section("Expenses, costs and obligations",{items:pick(segments,["expense","expenditure","cost of","payable","tax","salary","rent","interest paid","fees","liability"],25),empty:"No expense or obligation text was identified."}),
      section("Assets, liabilities and capital",{items:pick(segments,["assets","liabilities","capital","net worth","borrowings","receivables","inventory","cash balance","fixed assets","current assets"],25),empty:"No balance-sheet categories were found."}),
      section("Cash flow, payments and debt servicing",{items:pick(segments,["cash flow","bank statement","credit entry","debit entry","payment received","payment made","emi","instalment","repayment","transfer"],25),empty:"No payment or cash-flow evidence was identified."}),
      bankStatementSection(bankTransactions||[]),
      evidenceTable("Extracted financial figure register",["Candidate label","Value","Context","Source document · location","Evidence ref"],amountRows),
      section("Multiple candidate values for review",{items:buildVarianceItems(amounts),note:"Multiple values under a similar label are not automatically inconsistent. Check dates, currency, account, transaction stage, gross/net treatment and source quality."}),
      section("Ratios and calculations",{paragraphs:[
        "No ratio is presented unless all required inputs and periods are available and the calculation is explicitly requested.",
        "SYNTRIX does not silently annualise, convert currency, infer tax treatment or assume missing periods."
      ]}),
      sourceRegister,limitation
    ];
  }
  if (template === "equity") {
    return [
      section("Entity and corporate identity",{items:pick(segments,["company","llp","cin","incorporated","registered office","company number","promoter","subsidiary","holding company"],20),empty:"Entity identity information was not located."}),
      section("Share capital and ownership",{items:pick(segments,["share capital","authorised capital","paid up capital","equity shares","preference shares","shareholder","shareholding","beneficial owner","voting rights"],25),empty:"Share capital or ownership references were not located."}),
      section("Allotment, transfer and dilution chronology",{items:pick(segments,["allotment","transfer of shares","share transfer","issue of shares","rights issue","bonus issue","buyback","dilution","demat","register of members"],25),empty:"No share allotment or transfer events were located."}),
      datesSection,
      evidenceTable("Equity and valuation figures",["Candidate label","Value","Context","Source document · location","Evidence ref"],amountRows),
      section("Governance, rights and disputes",{items:pick(segments,["shareholders agreement","articles of association","voting","board resolution","dividend","tag along","drag along","reserved matter","dispute","oppression","mismanagement"],20),empty:"No governance or shareholder-rights provisions were located."}),
      sourceRegister,limitation
    ];
  }
  if (template === "business") {
    return [
      section("Executive overview",{paragraphs:[
        documents.length + " document(s) were included in the local evidence set.",
        "Report scope: " + (ctx.question || "Business and project document review") + ".",
        "This is a structured review of submitted evidence, not an independently verified business valuation or investment recommendation."
      ]}),
      section("Business / project context",{items:pick(segments,["business overview","project overview","company profile","project objective","business model","product","service","market","customer","supplier"],20),empty:"Business/project context was not located."}),
      section("Objectives, scope and deliverables",{items:pick(segments,["objective","scope of work","deliverable","milestone","success criteria","statement of work","project charter"],20),empty:"No explicit objective or deliverable wording was found."}),
      section("Operating and financial evidence",{items:pick(segments,["revenue","sales","production","capacity","utilisation","orders","customers","cost","margin","cash flow","budget"],25),empty:"Operating or financial performance evidence was not found."}),
      section("Timeline, milestones and dependencies",{items:pick(segments,["milestone","schedule","deadline","phase","go live","delivery date","dependency","completion date","delay"],20),empty:"No project milestones or delivery dates were identified."}),
      datesSection,
      issuesSection,
      section("Decision points and information gaps",{paragraphs:[
        "Review the evidence and risk-language excerpts above with the project owner.",
        "No investment, procurement, staffing or implementation recommendation is generated where supporting criteria and verified inputs are absent."
      ]}),
      sourceRegister,limitation
    ];
  }
  if (template === "research") {
    return [
      section("Proposed title and abstract",{items:pick(segments,["research title","abstract","study entitled","proposal entitled","proposed study"],12),empty:"No research title or abstract was located. Provide the approved title and a concise abstract."}),
      section("Background, context and significance",{items:pick(segments,["background","introduction","significance of the study","rationale","need for the study","importance of the study"],20),empty:"Background and significance were not located."}),
      section("Research problem, gap and literature review",{items:pick(segments,["research problem","problem statement","research gap","literature review","review of literature","previous studies","existing research","knowledge gap"],25),note:"A research gap must be substantiated by the literature actually reviewed. SYNTRIX does not invent a gap or create scholarly citations."}),
      section("Objectives, questions and hypotheses",{items:pick(segments,["objectives of the study","aim of the study","research question","hypothesis","hypotheses","specific objective"],20),empty:"Objectives, questions and hypotheses were not found."}),
      section("Research design and methodology",{items:pick(segments,["methodology","research design","sampling","sample size","data collection","questionnaire","interview","experiment","statistical analysis","qualitative","quantitative","mixed method"],25),empty:"Methodology details were not located. The study design, sample, tools and analysis method must be supplied by the researcher."}),
      section("Scope, delimitations and ethical considerations",{items:pick(segments,["scope of the study","delimitation","limitation","study area","ethical consideration","informed consent","confidentiality","data protection"],20),empty:"Scope, boundaries or ethics details were not located."}),
      section("Expected outcomes and chapter plan",{items:pick(segments,["expected outcome","expected contribution","chapter scheme","tentative chapter","proposed outcome","deliverable"],20),empty:"Expected outcomes and chapter plan were not found. Do not present speculative outcomes as established results."}),
      section("Proposed schedule / work plan",{items:pick(segments,["work plan","timeline","schedule of activities","semester","year 1","year 2","year 3","gantt","duration"],20),empty:"No work plan or schedule was located."}),
      section("References and source literature",{items:segments.filter(item=>/doi:|https?:\/\/|journal|volume\s+\d|isbn|issn|et al\.|references|bibliography/i.test(item.text)).slice(0,30),note:"Extracted references are not automatically validated for completeness, DOI accuracy or citation style."}),
      sourceRegister,limitation
    ];
  }
  return [
    section("Executive summary",{paragraphs:[
      documents.length + " source document(s) were reviewed in the local workspace.",
      "Purpose / question: " + (ctx.question || "General document review") + ".",
      "This summary organises evidence, source locations, dates and amounts. It does not create unsupported conclusions."
    ]}),
    section("Purpose, scope and source material",{paragraphs:[
      "The report covers the files listed in the document register.",
      "The source material is limited to what was uploaded and successfully extracted on this device."
    ]}),
    section("Key facts and findings",{items:selected.slice(0,25),empty:"No extracted evidence matched the requested question."}),
    datesSection,amountsSection,issuesSection,
    section("Information not found / further verification",{items:gaps,empty:"No unreadable files were detected. This does not establish that the uploaded set is complete."}),
    sourceRegister,limitation
  ];
}
function buildVarianceItems(amounts) {
  const grouped = new Map();
  for (const item of amounts) {
    if (!grouped.has(item.label)) grouped.set(item.label,[]);
    grouped.get(item.label).push(item);
  }
  const output = [];
  for (const [label,items] of grouped) {
    const values = [...new Set(items.map(item => item.value))];
    if (values.length > 1) {
      output.push({
        ...items[0],
        text:label + ": " + values.join(" / ") + ". Sources: " +
          items.map(item => item.source + " (" + item.location + ")").join("; ")
      });
    }
  }
  return output.slice(0,30);
}

export function buildStructuredSynopsis({title,question,template,documents,selectedSegments = []}) {
  if (!documents.length) throw new Error("Add at least one document before generating a synopsis.");
  const segments = flattenDocuments(documents);
  const dates = dateCandidates(segments);
  const amounts = amountCandidates(segments);
  const qTokens = String(question || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(token => token.length > 2);
  const selectedCandidates = selectedSegments.length ? selectedSegments : (
    qTokens.length ? segments.filter(item => qTokens.some(token => item.text.toLowerCase().includes(token))) : segments.filter(item => item.text.length >= 45)
  );
  const selected = selectedCandidates.filter(item=>!(/statement generated|page\s+\d+\s+of\s+\d+/i.test(item.text))).slice(0,35);
  const comparisons = buildCrossDocumentComparisons(amounts);
  const bankTransactions = buildBankStatementRows(segments);
  const context = {
    title,question,template,segments,documents,dates,amounts,selected,comparisons,bankTransactions,
    sourceRows:sourceTable(documents),
    parties:pick(segments,["petitioner","respondent","plaintiff","defendant","borrower","lender","guarantor","purchaser","vendor","seller","buyer","landlord","tenant","promoter","shareholder","company"],25),
    issueItems:pick(segments,["dispute","default","overdue","notice","alleged","denied","challenged","encumbrance","mortgage","mismatch","defect","pending","injunction","arbitration","litigation","risk","delay","shortfall","irregular"],25),
    reliefItems:pick(segments,["prayer","relief sought","seek a direction","quash","set aside","cancel","reconvey","injunction","specific performance","compensation","damages","refund","recovery"],15),
    proceedings:pick(segments,["petition filed","suit filed","order dated","judgment","notice issued","notice received","fir","complaint","appeal","tribunal","court directed","proceedings"],25)
  };
  const meta = TEMPLATE_META[template] || TEMPLATE_META.professional;
  const reportSections = buildTemplateSections(template || "professional",context);
  const sourceIndex = reportSections.findIndex(item=>item.title==="Documents examined");
  reportSections.splice(sourceIndex >= 0 ? sourceIndex : reportSections.length,0,
    buildNarrativeSection(context),buildComparisonSection(comparisons));
  return {
    title:title || meta.label,
    question:question || "General document review",
    template:template || "professional",
    templateLabel:meta.label,
    intendedAudience:meta.audience,
    createdAt:new Date().toISOString(),
    overview:buildExecutiveSummary(context,meta),
    sections:reportSections,
    sourceRegister:context.sourceRows,
    dateCandidates:dates,
    amountCandidates:amounts,
    comparisonCount:comparisons.length,
    bankTransactionCount:bankTransactions.length,
    sourceCount:documents.length,
    evidenceCount:segments.length,
    unreadableDocuments:documents.filter(doc=>doc.status==="needs_ocr").map(doc=>doc.name),
    formatBasis:getFormatBasis(template || "professional")
  };
}

function getFormatBasis(template) {
  const map = {
    court_synopsis:[
      {name:"Supreme Court of India — Supreme Court Rules and forms",url:"https://www.sci.gov.in/supreme-court-rules/"},
      {name:"Supreme Court Observer — What a writ petition contains",url:"https://www.scobserver.in/about/supreme-court-of-india/procedure/"},
      {name:"LawSikho — How to draft an SLP (practice guide)",url:"https://lawsikho.com/blog/how-to-draft-an-slp/"}
    ],
    legal_case:[
      {name:"Supreme Court of India — Supreme Court Rules and forms",url:"https://www.sci.gov.in/supreme-court-rules/"},
      {name:"Supreme Court Observer — What a writ petition contains",url:"https://www.scobserver.in/about/supreme-court-of-india/procedure/"}
    ],
    property:[
      {name:"Title Search Report format and due-diligence sections (practice guide)",url:"https://landandlaw.in/guides/title-search-report-format-30-year-tsr-sample"},
      {name:"Telangana RERA — sample title due-diligence report",url:"https://rerait.telangana.gov.in/PrintPreview/GetUserDocumentFileContent/204800/1?CurrentUserID=0&RoleID=1"}
    ],
    credit_appraisal:[
      {name:"Reserve Bank of India — Commercial Banks Credit Risk Management Directions (2025, updated 1 October 2026)",url:"https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13153"},
      {name:"Reserve Bank of India — Credit Risk Evaluation chapter",url:"https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13153"}
    ],
    research:[
      {name:"Sangam University — Research Manual and synopsis format",url:"https://sangamuniversity.ac.in/wp-content/uploads/2024/03/Research_Manual.pdf"},
      {name:"U.P. Rajarshi Tandon Open University — Research Proposal/Synopsis format",url:"https://www.uprtou.ac.in/upload_pdf/16_12_2023_Formate_for_Synopsis.pdf"}
    ],
    professional:[
      {name:"IEEE — Write Effective Reports",url:"https://procomm.ieee.org/communication-resources-for-engineers/written-reports/write-effective-reports/"},
      {name:"Australian National University — Writing the Report",url:"https://www.anu.edu.au/students/academic-skills/writing-assessment/report-writing/writing-the-report"}
    ]
  };
  return map[template] || map.professional;
}

function renderItem(item) {
  const reference = item.citation || item.sourceRef || "";
  return '<article class="syn-evidence"><p>' + escapeHtml(item.text) + '</p><div><b>' +
    escapeHtml(item.source) + '</b><span>' + escapeHtml(item.location) + '</span><em>' +
    escapeHtml(reference) + '</em></div></article>';
}
function renderSection(item,index) {
  let html = '<section class="syn-section"><div class="syn-section-heading"><span>' +
    String(index+1).padStart(2,"0") + '</span><h3>' + escapeHtml(item.title) + '</h3></div>';
  if (item.intro) html += '<p class="syn-intro">' + escapeHtml(item.intro) + '</p>';
  for (const paragraph of item.paragraphs || []) html += '<p class="syn-paragraph">' + escapeHtml(paragraph) + '</p>';
  if (item.table) {
    html += '<div class="syn-table-wrap"><table class="syn-table"><thead><tr>' +
      item.table.headers.map(header=>'<th>'+escapeHtml(header)+'</th>').join("") +
      '</tr></thead><tbody>' +
      (item.table.rows.length ? item.table.rows.map(row=>'<tr>'+row.map((cell,cellIndex)=>'<td data-label="'+escapeHtml(item.table.headers[cellIndex]||"Field")+'">'+escapeHtml(cell)+'</td>').join("")+'</tr>').join("") :
      '<tr><td colspan="'+item.table.headers.length+'">Not located in the uploaded documents.</td></tr>') +
      '</tbody></table></div>';
  } else if ((item.items || []).length) {
    html += item.items.map(renderItem).join("");
  } else if (!item.paragraphs?.length) {
    html += '<p class="syn-empty">' + escapeHtml(item.empty || "Not located in the uploaded documents.") + '</p>';
  }
  if (item.note) html += '<p class="syn-note">' + escapeHtml(item.note) + '</p>';
  html += '</section>';
  return html;
}
export function renderStructuredSynopsis(report) {
  const basis = report.formatBasis || [];
  const contents = report.sections.map((item,index) =>
    '<li><span>' + String(index+1).padStart(2,"0") + '</span>' + escapeHtml(item.title) + '</li>'
  ).join("");
  return '<div class="syn-report-cover"><div class="eyebrow">SYNTRIX · PROFESSIONAL REPORT</div>' +
    '<div class="syn-format-label">' + escapeHtml(report.templateLabel) + '</div>' +
    '<h2>' + escapeHtml(report.title) + '</h2><p>' + escapeHtml(report.intendedAudience) +
    ' · Generated ' + escapeHtml(new Date(report.createdAt).toLocaleString()) + '</p>' +
    '<div class="syn-report-meta"><span>' + report.sourceCount + ' source files</span><span>' +
    report.evidenceCount + ' evidence extracts</span><span>' + report.dateCandidates.length +
    ' date candidates</span><span>' + report.amountCandidates.length + ' amount candidates</span><span>' +
    report.comparisonCount + ' comparison flags</span></div></div>' +
    '<section class="syn-executive"><div class="eyebrow">EXECUTIVE SUMMARY · DRAFT STATUS</div><p>' +
    escapeHtml(report.overview) + '</p><p class="syn-scope-line"><b>Question / scope:</b> ' +
    escapeHtml(report.question) + '</p></section>' +
    '<section class="syn-contents"><div class="eyebrow">REPORT CONTENTS</div><ol>' + contents + '</ol></section>' +
    report.sections.map(renderSection).join("") +
    '<section class="syn-section"><div class="syn-section-heading"><span>↗</span><h3>Format guidance consulted</h3></div>' +
    '<p class="syn-note">These sources informed the report structure. A prescribed court, bank, university, regulator, client or institutional format takes precedence. These references do not certify that this generated report satisfies a specific filing or institutional requirement.</p>' +
    basis.map(source=>'<p class="syn-source-link"><a href="'+escapeHtml(source.url)+'" target="_blank" rel="noopener noreferrer">'+escapeHtml(source.name)+'</a></p>').join("") +
    '</section>';
}

function addDocxTable(headers,rows) {
  const cellWidth=Math.floor(100/headers.length);
  const makeCell=(value,isHeader=false)=>new TableCell({
    width:{size:cellWidth,type:WidthType.PERCENTAGE},
    margins:{top:90,bottom:90,left:110,right:110},
    shading:isHeader ? {fill:"EAF0FA"} : undefined,
    children:[new Paragraph({
      spacing:{before:0,after:35},
      children:[new TextRun({
        text:String(value ?? ""),bold:isHeader,color:isHeader?"233B63":"34445C",
        font:"Aptos",size:isHeader?17:16
      })]
    })]
  });
  const headerRow=new TableRow({children:headers.map(value=>makeCell(value,true))});
  return new Table({
    width:{size:100,type:WidthType.PERCENTAGE},
    rows:[headerRow,...rows.map(row=>new TableRow({children:row.map(value=>makeCell(value,false))}))]
  });
}
function docxEvidenceParagraph(item) {
  return [
    new Paragraph({
      keepNext:true,spacing:{before:100,after:35},
      children:[new TextRun({
        text:(item.source||"Source")+"  ·  "+(item.location||"Location not recorded")+
          "  ["+(item.citation||item.sourceRef||"Ref unavailable")+"]",
        bold:true,color:"315BD6",font:"Aptos",size:17
      })]
    }),
    new Paragraph({
      spacing:{after:100,line:285},
      children:[new TextRun({text:String(item.text||""),font:"Aptos",size:19,color:"263449"})]
    })
  ];
}
export async function createSynopsisDocx(report) {
  const children=[
    new Paragraph({text:"SYNTRIX",heading:HeadingLevel.TITLE,spacing:{after:80}}),
    new Paragraph({children:[new TextRun({text:"FROM DOCUMENTS TO DECISIONS",bold:true,color:"77849A",characterSpacing:18,size:17})],spacing:{after:620}}),
    new Paragraph({children:[new TextRun({text:"PROFESSIONAL REPORT",bold:true,color:"315BD6",size:18})],spacing:{after:120}}),
    new Paragraph({text:report.title,heading:HeadingLevel.HEADING_1,spacing:{after:180}}),
    new Paragraph({children:[new TextRun({text:report.templateLabel,bold:true,size:23,color:"405471"})],spacing:{after:100}}),
    new Paragraph({text:report.intendedAudience,spacing:{after:200}}),
    new Paragraph({children:[new TextRun({text:"Generated: "+new Date(report.createdAt).toLocaleString(),color:"728097",size:18})],spacing:{after:200}}),
    new Paragraph({children:[new TextRun({text:report.sourceCount+" source documents  ·  "+report.evidenceCount+" evidence extracts  ·  "+report.comparisonCount+" comparison flags",bold:true,color:"315B8C",size:19})],spacing:{after:420}}),
    new Paragraph({text:"EXECUTIVE SUMMARY",heading:HeadingLevel.HEADING_2}),
    new Paragraph({text:report.overview,spacing:{after:140,line:300}}),
    new Paragraph({children:[new TextRun({text:"Report question / scope: ",bold:true}),new TextRun({text:report.question})],spacing:{after:260}}),
    new Paragraph({text:"CONTENTS",heading:HeadingLevel.HEADING_2,spacing:{after:120}})
  ];
  report.sections.forEach((item,index)=>children.push(new Paragraph({
    keepNext:true,spacing:{after:70},
    children:[
      new TextRun({text:String(index+1).padStart(2,"0")+"   ",bold:true,color:"315BD6"}),
      new TextRun({text:item.title,color:"34445C"})
    ]
  })));
  children.push(new Paragraph({children:[new PageBreak()]}));
  report.sections.forEach((item,index)=>{
    children.push(new Paragraph({
      heading:HeadingLevel.HEADING_2,keepNext:true,
      spacing:{before:260,after:110},
      children:[
        new TextRun({text:String(index+1).padStart(2,"0")+"   ",bold:true,color:"315BD6"}),
        new TextRun({text:item.title,bold:true,color:"1D2E4A"})
      ]
    }));
    if(item.intro) children.push(new Paragraph({text:item.intro,spacing:{after:100,line:280}}));
    for(const paragraph of item.paragraphs||[]) children.push(new Paragraph({text:paragraph,spacing:{after:100,line:285}}));
    if(item.table) children.push(addDocxTable(item.table.headers,item.table.rows));
    else if(item.items?.length) for(const evidence of item.items) children.push(...docxEvidenceParagraph(evidence));
    else if(!item.paragraphs?.length) children.push(new Paragraph({text:item.empty||"Not located in uploaded documents.",spacing:{after:100}}));
    if(item.note) children.push(new Paragraph({
      spacing:{before:70,after:140},
      shading:{fill:"FFF7E8"},indent:{left:120,right:120},
      children:[new TextRun({text:"REVIEW NOTE  "+item.note,italics:true,color:"80622C",size:17})]
    }));
  });
  children.push(new Paragraph({text:"Format guidance consulted",heading:HeadingLevel.HEADING_2}));
  for(const source of report.formatBasis||[]) children.push(new Paragraph({text:source.name+" — "+source.url,spacing:{after:80}}));
  const header=new Header({children:[new Paragraph({
    alignment:AlignmentType.RIGHT,
    border:{bottom:{color:"D8E0EC",space:5,size:6,style:"single"}},
    children:[new TextRun({text:"SYNTRIX  ·  "+report.templateLabel.toUpperCase(),bold:true,color:"60718C",size:15})]
  })]});
  const footer=new Footer({children:[new Paragraph({
    alignment:AlignmentType.CENTER,
    border:{top:{color:"D8E0EC",space:5,size:6,style:"single"}},
    children:[
      new TextRun({text:"CONFIDENTIAL WORKING DRAFT  ·  SYNTRIX     |     Page ",color:"7C899D",size:15}),
      PageNumber.CURRENT,new TextRun({text:" of ",color:"7C899D",size:15}),PageNumber.TOTAL_PAGES
    ]
  })]});
  const doc=new Document({
    creator:"SYNTRIX",title:report.title,
    description:"Structured evidence report with document-level citations",
    styles:{default:{document:{run:{font:"Aptos",size:20,color:"263449"},paragraph:{spacing:{after:90,line:280}}}}},
    sections:[{
      properties:{page:{size:{width:11906,height:16838},margin:{top:1250,right:1134,bottom:1250,left:1134}}},
      headers:{default:header},footers:{default:footer},children
    }]
  });
  return Packer.toBlob(doc);
}
export function createSynopsisPdf(report) {
  const pdf=new jsPDF({unit:"mm",format:"a4",compress:true});
  const pageWidth=210,margin=17,contentWidth=176;
  const palette={navy:[22,39,66],blue:[49,91,214],ink:[39,53,74],muted:[112,126,148],line:[221,228,238],pale:[241,245,252],soft:[248,250,253],amber:[255,248,233],amberInk:[126,95,42]};
  let y=20;
  const setText=(size=9,bold=false,color=palette.ink)=>{
    pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(...color);
  };
  const addChrome=()=>{
    pdf.setDrawColor(...palette.line);pdf.setLineWidth(.25);
    pdf.line(margin,13,pageWidth-margin,13);
    setText(7,true,palette.muted);
    pdf.text("SYNTRIX  ·  "+report.templateLabel.toUpperCase(),margin,10);
    pdf.line(margin,285,pageWidth-margin,285);
    setText(7,false,palette.muted);
    pdf.text("CONFIDENTIAL WORKING DRAFT  ·  SOURCE-LINKED",margin,291);
    pdf.text("Page "+pdf.internal.getCurrentPageInfo().pageNumber,pageWidth-margin,291,{align:"right"});
  };
  const newPage=()=>{pdf.addPage();y=19;};
  const ensure=height=>{if(y+height>278)newPage();};
  const write=(value,size=9,bold=false,color=palette.ink,indent=0)=>{
    setText(size,bold,color);
    const lines=pdf.splitTextToSize(String(value??""),contentWidth-indent);
    const height=lines.length*(size*.43)+2.1;
    ensure(height);pdf.text(lines,margin+indent,y);y+=height;
  };
  const heading=value=>{
    ensure(13);y+=2;
    pdf.setFillColor(...palette.pale);pdf.roundedRect(margin,y-5,contentWidth,8,1.4,1.4,"F");
    setText(10,true,palette.navy);pdf.text(value,margin+3,y);y+=8;
  };
  const evidence=item=>{
    const citation=(item.source||"Source")+"  ·  "+(item.location||"Location unavailable")+"  ["+(item.citation||item.sourceRef||"Ref unavailable")+"]";
    setText(7.1,true,palette.blue);
    const sourceLines=pdf.splitTextToSize(citation,contentWidth-9);
    setText(8.4,false,palette.ink);
    const bodyLines=pdf.splitTextToSize(String(item.text||""),contentWidth-9);
    const height=sourceLines.length*3.1+bodyLines.length*3.6+6;
    ensure(height);pdf.setFillColor(...palette.soft);pdf.setDrawColor(...palette.line);
    pdf.roundedRect(margin,y-3,contentWidth,height,1.3,1.3,"FD");
    pdf.setFillColor(...palette.blue);pdf.roundedRect(margin,y-3,1.2,height,.6,.6,"F");
    setText(7.1,true,palette.blue);pdf.text(sourceLines,margin+4,y+1);
    y+=sourceLines.length*3.1+1;
    setText(8.4,false,palette.ink);pdf.text(bodyLines,margin+4,y);y+=bodyLines.length*3.6+5;
  };
  const table=(headers,rows)=>{
    const weights=headers.length===4?[.14,.40,.32,.14]:headers.length===5?[.17,.13,.36,.22,.12]:headers.length===6?[.12,.29,.13,.13,.13,.23]:headers.map(()=>1/headers.length);
    const widths=weights.map(weight=>weight*contentWidth);
    const drawHeader=()=>{
      ensure(10);let x=margin;pdf.setFillColor(...palette.navy);pdf.rect(margin,y,contentWidth,8,"F");
      headers.forEach((header,index)=>{
        setText(6.7,true,[255,255,255]);
        pdf.text(pdf.splitTextToSize(String(header),widths[index]-3).slice(0,2),x+1.5,y+3);
        x+=widths[index];
      });y+=8;
    };
    drawHeader();
    rows.forEach((row,rowIndex)=>{
      const cells=row.map((value,index)=>pdf.splitTextToSize(String(value??""),Math.max(12,widths[index]-3)).slice(0,8));
      const lineCount=Math.max(...cells.map(lines=>lines.length),1);
      const rowHeight=Math.max(8,lineCount*2.9+4.2);
      if(y+rowHeight>278){newPage();drawHeader();}
      let x=margin;if(rowIndex%2===0){pdf.setFillColor(...palette.soft);pdf.rect(margin,y,contentWidth,rowHeight,"F");}
      row.forEach((value,index)=>{
        pdf.setDrawColor(...palette.line);pdf.rect(x,y,widths[index],rowHeight,"S");
        setText(6.5,false,palette.ink);pdf.text(cells[index],x+1.5,y+4.1);x+=widths[index];
      });y+=rowHeight;
    });
  };
  // Cover
  pdf.setFillColor(...palette.navy);pdf.rect(0,0,pageWidth,66,"F");
  pdf.setTextColor(255,255,255);pdf.setFont("helvetica","bold");pdf.setFontSize(22);pdf.text("SYNTRIX",margin,26);
  pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.text("FROM DOCUMENTS TO DECISIONS",margin,34);
  pdf.setFillColor(...palette.blue);pdf.rect(margin,46,28,2,"F");
  y=82;write(report.templateLabel.toUpperCase(),8,true,palette.blue);write(report.title,22,true,palette.navy);
  write(report.intendedAudience,9,false,palette.muted);y+=5;
  write("Generated  "+new Date(report.createdAt).toLocaleString(),8,false,palette.muted);
  write("Scope  "+report.question,9,false,palette.ink);y+=5;
  pdf.setFillColor(...palette.pale);pdf.roundedRect(margin,y,contentWidth,28,2,2,"F");
  const stats=[[report.sourceCount+" files","Sources"],[report.evidenceCount+" extracts","Evidence"],[report.dateCandidates.length+" dates","Date refs"],[report.comparisonCount+" flags","Variations"]];
  const statWidth=contentWidth/4;stats.forEach((stat,index)=>{
    setText(11,true,palette.blue);pdf.text(stat[0],margin+4+index*statWidth,y+12);
    setText(6.5,false,palette.muted);pdf.text(stat[1],margin+4+index*statWidth,y+19);
  });
  y+=38;heading("Executive summary");write(report.overview,9,false,palette.ink);
  write("This is a structured working draft. Check each finding, date and amount against the original record and the applicable professional or institutional requirements.",8,false,palette.muted);
  addChrome();
  // Contents
  newPage();heading("Report contents");
  report.sections.forEach((item,index)=>{
    ensure(7);setText(8,true,palette.blue);pdf.text(String(index+1).padStart(2,"0"),margin,y);
    setText(8,false,palette.ink);pdf.text(item.title,margin+10,y);y+=6.5;
  });addChrome();
  // Body
  newPage();
  report.sections.forEach((item,index)=>{
    heading(String(index+1).padStart(2,"0")+"  "+item.title);
    if(item.intro)write(item.intro,8.5,false,palette.muted);
    for(const paragraph of item.paragraphs||[])write(paragraph,8.5,false,palette.ink);
    if(item.table){if(item.table.rows.length)table(item.table.headers,item.table.rows);else write(item.empty||"Not located in uploaded documents.",8.5,false,palette.muted);}
    else if(item.items?.length)item.items.forEach(evidence);
    else if(!item.paragraphs?.length)write(item.empty||"Not located in uploaded documents.",8.5,false,palette.muted);
    if(item.note){
      const lines=pdf.splitTextToSize("REVIEW NOTE  "+item.note,contentWidth-8);const height=lines.length*3.1+6;
      ensure(height);pdf.setFillColor(...palette.amber);pdf.roundedRect(margin,y-2,contentWidth,height,1.2,1.2,"F");
      setText(7.2,false,palette.amberInk);pdf.text(lines,margin+4,y+2);y+=height+3;
    }y+=2;
  });
  heading("Format guidance consulted");
  for(const source of report.formatBasis||[])write(source.name+" — "+source.url,7.2,false,palette.muted);
  const pages=pdf.getNumberOfPages();
  for(let page=1;page<=pages;page++){pdf.setPage(page);if(page>1)addChrome();else{
    setText(7,false,palette.muted);pdf.text("SYNTRIX · Generated working draft",margin,291);
    pdf.text("Page 1 of "+pages,pageWidth-margin,291,{align:"right"});
  }}
  return pdf.output("blob");
}
