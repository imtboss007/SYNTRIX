import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow,
  TableCell, WidthType, AlignmentType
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
const unique = items => [...new Map(items.map(item => [item.citation + "|" + item.text, item])).values()];

function flattenDocuments(documents) {
  const output = [];
  documents.forEach((doc, docIndex) => {
    (doc.segments || []).forEach((segment, index) => {
      output.push({
        text: String(segment.text || "").trim(),
        source: doc.name,
        sourceId: doc.id,
        sourceNumber: docIndex + 1,
        citation: "D" + String(docIndex + 1).padStart(2,"0"),
        location: segment.location || ("Extracted segment " + (index + 1)),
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
function dateCandidates(segments) {
  const output = [];
  for (const segment of segments) {
    for (const value of regexMatches(DATE_RE,segment.text)) {
      output.push({
        date:value, parsed:parseUnambiguousDate(value),
        text:segment.text, source:segment.source, location:segment.location, citation:segment.citation
      });
    }
  }
  const seen = unique(output.map(item => ({
    ...item, text:item.date + " — " + item.text
  })));
  return seen.map(item => ({...item, text:item.text.split(" — ").slice(1).join(" — ")}))
    .sort((a,b) => a.parsed !== null && b.parsed !== null ? a.parsed-b.parsed : a.sourceNumber-b.sourceNumber || a.segmentIndex-b.segmentIndex);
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
        source:segment.source, location:segment.location, citation:segment.citation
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
    "D" + String(index + 1).padStart(2,"0"), doc.name, (doc.extension || "").toUpperCase(),
    String(doc.category || "general").replaceAll("_"," "),
    doc.language || "Not identified",
    String((doc.segments || []).length),
    doc.status === "needs_ocr" ? "OCR required" : "Text extracted"
  ]);
}
function buildTemplateSections(template, ctx) {
  const {segments,documents,dates,amounts,selected,sourceRows,parties,issueItems,reliefItems,proceedings, riskFlags} = ctx;
  const dateRows = dates.map(item => [item.date,item.text,item.source,item.location,item.citation]);
  const amountRows = amounts.map(item => [item.label,item.value,item.text,item.source,item.location,item.citation]);
  const sources = sourceTable(documents);
  const gaps = documents.filter(doc => doc.status === "needs_ocr").map(doc => ({
    ...(segments.find(item => item.sourceId === doc.id) || {source:doc.name,location:"File-level status",citation:"D"}),
    text:doc.name + " was uploaded but no searchable text has been extracted. OCR is required."
  }));
  const sourceRegister = evidenceTable("Documents examined",["Ref","File","Format","Class hint","Script hint","Text segments","Extraction status"],sources,
    "File presence and extraction status only. This does not verify authenticity, completeness or legal effect.");
  const datesSection = evidenceTable("Chronology / list of dates",["Date as written","Event text from source","Document","Location","Ref"],dateRows,
    "Dates are transcribed as found. Ambiguous numeric dates are not silently converted into a calendar date.");
  const amountsSection = evidenceTable("Extracted financial figures",["Candidate label","Value as written","Source context","Document","Location","Ref"],amountRows,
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
      evidenceTable("Consideration and payment trail",["Candidate label","Value","Source context","Document","Location","Ref"],amountRows.filter(row=>/consideration|rent|valuation|tax|other/i.test(row[0])), "No bank-level verification or payment tracing has been carried out."),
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
      evidenceTable("Extracted account and repayment figures",["Candidate label","Value","Source context","Document","Location","Ref"],amountRows.filter(row=>/principal|outstanding|interest|emi|instalment|rent|other/i.test(row[0]))),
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
      evidenceTable("Key extracted financial figures",["Candidate label","Value","Context","Document","Location","Ref"],amountRows),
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
      evidenceTable("Extracted financial figure register",["Candidate label","Value","Context","Document","Location","Ref"],amountRows),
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
      evidenceTable("Equity and valuation figures",["Candidate label","Value","Context","Document","Location","Ref"],amountRows),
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
  const selected = selectedSegments.length ? selectedSegments.slice(0,30) : (
    qTokens.length ? segments.filter(item => qTokens.some(token => item.text.toLowerCase().includes(token))).slice(0,30) : segments.filter(item => item.text.length >= 45).slice(0,30)
  );
  const context = {
    title, question, template, segments, documents, dates, amounts, selected,
    sourceRows:sourceTable(documents),
    parties:pick(segments,["petitioner","respondent","plaintiff","defendant","borrower","lender","guarantor","purchaser","vendor","seller","buyer","landlord","tenant","promoter","shareholder","company"],25),
    issueItems:pick(segments,["dispute","default","overdue","notice","alleged","denied","challenged","encumbrance","mortgage","mismatch","defect","pending","injunction","arbitration","litigation","risk","delay","shortfall","irregular"],25),
    reliefItems:pick(segments,["prayer","relief sought","seek a direction","quash","set aside","cancel","reconvey","injunction","specific performance","compensation","damages","refund","recovery"],15),
    proceedings:pick(segments,["petition filed","suit filed","order dated","judgment","notice issued","notice received","fir","complaint","appeal","tribunal","court directed","proceedings"],25)
  };
  const meta = TEMPLATE_META[template] || TEMPLATE_META.professional;
  const report = {
    title:title || meta.label,
    question:question || "General document review",
    template:template || "professional",
    templateLabel:meta.label,
    intendedAudience:meta.audience,
    createdAt:new Date().toISOString(),
    overview:"This is a structured evidence report prepared from " + documents.length + " uploaded document(s). It contains extracted source material and document locations; it does not certify facts, infer legal conclusions or perform external verification.",
    sections:buildTemplateSections(template || "professional",context),
    sourceRegister:context.sourceRows,
    dateCandidates:dates,
    amountCandidates:amounts,
    sourceCount:documents.length,
    evidenceCount:segments.length,
    unreadableDocuments:documents.filter(doc=>doc.status==="needs_ocr").map(doc=>doc.name),
    formatBasis:getFormatBasis(template || "professional")
  };
  return report;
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
  return '<article class="syn-evidence"><p>' + escapeHtml(item.text) + '</p><div><b>' +
    escapeHtml(item.source) + '</b><span>' + escapeHtml(item.location) + '</span><em>' +
    escapeHtml(item.citation || "") + '</em></div></article>';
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
      (item.table.rows.length ? item.table.rows.map(row=>'<tr>'+row.map(cell=>'<td>'+escapeHtml(cell)+'</td>').join("")+'</tr>').join("") :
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
  return '<div class="syn-report-cover"><div class="eyebrow">SYNTRIX · ' + escapeHtml(report.templateLabel) +
    '</div><h2>' + escapeHtml(report.title) + '</h2><p>' + escapeHtml(report.intendedAudience) +
    ' · Generated ' + escapeHtml(new Date(report.createdAt).toLocaleString()) + '</p>' +
    '<div class="syn-report-meta"><span>' + report.sourceCount + ' source files</span><span>' +
    report.evidenceCount + ' extracted evidence segments</span><span>' + report.dateCandidates.length +
    ' date candidates</span><span>' + report.amountCandidates.length + ' amount candidates</span></div></div>' +
    '<section class="syn-executive"><div class="eyebrow">REPORT STATUS · EVIDENCE-ORGANISING DRAFT</div><p>' +
    escapeHtml(report.overview) + '</p></section>' +
    report.sections.map(renderSection).join("") +
    '<section class="syn-section"><div class="syn-section-heading"><span>↗</span><h3>Format guidance consulted</h3></div>' +
    '<p class="syn-note">These sources informed the report structure. A required court, bank, university, regulator or client template takes precedence. The links are reference guidance, not a declaration that this generated report complies with every filing or institutional rule.</p>' +
    basis.map(source=>'<p class="syn-source-link"><a href="'+escapeHtml(source.url)+'" target="_blank" rel="noopener noreferrer">'+escapeHtml(source.name)+'</a></p>').join("") +
    '</section>';
}

function addDocxTable(headers,rows) {
  const cell = value => new TableCell({
    width:{size:100/headers.length,type:WidthType.PERCENTAGE},
    children:[new Paragraph({children:[new TextRun({text:String(value ?? ""),size:18})]})]
  });
  const headerRow = new TableRow({children:headers.map(value=>new TableCell({
    width:{size:100/headers.length,type:WidthType.PERCENTAGE},
    shading:{fill:"EAF0FA"},
    children:[new Paragraph({children:[new TextRun({text:String(value),bold:true,size:18})]})]
  }))});
  return new Table({
    width:{size:100,type:WidthType.PERCENTAGE},
    rows:[headerRow,...rows.map(row=>new TableRow({children:row.map(cell)}))]
  });
}
export async function createSynopsisDocx(report) {
  const children = [
    new Paragraph({text:"SYNTRIX",heading:HeadingLevel.TITLE}),
    new Paragraph({text:"FROM DOCUMENTS TO DECISIONS"}),
    new Paragraph({text:report.title,heading:HeadingLevel.HEADING_1}),
    new Paragraph({text:report.templateLabel+" · "+report.intendedAudience}),
    new Paragraph({text:"Generated "+new Date(report.createdAt).toLocaleString()}),
    new Paragraph({text:"Executive overview",heading:HeadingLevel.HEADING_2}),
    new Paragraph({text:report.overview}),
    new Paragraph({text:report.sourceCount+" documents · "+report.evidenceCount+" extracted evidence segments"}),
    new Paragraph({text:""})
  ];
  for (const item of report.sections) {
    children.push(new Paragraph({text:item.title,heading:HeadingLevel.HEADING_2}));
    if (item.intro) children.push(new Paragraph({text:item.intro}));
    for (const paragraph of item.paragraphs || []) children.push(new Paragraph({text:paragraph}));
    if (item.table) {
      children.push(addDocxTable(item.table.headers,item.table.rows));
    } else if (item.items?.length) {
      for (const evidence of item.items) {
        children.push(new Paragraph({children:[new TextRun({text:evidence.source+" · "+evidence.location+" ["+evidence.citation+"]",bold:true,size:19})]}));
        children.push(new Paragraph({text:evidence.text}));
      }
    } else if (!item.paragraphs?.length) {
      children.push(new Paragraph({text:item.empty || "Not located in uploaded documents."}));
    }
    if (item.note) children.push(new Paragraph({children:[new TextRun({text:"Review note: "+item.note,italics:true,size:18})]}));
  }
  children.push(new Paragraph({text:"Format guidance consulted",heading:HeadingLevel.HEADING_2}));
  for (const source of report.formatBasis || []) {
    children.push(new Paragraph({text:source.name+" — "+source.url}));
  }
  const doc = new Document({
    creator:"SYNTRIX",
    title:report.title,
    description:"Evidence-organising synopsis with source references",
    sections:[{
      properties:{page:{size:{width:11906,height:16838},margin:{top:1134,right:1134,bottom:1134,left:1134}}},
      children
    }]
  });
  return Packer.toBlob(doc);
}
export function createSynopsisPdf(report) {
  const pdf = new jsPDF({unit:"mm",format:"a4"});
  const margin=17, width=176;
  let y=19;
  const ensure = height => { if (y+height>280) { pdf.addPage(); y=18; } };
  const text = (value,size=9,bold=false) => {
    pdf.setFont("helvetica",bold?"bold":"normal");
    pdf.setFontSize(size);
    const lines=pdf.splitTextToSize(String(value ?? ""),width);
    const height=lines.length*(size*.42)+3;
    ensure(height);
    pdf.text(lines,margin,y);
    y+=height;
  };
  const heading = value => { ensure(12); y+=2; text(value,12,true); };
  text("SYNTRIX",21,true);
  text("FROM DOCUMENTS TO DECISIONS",8,false);
  y+=4;
  text(report.title,17,true);
  text(report.templateLabel+" · "+report.intendedAudience,8);
  text("Generated "+new Date(report.createdAt).toLocaleString(),8);
  heading("Executive overview");
  text(report.overview);
  text(report.sourceCount+" source documents · "+report.evidenceCount+" extracted evidence segments",8);
  for (const item of report.sections) {
    heading(item.title);
    if (item.intro) text(item.intro);
    for (const paragraph of item.paragraphs || []) text(paragraph);
    if (item.table) {
      for (const row of item.table.rows) {
        ensure(14);
        text(item.table.headers.map((header,index)=>header+": "+(row[index] ?? "")).join(" | "),8,false);
      }
      if (!item.table.rows.length) text("Not located in uploaded documents.",8);
    } else if (item.items?.length) {
      for (const evidence of item.items) {
        text(evidence.source+" · "+evidence.location+" ["+evidence.citation+"]",8,true);
        text(evidence.text,9,false);
      }
    } else if (!item.paragraphs?.length) text(item.empty || "Not located in uploaded documents.",9);
    if (item.note) text("Review note: "+item.note,8,false);
  }
  heading("Format guidance consulted");
  for (const source of report.formatBasis || []) text(source.name+" — "+source.url,8);
  const pages=pdf.getNumberOfPages();
  for (let page=1;page<=pages;page++) {
    pdf.setPage(page);
    pdf.setFontSize(8);
    pdf.setTextColor(125,135,150);
    pdf.text("SYNTRIX · Evidence-organising draft",margin,290);
    pdf.text("Page "+page+" of "+pages,193,290,{align:"right"});
  }
  return pdf.output("blob");
}
