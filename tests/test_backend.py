"""Unit tests for backend diagnostics, recommender, SQLite database, memory, and FastAPI endpoints."""

import asyncio
import json
import pytest
import uuid
from fastapi.testclient import TestClient

from backend.core.system_info import get_system_hardware, determine_hardware_tier
from backend.core.recommender import get_recommendations, MODEL_CATALOG
from backend.core.ollama_client import check_ollama_installation, stream_model_pull
from backend.core.db import (
    create_or_update_conversation,
    get_all_conversations,
    get_conversation_messages,
    save_message,
    delete_conversation_by_id,
    add_user_memory,
    get_all_memories,
    delete_user_memory,
)
import backend.main as backend_main
from backend.main import app


def test_determine_hardware_tier():
    """Verify hardware tier categorization logic."""
    assert determine_hardware_tier(4.0) == "LIGHT"
    assert determine_hardware_tier(7.0) == "LIGHT"
    assert determine_hardware_tier(8.0) == "MEDIUM"
    assert determine_hardware_tier(16.0) == "MEDIUM"
    assert determine_hardware_tier(32.0) == "STRONG"
    assert determine_hardware_tier(64.0) == "STRONG"


def test_get_system_hardware():
    """Verify hardware diagnostic inspection returns required fields."""
    hw = get_system_hardware()
    assert "ram_total_gb" in hw
    assert hw["ram_total_gb"] > 0
    assert "ram_available_gb" in hw
    assert "cpu_physical_cores" in hw
    assert hw["cpu_physical_cores"] >= 1
    assert "cpu_model" in hw
    assert "hardware_tier" in hw
    assert hw["hardware_tier"] in ["LIGHT", "MEDIUM", "STRONG"]


def test_recommender():
    """Verify model recommendations evaluate properly against hardware."""
    mock_hw = {
        "ram_total_gb": 16.0,
        "ram_available_gb": 10.0,
        "hardware_tier": "MEDIUM",
    }
    result = get_recommendations(mock_hw)
    assert result["tier"] == "MEDIUM"
    assert "summary" in result
    assert len(result["models"]) == len(MODEL_CATALOG)

    small_model = next(m for m in result["models"] if m["id"] == "llama3.2:3b")
    assert small_model["suitability"] == "optimal"
    assert small_model["badge_color"] == "green"


def test_ollama_binary_detection():
    """Verify that Ollama binary check runs without error."""
    installed, path = check_ollama_installation()
    assert isinstance(installed, bool)
    if installed:
        assert path is not None


def test_db_persistence_and_messages():
    """Verify SQLite persistence for conversations and messages."""
    test_id = str(uuid.uuid4())
    create_or_update_conversation(test_id, "Test Chat Session", "qwen2.5:3b")
    save_message(test_id, "user", "Hello SQLite")
    save_message(test_id, "assistant", "Hello! Stored safely.")

    convs = get_all_conversations()
    found = next((c for c in convs if c["id"] == test_id), None)
    assert found is not None
    assert found["title"] == "Test Chat Session"

    msgs = get_conversation_messages(test_id)
    assert len(msgs) == 2
    assert msgs[0]["content"] == "Hello SQLite"
    assert msgs[1]["content"] == "Hello! Stored safely."

    # Clean up
    delete_conversation_by_id(test_id)


def test_db_frontier_memories():
    """Verify long-term persistent user memories in SQLite."""
    mem = add_user_memory("User develops in Python and TypeScript", "skills")
    assert "id" in mem
    assert mem["fact"] == "User develops in Python and TypeScript"

    all_mems = get_all_memories()
    found = next((m for m in all_mems if m["id"] == mem["id"]), None)
    assert found is not None

    # Clean up
    delete_user_memory(mem["id"])
    assert not any(m["id"] == mem["id"] for m in get_all_memories())


def test_api_status_endpoint():
    """Test /api/status endpoint."""
    client = TestClient(app)
    response = client.get("/api/status")
    assert response.status_code == 200
    data = response.json()
    assert "ollama_installed" in data
    assert "service_running" in data


def test_api_hardware_endpoint():
    """Test /api/hardware endpoint."""
    client = TestClient(app)
    response = client.get("/api/hardware")
    assert response.status_code == 200
    data = response.json()
    assert "ram_total_gb" in data
    assert "hardware_tier" in data


def test_api_recommendations_endpoint():
    """Test /api/recommendations endpoint."""
    client = TestClient(app)
    response = client.get("/api/recommendations")
    assert response.status_code == 200
    data = response.json()
    assert "tier" in data
    assert "models" in data
    assert len(data["models"]) > 0


