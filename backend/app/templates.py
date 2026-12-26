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
