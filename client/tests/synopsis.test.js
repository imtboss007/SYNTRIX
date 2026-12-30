import test from "node:test";
import assert from "node:assert/strict";
import {
  SYNOPSIS_TEMPLATES,
  buildStructuredSynopsis,
  renderStructuredSynopsis,
  createSynopsisDocx,
  createSynopsisPdf
} from "../src/synopsis.js";

const documents = [
  {
    id:"case-1",name:"Petition and order.pdf",extension:"pdf",size:1200,
    category:"legal",language:"English",status:"extracted",
    segments:[
      {location:"Page 1",text:"The petitioner states that the parties executed an agreement on 31 Dec 2024. The petitioner seeks cancellation of the deed and interim injunction. [Dated pleading]"},
      {location:"Page 2",text:"The High Court passed an order on 15 Jan 2025. The respondent disputes the petitioner's version."},
      {location:"Page 3",text:"The loan principal was ₹50,00,000 and interest was stated at 1.5% per month in the agreement."},
      {location:"Page 4",text:"The petitioner requests an order to restrain transfer of the property pending the case."}
    ]
  },
  {
    id:"finance-1",name:"Bank statement.xlsx",extension:"xlsx",size:800,
    category:"loan_banking",language:"English",status:"extracted",
    segments:[
      {location:"Sheet Transactions · cell B4",text:"Repayment credited ₹10,00,000 on 10 Feb 2025"},
      {location:"Sheet Transactions · cell B5",text:"Outstanding balance ₹42,00,000 as on 28 Feb 2025"}
    ]
  }
];

test("template registry contains discipline-specific formats", () => {
  const ids = SYNOPSIS_TEMPLATES.map(item => item.id);
  for (const expected of ["court_synopsis","legal_case","property","loan_banking","credit_appraisal","financial","equity","business","research"]) {
    assert.ok(ids.includes(expected), "missing " + expected);
  }
});

test("court synopsis keeps chronological dates and source locators", () => {
  const report = buildStructuredSynopsis({
    title:"Case synopsis",question:"petitioner deed injunction",template:"court_synopsis",
    documents,selectedSegments:[]
  });
  assert.equal(report.templateLabel,"Court Filing Synopsis & List of Dates");
  const dateSection = report.sections.find(section => section.title === "Chronology / list of dates");
  assert.ok(dateSection);
  assert.ok(dateSection.table.rows.length >= 2);
  assert.ok(dateSection.table.rows.some(row => row.some(cell => String(cell).includes("D01"))));
  const html = renderStructuredSynopsis(report);
  assert.match(html,/List of dates|Chronology/);
  assert.match(html,/D01/);
});

test("property review does not manufacture a clear-title opinion", () => {
  const report = buildStructuredSynopsis({
    title:"Property review",question:"sale deed title chain EC",template:"property",documents
  });
  const opinion = report.sections.find(section => section.title === "Advocate's title opinion");
  assert.ok(opinion);
  assert.match(opinion.paragraphs.join(" "),/No opinion on clear, marketable or encumbrance-free title/);
});

test("credit appraisal disclaims unsupported rating and includes RBI-aligned review areas", () => {
  const report = buildStructuredSynopsis({
    title:"Credit appraisal",question:"loan principal repayment",template:"credit_appraisal",documents
  });
  const gaps = report.sections.find(section => section.title === "Appraisal conditions and missing information");
  assert.ok(gaps.paragraphs.join(" ").includes("No credit rating"));
  const risk = report.sections.find(section => section.title === "Credit risk signals and mitigants to review");
  assert.ok(risk.note.includes("independent, objective appraisal"));
});

test("research synopsis does not invent a literature gap or methodology", () => {
  const report = buildStructuredSynopsis({
    title:"Research proposal",question:"",template:"research",documents:[documents[0]]
  });
  const method = report.sections.find(section => section.title === "Research design and methodology");
  assert.equal(method.items.length,0);
  assert.match(method.empty,/Methodology details were not located/);
});

test("DOCX and PDF exports are generated as non-empty blobs", async () => {
  const report = buildStructuredSynopsis({
    title:"Professional evidence report",question:"repayment interest",template:"professional",documents
  });
  const docx = await createSynopsisDocx(report);
  const pdf = createSynopsisPdf(report);
  assert.ok(docx.size > 1000);
  assert.ok(pdf.size > 1000);
});

test("renderer escapes untrusted source text", () => {
  const hostileDocs = [{
    id:"x",name:"<script>alert(1)</script>.txt",extension:"txt",size:1,category:"general",
    language:"English",status:"extracted",
    segments:[{location:"Line 1",text:"<script>alert('x')</script>"}]
  }];
  const report = buildStructuredSynopsis({title:"Safe",question:"",template:"professional",documents:hostileDocs});
  const html = renderStructuredSynopsis(report);
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("&lt;script&gt;"));
});

