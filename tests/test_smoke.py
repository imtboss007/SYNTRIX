from fastapi.testclient import TestClient
from app.main import app, classify_document, detect_language_hint, extract_entities, parse_financial_amounts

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
    job = client.get(f"/api/jobs/{doc_id}")
    assert job.status_code == 200
    assert job.json()["status"] == "completed"


def test_structured_synopsis_and_docx_export():
    payload = b"Loan amount INR 2500000 approved on 2025-04-10. Repayment starts 2025-05-10."
    import hashlib
    init = client.post("/api/uploads/init", json={
        "filename": "loan-terms.txt", "size": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(), "chunk_size": 262144
    })
    session_id = init.json()["session_id"]
    assert client.put(f"/api/uploads/{session_id}/chunks/0", content=payload).status_code == 200
    complete = client.post(f"/api/uploads/{session_id}/complete")
    assert complete.status_code == 200
    doc_id = complete.json()["document_id"]
    report = client.post("/api/synopsis/structured", json={"document_ids":[doc_id]})
    assert report.status_code == 200
    data = report.json()
    assert data["document_count"] == 1
    assert data["financial_figures"]
    assert data["timeline_candidates"]
    exported = client.post("/api/reports/synopsis.docx", json={"document_ids":[doc_id]})
    assert exported.status_code == 200
    assert exported.headers["content-type"].startswith("application/vnd.openxmlformats")
    assert exported.content[:2] == b"PK"

def test_additional_script_hints():
    assert detect_language_hint("മലയാളം") == "ml"
    assert detect_language_hint("ગુજરાતી") == "gu"
    assert detect_language_hint("ਪੰਜਾਬੀ") == "pa"


def test_financial_amount_normalization():
    from decimal import Decimal
    values = parse_financial_amounts("Loan principal INR 1.25 crore and interest ₹ 45,000")
    assert len(values) == 2
    principal = values[0]
    assert principal["label"] == "loan_principal"
    assert Decimal(principal["normalized_value"]) == Decimal("12500000.00")
    assert values[1]["currency"] == "INR"

def test_financial_reconciliation_flags_review_not_fact():
    import hashlib
    docs = []
    for name, text in [
        ("loan-a.txt", "Loan principal INR 10,00,000"),
        ("loan-b.txt", "Loan principal INR 12,00,000")
    ]:
        payload = text.encode()
        init = client.post("/api/uploads/init", json={
            "filename": name, "size": len(payload),
            "sha256": hashlib.sha256(payload).hexdigest(), "chunk_size": 262144
        })
        sid = init.json()["session_id"]
        assert client.put(f"/api/uploads/{sid}/chunks/0", content=payload).status_code == 200
        complete = client.post(f"/api/uploads/{sid}/complete")
        assert complete.status_code == 200
        docs.append(complete.json()["document_id"])
    result = client.post("/api/analysis/financial-reconciliation", json={"document_ids": docs})
    assert result.status_code == 200
    data = result.json()
    assert data["amount_candidate_count"] == 2
    assert len(data["potential_conflicts"]) == 1
    assert "not proof of contradiction" in data["potential_conflicts"][0]["warning"]


def test_professional_pdf_export():
    payload = b"Property valuation INR 85 lakh dated 2026-02-12"
    import hashlib
    init = client.post("/api/uploads/init", json={
        "filename": "valuation.txt", "size": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(), "chunk_size": 262144
    })
    sid = init.json()["session_id"]
    assert client.put(f"/api/uploads/{sid}/chunks/0", content=payload).status_code == 200
    complete = client.post(f"/api/uploads/{sid}/complete")
    assert complete.status_code == 200
    doc_id = complete.json()["document_id"]
    response = client.post("/api/reports/synopsis.pdf", json={"document_ids":[doc_id]})
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")


def test_csv_cell_provenance(tmp_path):
    from app.main import extract_text
    path=tmp_path/"ledger.csv"
    path.write_text("Date,Description,Amount\n2025-01-01,Loan principal,INR 100000\n",encoding="utf-8")
    chunks=extract_text(path,".csv")
    assert chunks[0]["cell_references"] is True
    assert "R2C3=INR 100000" in chunks[0]["text"]


def test_powerpoint_slide_extraction(tmp_path):
    from pptx import Presentation
    from pptx.util import Inches
    from app.main import extract_text
    path=tmp_path/"terms.pptx"
    presentation=Presentation()
    slide=presentation.slides.add_slide(presentation.slide_layouts[6])
    shape=slide.shapes.add_textbox(Inches(1),Inches(1),Inches(5),Inches(1))
    shape.text="Loan repayment terms"
    presentation.save(path)
    chunks=extract_text(path,".pptx")
    assert chunks[0]["location"]=="Slide 1"
    assert "Loan repayment terms" in chunks[0]["text"]
