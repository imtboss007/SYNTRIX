"""SYNTRIX report template registry and style tokens."""
TEMPLATES={
 "professional":{"name":"Professional Synopsis","accent":"1E5C82","sections":["executive_overview","source_register","key_findings","financial_figures","timeline","evidence","limitations"]},
 "loan_banking":{"name":"Loan & Banking Review","accent":"1D4ED8","sections":["executive_overview","facility_summary","interest_and_repayment","security_and_fees","financial_figures","timeline","evidence","missing_information","limitations"]},
 "property":{"name":"Property Transaction Synopsis","accent":"0F766E","sections":["executive_overview","property_identification","parties_and_title","consideration_and_payments","encumbrances","possession_and_tenancy","valuation","timeline","evidence","missing_information","limitations"]},
 "legal":{"name":"Legal Case Synopsis","accent":"7C3AED","sections":["executive_overview","parties","chronology","pleadings_and_documents","issues_and_obligations","evidence_matrix","conflicts_and_gaps","relief_and_procedure","limitations"]},
 "equity":{"name":"Equity & Shareholding Synopsis","accent":"B45309","sections":["executive_overview","issuer_and_instrument","shareholding","valuation_and_price","rights_and_restrictions","transactions","evidence","missing_information","limitations"]},
 "financial":{"name":"Financial Review","accent":"0F766E","sections":["executive_overview","income_and_revenue","expenses","assets_and_liabilities","cash_flow","financial_figures","reconciliation","evidence","limitations"]}
}
def get_template(template_id):
    if template_id not in TEMPLATES:
        raise ValueError("Unknown template_id. Available: "+", ".join(TEMPLATES))
    return {"id":template_id,**TEMPLATES[template_id]}


SECTION_LABELS={
 "executive_overview":"Executive overview","source_register":"Source register",
 "key_findings":"Key findings","financial_figures":"Financial figures","timeline":"Chronology",
 "evidence":"Source evidence","limitations":"Scope and limitations",
 "facility_summary":"Facility and loan summary","interest_and_repayment":"Interest and repayment",
 "security_and_fees":"Security, fees and penalties","missing_information":"Information not found",
 "property_identification":"Property identification","parties_and_title":"Parties and title",
 "consideration_and_payments":"Consideration and payments","encumbrances":"Encumbrances and charges",
 "possession_and_tenancy":"Possession and tenancy","valuation":"Valuation evidence",
 "parties":"Parties and capacity","chronology":"Chronology","pleadings_and_documents":"Pleadings and documents",
 "issues_and_obligations":"Issues and obligations","evidence_matrix":"Evidence matrix",
 "conflicts_and_gaps":"Conflicts and information gaps","relief_and_procedure":"Relief and procedure",
 "issuer_and_instrument":"Issuer and instrument","shareholding":"Shareholding",
 "valuation_and_price":"Valuation and price","rights_and_restrictions":"Rights and restrictions",
 "transactions":"Transactions","income_and_revenue":"Income and revenue","expenses":"Expenses",
 "assets_and_liabilities":"Assets and liabilities","cash_flow":"Cash flow","reconciliation":"Reconciliation"
}
SECTION_TERMS={
 "facility_summary":r"loan|facility|principal|sanction|borrower|lender|கடன்|சால|ಸಾಲ|ऋण",
 "interest_and_repayment":r"interest|rate|emi|repayment|instalment|installment|tenure|வட்டி|ಬಡ್ಡಿ|ब्याज|தவணை|ಕಂತು|किस्त",
 "security_and_fees":r"security|collateral|mortgage|guarantee|fee|penalty|charge",
 "property_identification":r"property|survey|khata|schedule|address|plot|flat|சொத்து|ಆಸ್ತಿ|संपत्ति",
 "parties_and_title":r"owner|title|buyer|seller|executant|vendor|purchaser|உரிமை|ಮಾಲೀಕತ್ವ|स्वामित्व",
 "consideration_and_payments":r"consideration|sale price|purchase price|payment|receipt|transfer",
 "encumbrances":r"encumbrance|mortgage|lien|attachment|charge",
 "possession_and_tenancy":r"possession|tenant|rent|lease|vacant",
 "valuation":r"valuation|market value|guideline value|fair value",
 "parties":r"plaintiff|defendant|petitioner|respondent|party|executant|வழக்கு|நீதிமன்றம்|ನ್ಯಾಯಾಲಯ|मुकदमा",
 "pleadings_and_documents":r"petition|plaint|written statement|affidavit|agreement|deed|notice",
 "issues_and_obligations":r"shall|must|breach|default|obligation|undertake|dispute",
 "relief_and_procedure":r"prayer|relief|injunction|court|jurisdiction|limitation|section",
 "issuer_and_instrument":r"company|issuer|share|equity|instrument|security",
 "shareholding":r"shareholding|shareholder|shares|ownership|dilution|பங்குதாரர்|ಷೇರು|हिस्सेदारी",
 "valuation_and_price":r"valuation|issue price|premium|market price",
 "rights_and_restrictions":r"voting|dividend|transfer restriction|lock-in|right",
 "transactions":r"subscription|allotment|transfer|buyback|exit",
 "income_and_revenue":r"revenue|turnover|income|sales",
 "expenses":r"expenses|expenditure|cost",
 "assets_and_liabilities":r"assets|liabilities|borrowings|receivables|payables",
 "cash_flow":r"cash flow|operating activities|investing activities|financing activities"
}
def build_template_sections(template_id,evidence,financial_reconciliation=None,specialist_analysis=None):
    template=get_template(template_id)
    output=[]
    for key in template["sections"]:
        label=SECTION_LABELS.get(key,key.replace("_"," ").title())
        if key in {"executive_overview","source_register","limitations"}:
            matches=[]
        elif key in {"financial_figures","reconciliation"}:
            matches=[x for x in evidence if x.get("amounts")]
        elif key in {"timeline","chronology"}:
            matches=[x for x in evidence if x.get("dates")]
        elif key in {"evidence","evidence_matrix","key_findings"}:
            matches=evidence[:250]
        elif key in {"missing_information","conflicts_and_gaps"}:
            missing=[]
            for specialist in (specialist_analysis or {}).get("results",[]):
                for check in specialist["checks"]:
                    if check["status"]=="not_found":
                        missing.append({"document":"Checklist review","location":specialist["specialist"],
                          "line":0,"text":check["item"]+" — not found in extracted text","dates":[],"amounts":[]})
            matches=missing
        else:
            pattern=SECTION_TERMS.get(key)
            matches=[x for x in evidence if pattern and __import__("re").search(pattern,x["text"],__import__("re").I)]
        output.append({"key":key,"label":label,"evidence":matches[:100],
          "status":"evidence_found" if matches else ("not_found" if key in SECTION_TERMS or key in {"financial_figures","timeline","chronology","reconciliation","missing_information","conflicts_and_gaps"} else "overview_section")})
    return output