test("source citations include evidence-level locators and narrative chronology", () => {
  const report = buildStructuredSynopsis({
    title:"Chronology draft",question:"agreement order",template:"court_synopsis",documents
  });
  const narrative = report.sections.find(section => section.title === "Evidence-led narrative and chronology");
  assert.ok(narrative);
  assert.ok(narrative.items.length >= 2);
  assert.ok(narrative.items.every(item => /^D[0-9]{2}-E[0-9]{4}$/.test(item.citation)));
});

test("cross-document comparisons flag varying labelled INR values without declaring a contradiction", () => {
  const records = [
    {...documents[0],segments:[{location:"Page 1",text:"Outstanding balance is ₹10,00,000 as on 1 Jan 2025."}]},
    {...documents[1],segments:[{location:"Sheet A · cell A1",text:"Outstanding balance is ₹12,00,000 as on 1 Feb 2025."}]}
  ];
  const report = buildStructuredSynopsis({title:"Reconciliation",question:"outstanding balance",template:"loan_banking",documents:records});
  assert.equal(report.comparisonCount,1);
  const comparison = report.sections.find(section => section.title === "Cross-document comparison and reconciliation flags");
  assert.ok(comparison);
  assert.match(comparison.items[0].text,/not proof of a contradiction/i);
});

test("executive summary is derived from the uploaded source set and records scope limits", () => {
  const report = buildStructuredSynopsis({
    title:"Executive brief",question:"petitioner agreement",template:"court_synopsis",documents
  });
  assert.match(report.overview,/2 uploaded source document/);
  assert.match(report.overview,/date references/);
  assert.match(report.overview,/does not establish authenticity|does not establish/i);
  assert.match(report.overview,/D01-E0001/);
});

test("bank statement lines are reconstructed into debit, credit and balance columns", () => {
  const bank = [{
    id:"statement-1",name:"Savings statement.pdf",extension:"pdf",size:2000,
    category:"loan_banking",language:"English",status:"extracted",
    segments:[
      {
        location:"Page 2 · line 4",
        text:"Date    Description    Chq/Ref. No.    Withdrawal (Dr.)    Deposit (Cr.)    Balance",
        cells:["Date","Description","Chq/Ref. No.","Withdrawal (Dr.)","Deposit (Cr.)","Balance"],
        cellXs:[20,150,280,400,500,600]
      },
      {
        location:"Page 2 · line 5",
        text:"14 Nov 2026    UPI payment to merchant    UPI12345    500.00        5,205.98",
        cells:["14 Nov 2026","UPI payment to merchant","UPI12345","500.00","","5,205.98"],
        cellXs:[20,150,280,400,500,600]
      },
      {
        location:"Page 2 · line 6",
        text:"15 Nov 2026    Cash deposit                2,000.00    7,205.98",
        cells:["15 Nov 2026","Cash deposit","2,000.00","7,205.98"],
        cellXs:[20,150,500,600]
      },
      {
        location:"Page 2 · line 7",
        text:"Statement Generated on 26 Dec 2026 · Page 2 of 13",
        cells:["Statement Generated on 26 Dec 2026 · Page 2 of 13"]
      }
    ]
  }];
  const report=buildStructuredSynopsis({
    title:"Bank statement review",question:"",template:"loan_banking",documents:bank
  });
  const section=report.sections.find(item=>item.title==="Bank statement transaction schedule");
  assert.ok(section);
  assert.equal(section.table.rows.length,2);
  assert.equal(section.table.rows[0][0],"14 Nov 2026");
  assert.equal(section.table.rows[0][2],"500.00");
  assert.equal(section.table.rows[0][4],"5,205.98");
  assert.equal(section.table.rows[1][3],"2,000.00");
  const html=renderStructuredSynopsis(report);
  assert.match(html,/data-label="Withdrawal \(Dr\.\)"/);
  assert.match(html,/data-label="Balance"/);
  const chronology=report.sections.find(item=>item.title==="Chronology / list of dates");
  assert.equal(chronology.table.rows.length,0);
  assert.ok(!report.overview.includes("Statement Generated on"));
});

test("date candidates keep a short local extract instead of repeating an entire PDF page", () => {
  const longPage="Opening balance details. " + "Transaction narrative repeated text. ".repeat(30) +
    "14 Nov 2026 UPI payment of ₹500.00 to merchant. " + "Closing balance repeated text. ".repeat(30);
  const onePage=[{
    id:"pdf-long",name:"Long page.pdf",extension:"pdf",category:"financial",language:"English",
    status:"extracted",segments:[{location:"Page 2 · line 8",text:longPage}]
  }];
  const report=buildStructuredSynopsis({title:"Date review",question:"",template:"professional",documents:onePage});
  const date=report.dateCandidates.find(item=>item.date==="14 Nov 2026");
  assert.ok(date);
  assert.ok(date.text.length < 270);
});
