from fastapi.testclient import TestClient
from app.main import app

def test_health():
    client = TestClient(app)
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["product"] == "SYNTRIX"

def test_empty_search():
    client = TestClient(app)
    response = client.get("/api/search?q=unlikely-query-token")
    assert response.status_code == 200
    assert response.json()["results"] == []
