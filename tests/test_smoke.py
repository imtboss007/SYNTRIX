from fastapi.testclient import TestClient
from app.main import app, classify_document, detect_language_hint, extract_entities

client = TestClient(app)

def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["product"] == "SYNTRIX"

def test_overview_shape():
    response = client.get("/api/analytics/overview")
    assert response.status_code == 200
    assert "document_count" in response.json()
    assert response.json()["external_verification"] == "disabled"

def test_empty_search():
    response = client.get("/api/search?q=unlikely-query-token")
    assert response.status_code == 200
    assert response.json()["results"] == []

def test_document_classification():
    result = classify_document("Loan sanction letter EMI repayment interest rate", "bank.pdf")
    assert result["category"] == "loan_banking"

def test_script_language_hint():
    assert detect_language_hint("தமிழ் உரை") == "ta"
    assert detect_language_hint("ಕನ್ನಡ ಪಠ್ಯ") == "kn"

def test_amount_and_date_extraction():
    result = extract_entities("Sale consideration ₹ 45,00,000 dated 2024-12-31")
    assert "₹ 45,00,000" in result["amounts"]
    assert "2024-12-31" in result["dates"]
