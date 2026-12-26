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
