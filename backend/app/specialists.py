"""Deterministic domain specialist checks. These organise evidence, not professional opinions."""
import re

SPECIALISTS = {
 "general": {
  "name":"Document Intake Specialist","checks":[
   ("dates and chronology",r"dated|date|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}"),
   ("amounts and quantities",r"₹|inr|rs\.?|usd|\$|amount|quantity|total"),
   ("parties and entities",r"between|party|company|bank|buyer|seller|borrower|lender"),
   ("obligations and actions",r"shall|must|agreed|undertakes|payment|deliver|repay")
  ]},
 "loan_banking": {
  "name":"Loan & Banking Specialist","checks":[
   ("principal",r"principal|loan amount|facility amount|sanctioned amount|கடன்|ಸಾಲ|ऋण"),
   ("interest rate",r"interest rate|rate of interest|roi|per annum|monthly interest|வட்டி|ಬಡ್ಡಿ|ब्याज"),
   ("tenure",r"tenure|loan period|months|years"),
   ("repayment / EMI",r"emi|installment|instalment|repayment|தவணை|ಕಂತು|किस्त"),
   ("security / collateral",r"collateral|security|mortgage|guarantee|charge"),
   ("fees and penalties",r"processing fee|penalty|late fee|foreclosure|prepayment"),
   ("disbursement",r"disbursed|disbursement|release of funds")
  ]},
 "property": {
  "name":"Property & Transaction Specialist","checks":[
   ("property identification",r"survey number|khata|property number|schedule property|address"),
   ("title / ownership",r"title|owner|ownership|sale deed|conveyance|உரிமை|ಮಾಲೀಕತ್ವ|स्वामित्व"),
   ("consideration / payment",r"consideration|sale price|purchase price|payment|receipt"),
   ("encumbrance / charge",r"encumbrance|mortgage|lien|charge|attachment"),
   ("possession / tenancy",r"possession|tenant|rent|lease|vacant"),
   ("valuation",r"valuation|market value|guideline value|fair value")
  ]},
 "equity": {
  "name":"Equity & Shareholding Specialist","checks":[
   ("issuer / company",r"company|issuer|cin|corporate"),
   ("share quantity / class",r"shares|equity shares|preference shares|quantity"),
   ("ownership / dilution",r"shareholding|ownership|dilution|fully diluted|பங்குதாரர்|ಷೇರು|हिस्सेदारी"),
   ("price / valuation",r"issue price|valuation|premium|market price"),
   ("rights / restrictions",r"voting|dividend|transfer restriction|lock-in"),
   ("transaction terms",r"subscription|allotment|transfer|buyback|exit")
  ]},
 "legal": {
  "name":"Legal Document Specialist","checks":[
   ("parties and capacity",r"plaintiff|defendant|petitioner|respondent|party|executant"),
   ("date and execution",r"executed|dated|signed|registration date|effective date"),
   ("obligations / terms",r"shall|undertakes|obligation|covenant|condition"),
   ("breach / dispute",r"breach|default|dispute|notice|cause of action|வழக்கு|ನ್ಯಾಯಾಲಯ|मुकदमा"),
   ("relief / remedy",r"prayer|relief|injunction|damages|specific performance"),
   ("jurisdiction / procedure",r"jurisdiction|court|tribunal|section|limitation")
  ]},
 "financial": {
  "name":"Financial Statements Specialist","checks":[
   ("revenue / income",r"revenue|turnover|income|sales"),
   ("expenses",r"expenses|expenditure|cost of goods"),
   ("assets",r"assets|receivables|inventory|cash and cash equivalents"),
   ("liabilities",r"liabilities|borrowings|payables|provisions"),
   ("profit / loss",r"net profit|profit after tax|loss|ebitda"),
   ("cash flow",r"cash flow|operating activities|investing activities|financing activities")
  ]}
}

def analyse_specialists(documents):
    lines=[]
    for doc in documents:
        for chunk in doc.get("chunks",[]):
            for index,line in enumerate(chunk.get("text","").splitlines(),1):
                if line.strip():
                    lines.append({"document_id":doc["id"],"document":doc["filename"],
                      "category":doc.get("category","general"),"location":chunk.get("location","Unknown"),
                      "line":index,"text":line.strip()})
    categories={d.get("category","general") for d in documents}
    selected=sorted(c for c in categories if c in SPECIALISTS)
    if not selected: selected=["general"]
    output=[]
    for category in selected:
        spec=SPECIALISTS[category]
        relevant=[x for x in lines if x["category"]==category] or lines
        checks=[]
        for label,pattern in spec["checks"]:
            matches=[x for x in relevant if re.search(pattern,x["text"],re.I)]
            checks.append({"item":label,"status":"evidence_found" if matches else "not_found",
              "evidence":matches[:12]})
        output.append({"category":category,"specialist":spec["name"],"checks":checks,
          "notice":"Checklist coverage is based on text patterns; absence means not found in extracted text, not necessarily absent from the original document."})
    return {"specialists_invoked":len(output),"results":output,
      "source_document_count":len(documents),"policy":"No legal, investment, credit or valuation conclusion is generated."}