def test_api_models_endpoint():
    """Test /api/models endpoint."""
    client = TestClient(app)
    response = client.get("/api/models")
    assert response.status_code == 200
    data = response.json()
    assert "models" in data
    assert isinstance(data["models"], list)


def test_api_memories_endpoints():
    """Test /api/memories GET, POST, DELETE endpoints."""
    client = TestClient(app)

    # 1. Create memory
    post_res = client.post("/api/memories", json={"fact": "User prefers concise answers", "category": "preferences"})
    assert post_res.status_code == 200
    created = post_res.json()["memory"]
    mem_id = created["id"]

    # 2. Get memories
    get_res = client.get("/api/memories")
    assert get_res.status_code == 200
    mems = get_res.json()["memories"]
    assert any(m["id"] == mem_id for m in mems)

    # 3. Delete memory
    del_res = client.delete(f"/api/memories/{mem_id}")
    assert del_res.status_code == 200

    # 4. Confirm deleted
    get_res2 = client.get("/api/memories")
    assert not any(m["id"] == mem_id for m in get_res2.json()["memories"])


def test_health_endpoint():
    """Verify /health returns healthy status."""
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "healthy"


def test_api_chat_client_session_id_no_fk_crash(monkeypatch):
    """Verify passing a client-generated unseen session_id does not trigger SQLite FK failure."""
    async def mock_chat_once(model, messages):
        return "Mocked local reply"

    monkeypatch.setattr(backend_main, "chat_once", mock_chat_once)

    client = TestClient(app)
    custom_session = f"session_{uuid.uuid4()}"
    res = client.post(
        "/api/chat",
        json={
            "message": "Hello from client ID",
            "model": "qwen2.5-coder:7b",
            "session_id": custom_session,
            "stream": False,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["session_id"] == custom_session
    assert data["response"] == "Mocked local reply"

    msgs = get_conversation_messages(custom_session)
    assert len(msgs) == 2
    assert msgs[0]["content"] == "Hello from client ID"
    assert msgs[1]["content"] == "Mocked local reply"

    del_res = client.delete(f"/api/sessions/{custom_session}")
    assert del_res.status_code == 200


def test_api_chat_stream_error_not_persisted(monkeypatch):
    """Verify streaming transport error messages are not persisted to SQLite chat history."""
    async def mock_stream_chat_tokens(model, messages):
        yield "[Error connecting to Ollama at ['http://127.0.0.1:11434']: Connection refused]"

    monkeypatch.setattr(backend_main, "stream_chat_tokens", mock_stream_chat_tokens)

    client = TestClient(app)
    session_id = f"session_{uuid.uuid4()}"
    res = client.post(
        "/api/chat",
        json={
            "message": "Test error isolation",
            "model": "qwen2.5-coder:7b",
            "session_id": session_id,
            "stream": True,
        },
    )
    assert res.status_code == 200
    assert "[DONE]" in res.text

    msgs = get_conversation_messages(session_id)
    assert len(msgs) == 1
    assert msgs[0]["role"] == "user"

    delete_conversation_by_id(session_id)


def test_api_extract_text_txt_and_validation():
    """Verify stateless /api/extract-text handles valid TXT and rejects invalid/empty uploads."""
    client = TestClient(app)

    res_ok = client.post(
        "/api/extract-text",
        files={"file": ("sample.txt", b"LocalMind offline test content", "text/plain")},
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["filename"] == "sample.txt"
    assert "LocalMind offline test content" in res_ok.json()["text"]

    res_bad_ext = client.post(
        "/api/extract-text",
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
    )
    assert res_bad_ext.status_code == 400

    res_empty = client.post(
        "/api/extract-text",
        files={"file": ("empty.txt", b"   ", "text/plain")},
    )
    assert res_empty.status_code == 400


def test_stream_model_pull_error_propagation(monkeypatch):
    """Verify Ollama NDJSON error chunks during model pull yield error status."""
    import backend.core.ollama_client as oc

    class DummyStreamResp:
        status_code = 200

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def aiter_lines(self):
            yield json.dumps({"error": "pull model manifest: file does not exist"})

    class DummyClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        def stream(self, *args, **kwargs):
            return DummyStreamResp()

    monkeypatch.setattr(oc.httpx, "AsyncClient", DummyClient)

    async def collect():
        return [chunk async for chunk in stream_model_pull("nonexistent:model")]

    chunks = asyncio.run(collect())
    assert len(chunks) == 1
    assert chunks[0]["status"] == "error"
    assert "file does not exist" in chunks[0]["error"]
