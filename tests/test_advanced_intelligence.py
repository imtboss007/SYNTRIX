from decimal import Decimal
from app.language import detect_language
from app.calculations import calculate
from app.templates import get_template
from app.specialists import analyse_specialists

def test_language_detection_script_fallback():
    assert detect_language("தமிழ் ஆவணம்")["code"] == "ta"
    assert detect_language("ಕನ್ನಡ ದಾಖಲೆ")["code"] == "kn"
    assert detect_language("ગુજરાતી દસ્તાવેજ")["code"] == "gu"

def test_simple_interest_explicit_inputs():
    result = calculate({"operation":"simple_interest","principal":"100000","annual_rate_percent":"12","months":12})
    assert Decimal(result["interest"]) == Decimal("12000.00")
    assert Decimal(result["total_payable"]) == Decimal("112000.00")

def test_zero_rate_emi():
    result = calculate({"operation":"emi","principal":"120000","annual_rate_percent":"0","months":12})
    assert Decimal(result["monthly_emi"]) == Decimal("10000.00")
    assert Decimal(result["total_interest"]) == Decimal("0.00")

def test_template_registry():
    assert get_template("legal")["name"] == "Legal Case Synopsis"
    try:
        get_template("made_up")
        assert False
    except ValueError:
        pass

def test_specialist_reports_missing_as_not_found():
    doc={"id":"d1","filename":"loan.txt","category":"loan_banking","chunks":[
      {"location":"Text","text":"Loan principal INR 100000","method":"text"}]}
    result=analyse_specialists([doc])
    assert result["specialists_invoked"] == 1
    checks={x["item"]:x["status"] for x in result["results"][0]["checks"]}
    assert checks["principal"] == "evidence_found"
    assert checks["interest rate"] == "not_found"


def test_api_templates_and_calculation():
    from app.main import app
    from fastapi.testclient import TestClient
    client=TestClient(app)
    templates=client.get("/api/templates")
    assert templates.status_code==200
    assert {x["id"] for x in templates.json()["templates"]} >= {"professional","loan_banking","property","legal","equity","financial"}
    response=client.post("/api/analysis/calculate",json={
        "operation":"simple_interest","principal":"100000","annual_rate_percent":"12","months":12})
    assert response.status_code==200
    assert response.json()["result"]["interest"]=="12000.00"

def test_api_language_detection():
    from app.main import app
    from fastapi.testclient import TestClient
    response=TestClient(app).post("/api/languages/detect",json={"text":"தமிழ் ஆவணம்"})
    assert response.status_code==200
    assert response.json()["code"]=="ta"

def test_invalid_calculation_is_rejected():
    from app.main import app
    from fastapi.testclient import TestClient
    response=TestClient(app).post("/api/analysis/calculate",json={
        "operation":"emi","principal":"-1","annual_rate_percent":"12","months":12})
    assert response.status_code==400


def test_transaction_and_equity_calculations():
    sale=calculate({"operation":"transaction_total","quantity":"3","unit_price":"250","additional_costs":"50"})
    assert sale["total_consideration"]=="800.00"
    ownership=calculate({"operation":"ownership_percentage","shares_owned":"250","total_shares":"1000"})
    assert ownership["ownership_percentage"]=="25.0000"
    value=calculate({"operation":"equity_value","shares":"100","price_per_share":"12.5"})
    assert value["equity_value"]=="1250.00"


def test_template_specific_section_composition():
    from app.templates import build_template_sections
    evidence=[
      {"document":"loan.pdf","location":"Page 2","line":4,"text":"Loan principal INR 2 crore","dates":[],"amounts":["INR 2 crore"]},
      {"document":"loan.pdf","location":"Page 3","line":8,"text":"Interest rate 12 percent EMI repayment","dates":[],"amounts":[]}
    ]
    sections=build_template_sections("loan_banking",evidence)
    labels={x["label"]:x["status"] for x in sections}
    assert labels["Facility and loan summary"]=="evidence_found"
    assert labels["Interest and repayment"]=="evidence_found"

def test_calculator_transaction_without_loan_fields():
    result=calculate({"operation":"transaction_total","quantity":"2","unit_price":"1000"})
    assert result["total_consideration"]=="2000.00"

def test_english_fallback_language_hint():
    assert detect_language("Agreement dated 31 December 2024")["code"]=="en"


def test_document_translation_preserves_original_for_same_language():
    import hashlib
    from app.main import app
    from fastapi.testclient import TestClient
    client=TestClient(app)
    payload="தமிழ் ஆவணம்".encode()
    init=client.post("/api/uploads/init",json={
        "filename":"tamil.txt","size":len(payload),
        "sha256":hashlib.sha256(payload).hexdigest(),"chunk_size":262144})
    sid=init.json()["session_id"]
    assert client.put(f"/api/uploads/{sid}/chunks/0",content=payload).status_code==200
    completed=client.post(f"/api/uploads/{sid}/complete")
    doc_id=completed.json()["document_id"]
    response=client.post(f"/api/documents/{doc_id}/translate",json={"source":"auto","target":"ta"})
    assert response.status_code==200
    assert response.json()["translated_chunks"][0]["translated_text"]=="தமிழ் ஆவணம்"


def test_multilingual_specialist_matching():
    doc={"id":"ta1","filename":"கடன்.txt","category":"loan_banking","chunks":[
      {"location":"Page 1","text":"கடன் மற்றும் வட்டி; தவணை செலுத்துதல்","method":"text"}]}
    result=analyse_specialists([doc])
    checks={x["item"]:x["status"] for x in result["results"][0]["checks"]}
    assert checks["principal"]=="evidence_found"
    assert checks["interest rate"]=="evidence_found"
    assert checks["repayment / EMI"]=="evidence_found"


def test_property_value_and_roi_calculations():
    value=calculate({"operation":"property_value","area":"1200","rate_per_unit":"5000","additional_costs":"100000"})
    assert value["area_value"]=="6000000.00"
    assert value["total_with_entered_costs"]=="6100000.00"
    roi=calculate({"operation":"roi_percent","investment":"100000","gain":"15000"})
    assert roi["roi_percentage"]=="15.0000"


def test_local_llm_citation_validation():
    from app.local_llm import _validate_citations
    evidence=[{"document_id":"doc-1","location":"Page 2","line":7,"text":"Loan principal INR 1 lakh"}]
    report={"facts":[{"claim":"Principal is INR 1 lakh","citations":[
        {"document_id":"doc-1","location":"Page 2","line":"7"},
        {"document_id":"invented","location":"Page 9","line":99}
    ]}]}
    result=_validate_citations(report,evidence)
    assert result["checked"]==2
    assert result["valid"]==1
    assert result["invalid"]==1
    assert report["facts"][0]["citation_validation"]=="partial_or_missing"


def test_local_llm_rejects_remote_document_endpoint(monkeypatch):
    from app.local_llm import generate_expert_synopsis
    monkeypatch.setenv("SYNTRIX_OLLAMA_URL","https://remote.example/api")
    try:
        generate_expert_synopsis([{"document_id":"d","document":"x","location":"Page 1","line":1,"text":"fact"}],{"id":"professional","name":"Professional"})
        assert False
    except RuntimeError as exc:
        assert "loopback" in str(exc)

def test_executive_summary_citations_are_validated():
    from app.local_llm import _validate_citations
    evidence=[{"document_id":"d1","location":"Page 1","line":1}]
    report={"executive_summary":[{"claim":"A fact","citations":[{"document_id":"d1","location":"Page 1","line":1}]}]}
    result=_validate_citations(report,evidence)
    assert result["valid"]==1
