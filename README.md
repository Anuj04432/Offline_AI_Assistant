# LocalMind — Offline AI Assistant

A private, **ChatGPT-style AI assistant** powered by **Ollama**, a lightweight **FastAPI** backend, SQLite persistent memory, and a pure **HTML5 / CSS3 / Vanilla JS** web interface.

Models run **100% locally on your own device** (CPU/GPU/RAM). Even when deployed to a live web link (such as Render), the hosted site connects directly from the visitor's browser to the visitor's own local Ollama daemon—zero server GPUs required.

---

## Features

- **100% Local Model Execution**: Runs downloaded Ollama models (`qwen2.5-coder:7b`, `llama3.2`, `mistral`, `gemma`, `phi3`, etc.) directly on your hardware.
- **Dual-Mode Architecture**:
  - **Local Mode (`python backend/main.py`)**: FastAPI proxies to `127.0.0.1:11434` with zero CORS setup, `psutil` hardware inspection, and SQLite (`localmind.db`) chat/memory persistence.
  - **Live Web / Render Mode**: Automatically detects remote hosting, skips server-side checks, and probes the visitor's local Ollama daemon directly with browser-local session and memory storage.
- **Hardware-Aware Model Recommender**: Inspects RAM & CPU cores and classifies curated models into **Optimal (Green)**, **Compatible (Yellow)**, or **High RAM Demand (Red)** with live download progress bars.
- **Two-Tier Persistent Memory**: Multi-turn session context plus cross-session long-term user memories managed in the **Memory Manager** modal.
- **Document Attachments**: Attach `.txt` or `.pdf` files directly in chat to summarize and analyze documents with real-time token streaming.

---

## Project Structure

```text
offline_Ai_chatbot/
├── backend/
│   ├── main.py                # FastAPI server, SSE chat, document extraction, static mount
│   ├── requirements.txt       # Minimal backend dependencies
│   └── core/
│       ├── db.py              # SQLite persistence (conversations, messages, memories)
│       ├── ollama_client.py   # IPv4-first Ollama client with streaming & pull helpers
│       ├── recommender.py     # Hardware-tier model recommendation engine
│       └── system_info.py     # RAM, CPU, and GPU diagnostics
├── frontend/
│   ├── index.html             # Responsive single-page UI & modals
│   ├── style.css              # Dark theme layout & onboarding cards
│   └── script.js              # Dual-tier probing, SSE/NDJSON streaming, Markdown/HLJS
├── tests/
│   └── test_backend.py        # Pytest suite for core modules and API endpoints
├── render.yaml                # One-click Render Free Tier Blueprint
├── pyproject.toml             # Python >=3.11 package metadata
├── .python-version            # Local Python version (3.11)
└── requirements.txt           # Root dependencies for Render & testing
```

---

## Local Setup & Running

### 1. Install Ollama
Download and install Ollama from [https://ollama.com](https://ollama.com), then pull at least one model:

```bash
ollama pull qwen2.5-coder:7b
# or a lighter model:
ollama pull llama3.2:3b
```

### 2. Install Python Dependencies
Requires **Python 3.11+**:

```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate

pip install -r requirements.txt
```

### 3. Run LocalMind Locally

```bash
python backend/main.py
```

Open **[http://localhost:8000](http://localhost:8000)** in your browser.

---

## Live Web Deployment (Render Free Tier)

1. Push this repository to GitHub and deploy via **`render.yaml`** on Render (Python Free Tier).
2. Because each visitor's models run on **their own laptop** (`http://127.0.0.1:11434`), visitors using the live HTTPS URL should allow browser access to their local Ollama daemon once:
   - **Windows (PowerShell)**:
     ```powershell
     [System.Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS', '*', 'User')
     ```
     Then **quit Ollama from the Windows system tray** and reopen it.
   - **macOS / Linux**:
     ```bash
     export OLLAMA_ORIGINS="*"
     ollama serve
     ```

---

## Running Tests

```bash
pytest tests/test_backend.py -v
```

---

## License

MIT License — Author: Anuj Wagmore ([GitHub](https://github.com/Anuj04432))
