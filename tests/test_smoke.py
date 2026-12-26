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


def test_resumable_upload_round_trip():
    payload = b"SYNTRIX evidence test"
    import hashlib
    init = client.post("/api/uploads/init", json={
        "filename": "evidence.txt",
        "size": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(),
        "chunk_size": 262144
    })
    assert init.status_code == 200
    session_id = init.json()["session_id"]
    chunk = client.put(
        f"/api/uploads/{session_id}/chunks/0",
        content=payload,
        headers={"Content-Type": "application/octet-stream"}
    )
    assert chunk.status_code == 200
    complete = client.post(f"/api/uploads/{session_id}/complete")
    assert complete.status_code == 200
    doc_id = complete.json()["document_id"]
    detail = client.get(f"/api/documents/{doc_id}")
    assert detail.status_code == 200
    assert detail.json()["status"] == "processed"
    assert "SYNTRIX evidence test" in detail.json()["chunks"][0]["text"]
