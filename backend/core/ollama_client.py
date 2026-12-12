"""Client for communicating with the local Ollama daemon."""

from typing import Tuple, Optional, List, Dict, Any, AsyncGenerator
import os
import shutil
import json
import httpx

DEFAULT_OLLAMA_URL = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434")


def _get_candidate_urls(base_url: str) -> List[str]:
    """Return prioritized candidate URLs (127.0.0.1 first, then localhost)."""
    candidates = [base_url]
    if "127.0.0.1" in base_url:
        candidates.append(base_url.replace("127.0.0.1", "localhost"))
    elif "localhost" in base_url:
        candidates.insert(0, base_url.replace("localhost", "127.0.0.1"))
    return candidates


def check_ollama_installation() -> Tuple[bool, Optional[str]]:
    """
    Check if the Ollama executable exists in PATH or standard installation locations.
    Returns (is_installed, binary_path).
    """
    # 1. Check system PATH
    which_path = shutil.which("ollama")
    if which_path:
        return True, which_path

    # 2. Check standard Windows locations
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        os.path.join(local_app_data, "Programs", "Ollama", "ollama.exe"),
        r"C:\Program Files\Ollama\ollama.exe",
        os.path.expanduser(r"~\AppData\Local\Programs\Ollama\ollama.exe"),
    ]
    for path in candidates:
        if os.path.isfile(path):
            return True, path

    return False, None


async def check_ollama_service(base_url: str = DEFAULT_OLLAMA_URL) -> Tuple[bool, Optional[str]]:
    """
    Check if the Ollama background daemon is reachable and responding.
    Returns (is_running, version).
    """
    for url in _get_candidate_urls(base_url):
        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                resp = await client.get(f"{url}/api/version")
                if resp.status_code == 200:
                    data = resp.json()
                    return True, data.get("version", "running")
                # Fallback check
                resp = await client.get(f"{url}/api/tags")
                if resp.status_code == 200:
                    return True, "running"
        except Exception:
            continue
    return False, None


async def get_installed_models(base_url: str = DEFAULT_OLLAMA_URL) -> List[Dict[str, Any]]:
    """Fetch all locally downloaded models from Ollama."""
    for url in _get_candidate_urls(base_url):
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{url}/api/tags")
                if resp.status_code == 200:
                    data = resp.json()
                    models = []
                    for m in data.get("models", []):
                        details = m.get("details", {})
                        size_bytes = m.get("size", 0)
                        size_gb = round(size_bytes / (1024 ** 3), 2) if size_bytes else 0.0
                        models.append({
                            "name": m.get("name"),
                            "size_gb": size_gb,
                            "parameter_size": details.get("parameter_size", "unknown"),
                            "quantization_level": details.get("quantization_level", "unknown"),
                            "family": details.get("family", "unknown"),
                            "modified_at": m.get("modified_at", ""),
                        })
                    return models
        except Exception:
            continue
    return []


async def stream_chat_tokens(
    model: str,
    messages: List[Dict[str, str]],
    base_url: str = DEFAULT_OLLAMA_URL,
) -> AsyncGenerator[str, None]:
    """
    Send chat request to Ollama and yield token text as it streams in.
    """
    payload = {
        "model": model,
        "messages": messages,
        "stream": True,
        "options": {
            "num_predict": 1024,
        },
    }

    candidates = _get_candidate_urls(base_url)
    last_err = None

    for url in candidates:
        try:
            async with httpx.AsyncClient(timeout=180.0) as client:
                async with client.stream("POST", f"{url}/api/chat", json=payload) as response:
                    if response.status_code != 200:
                        err_text = await response.aread()
                        yield f"[Error from Ollama ({response.status_code}): {err_text.decode('utf-8', errors='ignore')}]"
                        return

                    async for line in response.aiter_lines():
                        if not line or not line.strip():
                            continue
                        try:
                            chunk = json.loads(line)
                            if chunk.get("error"):
                                yield f"[Error from Ollama: {chunk['error']}]"
                                return
                            msg = chunk.get("message", {})
                            content = msg.get("content", "")
                            if content:
                                yield content
                            if chunk.get("done", False):
                                break
                        except json.JSONDecodeError:
                            continue
            return
        except Exception as e:
            last_err = e
            continue

    yield f"[Error connecting to Ollama at {candidates}: {last_err}]"


async def chat_once(
    model: str,
    messages: List[Dict[str, str]],
    base_url: str = DEFAULT_OLLAMA_URL,
) -> str:
    """
    Execute a non-streaming chat completion against Ollama with candidate URL fallback.
    Raises RuntimeError if Ollama is unreachable or returns a non-200 response.
    """
    payload = {
        "model": model,
        "messages": messages,
        "stream": False,
    }
    candidates = _get_candidate_urls(base_url)
    last_err: Optional[Exception] = None

    for url in candidates:
        try:
            async with httpx.AsyncClient(timeout=180.0) as client:
                resp = await client.post(f"{url}/api/chat", json=payload)
                if resp.status_code != 200:
                    raise RuntimeError(
                        f"Ollama returned HTTP {resp.status_code}: {resp.text}"
                    )
                data = resp.json()
                if data.get("error"):
                    raise RuntimeError(f"Ollama error: {data['error']}")
                return data.get("message", {}).get("content", "")
        except RuntimeError:
            raise
        except Exception as exc:
            last_err = exc
            continue

    raise RuntimeError(f"Could not connect to Ollama at {candidates}: {last_err}")


async def stream_model_pull(
    model_name: str,
    base_url: str = DEFAULT_OLLAMA_URL,
) -> AsyncGenerator[Dict[str, Any], None]:
    """
    Trigger Ollama model download and yield progress dictionaries.
    Yields: {"status": "...", "completed": ..., "total": ..., "percent": ...}
    """
    payload = {"name": model_name, "stream": True}
    candidates = _get_candidate_urls(base_url)
    last_err: Optional[Exception] = None

    for url in candidates:
        try:
            async with httpx.AsyncClient(timeout=None) as client:
                async with client.stream("POST", f"{url}/api/pull", json=payload) as response:
                    if response.status_code != 200:
                        err_text = await response.aread()
                        yield {
                            "status": "error",
                            "error": f"Failed to pull model ({response.status_code}): {err_text.decode('utf-8', errors='ignore')}",
                            "done": False,
                        }
                        return

                    async for line in response.aiter_lines():
                        if not line or not line.strip():
                            continue
                        try:
                            data = json.loads(line)
                            if data.get("error"):
                                yield {
                                    "status": "error",
                                    "error": str(data["error"]),
                                    "done": False,
                                }
                                return

                            status = data.get("status", "")
                            completed = data.get("completed", 0)
                            total = data.get("total", 0)
                            percent = round((completed / total) * 100, 1) if total and total > 0 else 0.0

                            yield {
                                "status": status,
                                "completed": completed,
                                "total": total,
                                "percent": percent,
                                "done": status == "success",
                            }
                        except json.JSONDecodeError:
                            continue
            return
        except Exception as exc:
            last_err = exc
            continue

    yield {
        "status": "error",
        "error": f"Could not connect to Ollama at {candidates}: {last_err}",
        "done": False,
    }
