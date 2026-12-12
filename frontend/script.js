document.addEventListener('DOMContentLoaded', () => {
    // Configure marked (highlight.js is applied safely post-render in highlightCodeBlocks)
    if (typeof marked !== 'undefined') {
        marked.setOptions({ breaks: true });
    }

    // Default local Ollama endpoint on visitor's machine (prefer IPv4 127.0.0.1 on Windows)
    const DEFAULT_OLLAMA_ENDPOINT = 'http://127.0.0.1:11434';
    let ollamaEndpoint = localStorage.getItem('localmind_ollama_endpoint') || DEFAULT_OLLAMA_ENDPOINT;
    let connectionMode = 'direct_client'; // 'backend_proxy' (FastAPI host) or 'direct_client' (Render / standalone)
    let backendDefaultModel = null;

    // DOM Elements
    const messageInput = document.getElementById('messageInput');
    const sendBtn = document.getElementById('sendBtn');
    const fileUploadBtn = document.getElementById('fileUploadBtn');
    const hiddenFileInput = document.getElementById('hiddenFileInput');
    const chatContainer = document.getElementById('chatContainer');
    const welcomeScreen = document.getElementById('welcomeScreen');
    const messagesWrapper = document.getElementById('messagesWrapper');
    const newChatBtn = document.getElementById('newChatBtn');
    const historyList = document.getElementById('historyList');
    const modelSelect = document.getElementById('modelSelect');
    const headerModelTitle = document.getElementById('headerModelTitle');
    const menuToggle = document.getElementById('menuToggle');
    const sidebar = document.getElementById('sidebar');
    const connectionLed = document.getElementById('connectionLed');
    const connectionStatus = document.getElementById('connectionStatus');
    const systemSpecsPill = document.getElementById('systemSpecsPill');
    const specsSummaryText = document.getElementById('specsSummaryText');
    const refreshBtn = document.getElementById('refreshBtn');
    const exploreModelsBtn = document.getElementById('exploreModelsBtn');
    const backToChatBtn = document.getElementById('backToChatBtn');

    // View Containers
    const ollamaInstallView = document.getElementById('ollamaInstallView');
    const ollamaServiceView = document.getElementById('ollamaServiceView');
    const noModelsView = document.getElementById('noModelsView');
    const chatView = document.getElementById('chatView');

    // Onboarding buttons
    const recheckInstallBtn = document.getElementById('recheckInstallBtn');
    const retryServiceBtn = document.getElementById('retryServiceBtn');

    // Filter tabs
    const tabRecommended = document.getElementById('tabRecommended');
    const tabAll = document.getElementById('tabAll');

    // Memory Modal Elements
    const manageMemoryBtn = document.getElementById('manageMemoryBtn');
    const memoryModal = document.getElementById('memoryModal');
    const closeMemoryModalBtn = document.getElementById('closeMemoryModalBtn');
    const newMemoryInput = document.getElementById('newMemoryInput');
    const saveMemoryBtn = document.getElementById('saveMemoryBtn');
    const memoryList = document.getElementById('memoryList');

    // Settings Modal Elements
    const endpointSettingsBtn = document.getElementById('endpointSettingsBtn');
    const endpointModal = document.getElementById('endpointModal');
    const closeEndpointModalBtn = document.getElementById('closeEndpointModalBtn');
    const endpointInput = document.getElementById('endpointInput');
    const saveEndpointBtn = document.getElementById('saveEndpointBtn');

    let currentSessionId = null;
    let installedModels = [];
    let allCatalogModels = [];
    let activeCatalogFilter = 'recommended';
    let isGenerating = false;
    let localSpecs = null;

    // =====================================================================
    // VIEW ROUTING & UTILS
    // =====================================================================

    function showView(viewId) {
        const views = [ollamaInstallView, ollamaServiceView, noModelsView, chatView];
        views.forEach(v => {
            if (v) v.style.display = 'none';
        });

        const active = document.getElementById(viewId);
        if (active) {
            active.style.display = 'flex';
        }

        if (viewId === 'chatView') {
            scrollToBottom();
        }
    }

    function scrollToBottom() {
        requestAnimationFrame(() => {
            if (chatContainer) {
                chatContainer.scrollTop = chatContainer.scrollHeight;
            }
        });
    }

    function setConnectionState(state, label) {
        connectionLed.className = 'led';
        if (state === 'online') {
            connectionLed.classList.add('online');
            connectionStatus.textContent = label || 'LOCAL OLLAMA ONLINE';
        } else if (state === 'warning') {
            connectionStatus.textContent = label || 'OFFLINE / BLOCKED';
        } else {
            connectionLed.classList.add('offline');
            connectionStatus.textContent = label || 'NOT DETECTED';
        }
    }

    function badgeForModel(name) {
        if (!name) return 'Local';
        const n = name.toLowerCase();
        if (n.includes('coder')) return 'Code';
        if (n.includes('qwen')) return 'Fast';
        if (n.includes('mistral')) return 'Fast';
        if (n.includes('llama')) return 'Smart';
        if (n.includes('deepseek')) return 'Reason';
        if (n.includes('phi')) return 'Light';
        if (n.includes('gemma')) return 'Precise';
        return 'Local';
    }

    function formatBytes(bytes) {
        if (!bytes || bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    }

    // Inspect user's client hardware via navigator API
    function detectClientHardware() {
        const cores = navigator.hardwareConcurrency || 4;
        const memoryGb = navigator.deviceMemory || 8; // Available in Chromium
        let tier = 'MEDIUM';
        if (memoryGb < 7) tier = 'LIGHT';
        else if (memoryGb > 16) tier = 'STRONG';

        localSpecs = {
            ram_total_gb: memoryGb,
            cpu_physical_cores: cores,
            cpu_logical_cores: cores,
            hardware_tier: tier,
        };

        if (systemSpecsPill && specsSummaryText) {
            systemSpecsPill.style.display = 'flex';
            specsSummaryText.textContent = `${memoryGb} GB RAM (Est.) • ${cores} Cores • Tier ${tier}`;
        }
    }

    // =====================================================================
    // LOCAL DEVICE OLLAMA PROBING (CLIENT-SIDE)
    // =====================================================================

    function escapeHtml(text) {
        if (text === null || text === undefined) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function highlightCodeBlocks(container) {
        if (typeof hljs === 'undefined' || !container) return;
        container.querySelectorAll('pre code').forEach((block) => {
            block.removeAttribute('data-highlighted');
            hljs.highlightElement(block);
        });
    }

    function handleModelsLoaded(version) {
        setConnectionState('online', `ONLINE (${version || 'Ready'})`);

        if (backToChatBtn) {
            backToChatBtn.style.display = installedModels.length > 0 ? 'inline-flex' : 'none';
        }

        if (installedModels.length === 0) {
            showView('noModelsView');
            modelSelect.innerHTML = '<option value="">No local models</option>';
            headerModelTitle.innerHTML = `No Models <span class="model-badge">Download One</span>`;
            renderHardwareAndRecommendations();
            return;
        }

        // Populate models dropdown
        modelSelect.innerHTML = '';
        installedModels.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m;
            opt.textContent = m;
            modelSelect.appendChild(opt);
        });

        const savedModel = localStorage.getItem('localmind_selected_model');
        let selectedModel = installedModels[0];
        if (savedModel && installedModels.includes(savedModel)) {
            selectedModel = savedModel;
        } else if (backendDefaultModel && installedModels.includes(backendDefaultModel)) {
            selectedModel = backendDefaultModel;
        }

        modelSelect.value = selectedModel;
        localStorage.setItem('localmind_selected_model', selectedModel);
        headerModelTitle.innerHTML = `${escapeHtml(selectedModel)} <span class="model-badge">${badgeForModel(selectedModel)}</span>`;

        showView('chatView');
        renderSavedSessions();
    }

    async function checkProviderStatus() {
        setConnectionState('warning', 'PROBING LOCAL...');
        detectClientHardware();

        const isLocalOrigin = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

        // TIER 1: Try local Backend API ONLY when served from a local origin.
        // On hosted URLs (e.g. Render), /api/status inspects the cloud container, NOT the visitor's laptop!
        if (isLocalOrigin) {
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 3000);
                const statusResp = await fetch('/api/status', {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: controller.signal
                });
                clearTimeout(timeoutId);

                if (statusResp.ok) {
                    const statusData = await statusResp.json();
                    if (statusData.service_running) {
                        connectionMode = 'backend_proxy';

                        // Fetch models from backend proxy
                        const modelsResp = await fetch('/api/models');
                        if (modelsResp.ok) {
                            const mData = await modelsResp.json();
                            installedModels = mData.models || [];
                            backendDefaultModel = mData.default_model || null;
                        }

                        // Fetch accurate hardware specs from backend (psutil)
                        try {
                            const hwResp = await fetch('/api/hardware');
                            if (hwResp.ok) {
                                localSpecs = await hwResp.json();
                                if (systemSpecsPill && specsSummaryText) {
                                    systemSpecsPill.style.display = 'flex';
                                    specsSummaryText.textContent = `${localSpecs.ram_total_gb} GB RAM • ${localSpecs.cpu_logical_cores} Cores • Tier ${localSpecs.hardware_tier}`;
                                }
                            }
                        } catch (e) {}

                        handleModelsLoaded(`Backend: ${statusData.version || 'vReady'}`);
                        return;
                    } else if (statusData.ollama_installed === false) {
                        setConnectionState('offline', 'OLLAMA NOT INSTALLED');
                        showView('ollamaInstallView');
                        headerModelTitle.innerHTML = `Ollama <span class="model-badge">Not Installed</span>`;
                        return;
                    }
                }
            } catch (e) {
                // Backend not reachable locally, fall back to direct client probing
            }
        }

        // TIER 2: Direct Client Probing (for Render / live web links / standalone browser mode)
        const candidates = [ollamaEndpoint, 'http://127.0.0.1:11434', 'http://localhost:11434'];
        const uniqueCandidates = [...new Set(candidates.filter(Boolean))];

        for (const candidate of uniqueCandidates) {
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 2500);

                const resp = await fetch(`${candidate}/api/tags`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: controller.signal
                });
                clearTimeout(timeoutId);

                if (resp.ok) {
                    const data = await resp.json();
                    ollamaEndpoint = candidate;
                    localStorage.setItem('localmind_ollama_endpoint', candidate);
                    connectionMode = 'direct_client';
                    backendDefaultModel = null;
                    installedModels = (data.models || []).map(m => m.name);

                    let version = 'Ready';
                    try {
                        const vController = new AbortController();
                        const vTimeout = setTimeout(() => vController.abort(), 1500);
                        const vResp = await fetch(`${candidate}/api/version`, { signal: vController.signal });
                        clearTimeout(vTimeout);
                        if (vResp.ok) {
                            const vData = await vResp.json();
                            version = `v${vData.version}`;
                        }
                    } catch (ve) {}

                    handleModelsLoaded(version);
                    return;
                }
            } catch (err) {
                // Try next candidate
            }
        }

        // TIER 3: Local daemon could not be reached directly
        console.warn('Could not connect to Ollama via local backend proxy or direct connection.');
        setConnectionState('warning', 'NOT DETECTED / CORS');
        showView('ollamaServiceView');
        headerModelTitle.innerHTML = `Local Ollama <span class="model-badge">Offline</span>`;
    }

    // =====================================================================
    // CATALOG & RECOMMENDATIONS (RUNNING LOCALLY ON USER'S CAPACITY)
    // =====================================================================

    const STATIC_CATALOG = [
        {
            id: "llama3.2:1b",
            name: "Llama 3.2 (1B)",
            download_size: "1.3 GB",
            min_ram_gb: 4.0,
            recommended_ram_gb: 6.0,
            tag: "Light",
            description: "Ultra-compact and ultra-fast. Runs smoothly on any laptop with low memory footprint.",
            pull_command: "ollama run llama3.2:1b"
        },
        {
            id: "llama3.2:3b",
            name: "Llama 3.2 (3B)",
            download_size: "2.0 GB",
            min_ram_gb: 6.0,
            recommended_ram_gb: 8.0,
            tag: "Smart",
            description: "Meta's lightweight powerhouse. Crisp reasoning, summaries, and everyday chat.",
            pull_command: "ollama run llama3.2:3b"
        },
        {
            id: "qwen2.5:3b",
            name: "Qwen 2.5 (3B)",
            download_size: "1.9 GB",
            min_ram_gb: 6.0,
            recommended_ram_gb: 8.0,
            tag: "Fast",
            description: "Fast inference and strong multilingual abilities with low resource demand.",
            pull_command: "ollama run qwen2.5:3b"
        },
        {
            id: "qwen2.5-coder:7b",
            name: "Qwen 2.5 Coder (7B)",
            download_size: "4.7 GB",
            min_ram_gb: 8.0,
            recommended_ram_gb: 12.0,
            tag: "Code",
            description: "The gold standard for local coding, refactoring, and technical explanations.",
            pull_command: "ollama run qwen2.5-coder:7b"
        },
        {
            id: "llama3.1:8b",
            name: "Llama 3.1 (8B)",
            download_size: "4.7 GB",
            min_ram_gb: 8.0,
            recommended_ram_gb: 12.0,
            tag: "Smart",
            description: "Top-tier open-weights general intelligence model from Meta.",
            pull_command: "ollama run llama3.1:8b"
        },
        {
            id: "mistral:7b",
            name: "Mistral (7B)",
            download_size: "4.1 GB",
            min_ram_gb: 8.0,
            recommended_ram_gb: 12.0,
            tag: "Fast",
            description: "Reliable, snappy, and very popular for general conversation.",
            pull_command: "ollama run mistral:7b"
        },
        {
            id: "gemma2:9b",
            name: "Gemma 2 (9B)",
            download_size: "5.5 GB",
            min_ram_gb: 10.0,
            recommended_ram_gb: 16.0,
            tag: "Precise",
            description: "Google's high-precision model known for factual accuracy and depth.",
            pull_command: "ollama run gemma2:9b"
        },
        {
            id: "qwen2.5-coder:14b",
            name: "Qwen 2.5 Coder (14B)",
            download_size: "9.0 GB",
            min_ram_gb: 16.0,
            recommended_ram_gb: 24.0,
            tag: "Power",
            description: "Heavyweight coding model for complex multi-file development. Requires 16GB+ RAM.",
            pull_command: "ollama run qwen2.5-coder:14b"
        }
    ];

    function renderHardwareAndRecommendations() {
        const specsGrid = document.getElementById('specsGrid');
        const summaryText = document.getElementById('hardwareSummaryText');

        if (backToChatBtn) {
            backToChatBtn.style.display = installedModels.length > 0 ? 'inline-flex' : 'none';
        }

        const userRam = localSpecs ? localSpecs.ram_total_gb : 8.0;
        const userCores = localSpecs ? localSpecs.cpu_physical_cores : 4;
        const userTier = localSpecs ? localSpecs.hardware_tier : 'MEDIUM';

        if (specsGrid) {
            specsGrid.innerHTML = `
                <div class="spec-card">
                    <span class="spec-val">${userRam} GB</span>
                    <span class="spec-label">Detected Device RAM</span>
                </div>
                <div class="spec-card">
                    <span class="spec-val">${userCores} Cores</span>
                    <span class="spec-label">CPU Cores</span>
                </div>
                <div class="spec-card">
                    <span class="spec-val">${escapeHtml(userTier)}</span>
                    <span class="spec-label">Hardware Tier</span>
                </div>
                <div class="spec-card">
                    <span class="spec-val" style="font-size: 13px; word-break: break-all;">${escapeHtml(ollamaEndpoint)}</span>
                    <span class="spec-label">Ollama Host Target</span>
                </div>
            `;
        }

        if (summaryText) {
            summaryText.innerHTML = `
                <strong>Running on your device: Models will be downloaded directly to your computer and executed on your ${userRam} GB RAM.</strong><br>
                <span style="font-size: 12px; color: var(--text-secondary); margin-top: 4px; display: inline-block;">
                    <i class="fa-solid fa-circle-info"></i> Green badges indicate models that will run smoothly with your available memory.
                </span>
            `;
        }

        // Score models against visitor RAM
        allCatalogModels = STATIC_CATALOG.map(m => {
            const copy = Object.assign({}, m);
            if (userRam >= m.recommended_ram_gb) {
                copy.suitability = 'optimal';
                copy.badge_color = 'green';
                copy.badge_label = 'Optimal';
            } else if (userRam >= m.min_ram_gb) {
                copy.suitability = 'compatible';
                copy.badge_color = 'yellow';
                copy.badge_label = 'Compatible';
            } else {
                copy.suitability = 'heavy';
                copy.badge_color = 'red';
                copy.badge_label = 'High RAM Demand';
            }
            return copy;
        });

        filterAndDisplayModels();
    }

    function filterAndDisplayModels() {
        const modelsGrid = document.getElementById('recommendedModelsGrid');
        if (!modelsGrid) return;

        let filtered = allCatalogModels;
        if (activeCatalogFilter === 'recommended') {
            filtered = allCatalogModels.filter(m => m.suitability === 'optimal' || m.suitability === 'compatible');
        }

        const userRam = localSpecs ? localSpecs.ram_total_gb : 8.0;

        modelsGrid.innerHTML = '';
        filtered.forEach(model => {
            const card = document.createElement('div');
            card.className = 'model-card';

            const isAlreadyInstalled = installedModels.some(m =>
                m === model.id ||
                m.startsWith(model.id + '-') ||
                m === `${model.id}:latest`
            );

            card.innerHTML = `
                <div class="model-card-top">
                    <div class="model-card-title">
                        <h4>${model.name}</h4>
                        <span class="badge badge-${model.badge_color}">${model.badge_label}</span>
                    </div>
                    <div class="model-meta-row">
                        <span><i class="fa-solid fa-download"></i> ${model.download_size}</span>
                        <span><i class="fa-solid fa-memory"></i> ${model.min_ram_gb}GB+ RAM</span>
                        <span><i class="fa-solid fa-tag"></i> ${model.tag}</span>
                    </div>
                    <p class="model-desc">${model.description}</p>
                    <div style="margin-top: 10px; font-size: 11px; font-family: var(--font-mono); color: var(--text-secondary); background: var(--bg-color); padding: 6px 10px; border-radius: 4px; border: 1px solid var(--border-color);">
                        <i class="fa-solid fa-calculator"></i> RAM Math: Requires ${model.recommended_ram_gb}GB | Your Device: ${userRam}GB (${model.suitability.toUpperCase()})
                    </div>
                </div>

                <div class="model-card-actions">
                    ${isAlreadyInstalled ? `
                        <button class="btn secondary-btn" disabled style="opacity: 0.7; justify-content: center;">
                            <i class="fa-solid fa-check"></i> Installed on Device
                        </button>
                    ` : `
                        <button class="download-model-btn" data-model="${model.id}">
                            <i class="fa-solid fa-cloud-arrow-down"></i> Pull to My Machine (${model.download_size})
                        </button>
                        <div class="download-progress-container" id="prog-${model.id.replace(/[:.]/g, '-')}" style="display: none;">
                            <div class="download-progress-bar">
                                <div class="progress-fill" style="width: 0%;"></div>
                            </div>
                            <div class="progress-text">Connecting to local daemon...</div>
                        </div>
                    `}

                    <div class="copy-cmd-row">
                        <code>${model.pull_command}</code>
                        <button class="copy-btn" title="Copy CLI Command" onclick="navigator.clipboard.writeText('${model.pull_command}')">
                            <i class="fa-regular fa-copy"></i>
                        </button>
                    </div>
                </div>
            `;

            const dlBtn = card.querySelector('.download-model-btn');
            if (dlBtn) {
                dlBtn.addEventListener('click', () => {
                    const progContainer = card.querySelector(`#prog-${model.id.replace(/[:.]/g, '-')}`);
                    downloadModel(model.id, dlBtn, progContainer);
                });
            }

            modelsGrid.appendChild(card);
        });
    }

    // Local download via Backend Proxy (/api/pull) or direct Ollama daemon
    async function downloadModel(modelId, btn, progressContainer) {
        btn.classList.add('downloading');
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Pulling locally...`;
        if (progressContainer) progressContainer.style.display = 'block';

        const fill = progressContainer ? progressContainer.querySelector('.progress-fill') : null;
        const text = progressContainer ? progressContainer.querySelector('.progress-text') : null;

        try {
            const pullUrl = (connectionMode === 'backend_proxy') ? '/api/pull' : `${ollamaEndpoint}/api/pull`;
            const pullBody = (connectionMode === 'backend_proxy')
                ? JSON.stringify({ model: modelId })
                : JSON.stringify({ name: modelId, stream: true });

            const response = await fetch(pullUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: pullBody,
            });

            if (!response.ok) {
                throw new Error(`Download service returned HTTP ${response.status}`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';
            let pullError = null;

            const processPullLine = (rawLine) => {
                if (!rawLine.trim()) return;
                try {
                    const chunk = JSON.parse(rawLine);
                    if (chunk.error || chunk.status === 'error') {
                        pullError = chunk.error || 'Model download failed';
                        return;
                    }
                    const status = chunk.status || '';
                    const completed = chunk.completed || 0;
                    const total = chunk.total || 0;
                    const pct = chunk.percent !== undefined ? Math.round(chunk.percent) : ((total > 0) ? Math.round((completed / total) * 100) : 0);

                    if (fill && pct > 0) fill.style.width = `${pct}%`;
                    if (text) {
                        if (total > 0) {
                            text.textContent = `${status} ${pct}% (${formatBytes(completed)} / ${formatBytes(total)})`;
                        } else {
                            text.textContent = status;
                        }
                    }

                    if (status === 'success' || chunk.done) {
                        if (text) text.textContent = 'Pull Complete! Loading model...';
                        if (fill) fill.style.width = '100%';
                    }
                } catch (e) {}
            };

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop();

                for (const line of lines) {
                    processPullLine(line);
                    if (pullError) break;
                }
                if (pullError) break;
            }
            if (!pullError && buffer.trim()) {
                processPullLine(buffer);
            }

            if (pullError) {
                throw new Error(pullError);
            }

            btn.innerHTML = `<i class="fa-solid fa-circle-check"></i> Downloaded!`;
            setTimeout(async () => {
                await checkProviderStatus();
            }, 1000);

        } catch (err) {
            console.error('Local pull error:', err);
            btn.classList.remove('downloading');
            btn.innerHTML = `<i class="fa-solid fa-rotate-left"></i> Retry`;
            if (text) text.textContent = `Error: ${err.message}. If on live link, ensure OLLAMA_ORIGINS="*" is set.`;
        }
    }

    // =====================================================================
    // CLIENT-SIDE STORAGE: PRIVATE SESSIONS & MEMORIES (100% PRIVATE)
    // =====================================================================

    function getStoredSessions() {
        try {
            return JSON.parse(localStorage.getItem('localmind_sessions') || '[]');
        } catch (e) {
            return [];
        }
    }

    function saveStoredSessions(sessions) {
        localStorage.setItem('localmind_sessions', JSON.stringify(sessions));
    }

    function getStoredMemories() {
        try {
            return JSON.parse(localStorage.getItem('localmind_memories') || '[]');
        } catch (e) {
            return [];
        }
    }

    function saveStoredMemories(memories) {
        localStorage.setItem('localmind_memories', JSON.stringify(memories));
    }

    async function fetchActiveMemories() {
        if (connectionMode === 'backend_proxy') {
            try {
                const resp = await fetch('/api/memories');
                if (resp.ok) {
                    const data = await resp.json();
                    return data.memories || [];
                }
            } catch (e) {}
        }
        return getStoredMemories();
    }

    async function renderSavedSessions() {
        let sessions = [];
        if (connectionMode === 'backend_proxy') {
            try {
                const resp = await fetch('/api/sessions');
                if (resp.ok) {
                    const data = await resp.json();
                    sessions = (data.sessions || []).map(s => ({
                        id: s.session_id,
                        title: s.title,
                        model: s.model
                    }));
                } else {
                    sessions = getStoredSessions();
                }
            } catch (e) {
                sessions = getStoredSessions();
            }
        } else {
            sessions = getStoredSessions();
        }

        historyList.innerHTML = '';

        if (sessions.length > 0) {
            sessions.forEach(session => {
                const li = document.createElement('li');
                li.className = 'history-item';
                if (session.id === currentSessionId) li.classList.add('active');
                li.innerHTML = `
                    <i class="fa-regular fa-message"></i>
                    <span>${escapeHtml(session.title)}</span>
                    <button class="delete-session-btn" title="Delete chat" data-id="${escapeHtml(session.id)}">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                `;

                li.addEventListener('click', (e) => {
                    if (e.target.closest('.delete-session-btn')) return;
                    loadSession(session.id);
                });

                const delBtn = li.querySelector('.delete-session-btn');
                delBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    deleteSession(session.id);
                });

                historyList.appendChild(li);
            });
        } else {
            historyList.innerHTML = '<div class="empty-log">No sessions logged yet</div>';
        }
    }

    async function loadSession(sessionId) {
        let messages = null;

        if (connectionMode === 'backend_proxy') {
            try {
                const resp = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`);
                if (resp.ok) {
                    const data = await resp.json();
                    messages = data.history || [];
                }
            } catch (e) {}
        }

        if (!messages) {
            const sessions = getStoredSessions();
            const found = sessions.find(s => s.id === sessionId);
            if (!found) return;
            messages = found.messages || [];
        }

        currentSessionId = sessionId;
        showView('chatView');

        welcomeScreen.style.display = 'none';
        messagesWrapper.style.display = 'flex';
        messagesWrapper.innerHTML = '';

        messages.forEach(msg => {
            if (msg.role !== 'system') {
                addMessageToUI(msg.role === 'assistant' ? parseMarkdown(msg.content) : msg.content, msg.role);
            }
        });

        scrollToBottom();
        await renderSavedSessions();
        if (window.innerWidth <= 768) sidebar.classList.remove('open');
    }

    async function deleteSession(sessionId) {
        if (connectionMode === 'backend_proxy') {
            try {
                await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
            } catch (e) {}
        }

        let sessions = getStoredSessions();
        sessions = sessions.filter(s => s.id !== sessionId);
        saveStoredSessions(sessions);

        if (currentSessionId === sessionId) {
            currentSessionId = null;
            welcomeScreen.style.display = 'flex';
            messagesWrapper.style.display = 'none';
            messagesWrapper.innerHTML = '';
        }
        await renderSavedSessions();
    }

    function parseMarkdown(text) {
        if (typeof marked === 'undefined') {
            return escapeHtml(text).replace(/\n/g, '<br>');
        }
        const renderer = new marked.Renderer();
        renderer.html = (tokenOrHtml) => {
            const raw = typeof tokenOrHtml === 'string'
                ? tokenOrHtml
                : (tokenOrHtml && (tokenOrHtml.raw || tokenOrHtml.text)) || '';
            return escapeHtml(raw);
        };
        return marked.parse(text, { renderer });
    }

    function addMessageToUI(content, sender) {
        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${sender}`;
        const isAssistant = sender === 'assistant';
        const avatarLabel = isAssistant ? 'AI' : 'U';
        const renderedContent = isAssistant
            ? content
            : escapeHtml(content).replace(/\n/g, '<br>');

        messageDiv.innerHTML = `
            <div class="message-inner">
                <div class="message-avatar">${avatarLabel}</div>
                <div class="message-content">${renderedContent}</div>
            </div>
        `;

        messagesWrapper.appendChild(messageDiv);
        if (isAssistant) {
            highlightCodeBlocks(messageDiv);
        }
        scrollToBottom();
        return messageDiv;
    }

    function createAssistantStreamingMessage() {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'message assistant';
        messageDiv.innerHTML = `
            <div class="message-inner">
                <div class="message-avatar">AI</div>
                <div class="message-content"><span class="typing-cursor">▋</span></div>
            </div>
        `;
        messagesWrapper.appendChild(messageDiv);
        scrollToBottom();
        return messageDiv.querySelector('.message-content');
    }

    // =====================================================================
    // HYBRID STREAMING CHAT (BACKEND PROXY OR DIRECT CLIENT OLLAMA)
    // =====================================================================

    async function sendMessage(text, displayTitle = null) {
        if (isGenerating) return;
        isGenerating = true;

        const selectedModel = modelSelect.value;
        if (!selectedModel) {
            addMessageToUI('Please select an installed model first.', 'assistant');
            isGenerating = false;
            return;
        }

        // Initialize session cache locally (and sync session ID with backend if local server mode)
        let sessions = getStoredSessions();
        let session = sessions.find(s => s.id === currentSessionId);
        const titleSource = displayTitle || text;
        if (!session) {
            currentSessionId = currentSessionId || ('session_' + Date.now());
            session = {
                id: currentSessionId,
                title: titleSource.slice(0, 30) + (titleSource.length > 30 ? '...' : ''),
                model: selectedModel,
                updated_at: new Date().toISOString(),
                messages: []
            };
            sessions.unshift(session);
        }

        // Add user turn to local session history
        session.messages.push({ role: 'user', content: text });
        session.updated_at = new Date().toISOString();
        saveStoredSessions(sessions);
        await renderSavedSessions();

        const contentEl = createAssistantStreamingMessage();
        let fullResponse = '';

        if (connectionMode === 'backend_proxy') {
            try {
                const response = await fetch('/api/chat', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        message: text,
                        model: selectedModel,
                        session_id: currentSessionId,
                        stream: true
                    }),
                });

                if (!response.ok) {
                    throw new Error(`Backend returned HTTP ${response.status}`);
                }

                const reader = response.body.getReader();
                const decoder = new TextDecoder('utf-8');
                let buffer = '';

                const processSseLine = (rawLine) => {
                    const trimmed = rawLine.trim();
                    if (!trimmed || !trimmed.startsWith('data:')) return;
                    const eventData = trimmed.slice(5).trim();
                    if (eventData === '[DONE]') return;

                    try {
                        const parsed = JSON.parse(eventData);
                        if (parsed.type === 'token' && parsed.token) {
                            fullResponse += parsed.token;
                            contentEl.innerHTML = parseMarkdown(fullResponse) + '<span class="typing-cursor">▋</span>';
                            scrollToBottom();
                        } else if (parsed.type === 'meta' && parsed.session_id) {
                            currentSessionId = parsed.session_id;
                            session.id = currentSessionId;
                        }
                    } catch (pe) {}
                };

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop();

                    for (const line of lines) {
                        processSseLine(line);
                    }
                }
                if (buffer.trim()) {
                    processSseLine(buffer);
                }

                contentEl.innerHTML = parseMarkdown(fullResponse);
                highlightCodeBlocks(contentEl);
                scrollToBottom();

                session.messages.push({ role: 'assistant', content: fullResponse });
                saveStoredSessions(sessions);
                await renderSavedSessions();

            } catch (err) {
                console.warn('Backend proxy chat failed, trying direct local connection:', err);
                await streamDirectChat(text, selectedModel, session, sessions, contentEl);
            } finally {
                isGenerating = false;
            }
        } else {
            await streamDirectChat(text, selectedModel, session, sessions, contentEl);
            isGenerating = false;
        }
    }

    async function streamDirectChat(text, selectedModel, session, sessions, contentEl) {
        // Build system prompt with Frontier Memories
        const memories = await fetchActiveMemories();
        let memoryInstruction = '';
        if (memories.length > 0) {
            const memoryLines = memories.map(m => `- ${m.fact}`).join('\n');
            memoryInstruction = `\n\n[Persistent Long-Term Memories about the User & Preferences]:\n${memoryLines}\nUse these memories to maintain context and personalization across chats.`;
        }

        const baseSystemPrompt = "You are LocalMind, an intelligent offline AI assistant running locally on the user's computer. Answer clearly, accurately, and concisely.";
        const fullSystemPrompt = baseSystemPrompt + memoryInstruction;

        // Build conversation turns for Ollama
        const ollamaMessages = [
            { role: 'system', content: fullSystemPrompt },
            ...session.messages
        ];

        let fullResponse = '';

        try {
            // Direct call from browser to user's local Ollama endpoint
            const response = await fetch(`${ollamaEndpoint}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: selectedModel,
                    messages: ollamaMessages,
                    stream: true
                }),
            });

            if (!response.ok) {
                throw new Error(`Local Ollama returned HTTP ${response.status}`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';

            const processOllamaLine = (rawLine) => {
                if (!rawLine.trim()) return;
                try {
                    const chunk = JSON.parse(rawLine);
                    if (chunk.error) {
                        throw new Error(chunk.error);
                    }
                    const token = chunk.message ? chunk.message.content : '';
                    if (token) {
                        fullResponse += token;
                        contentEl.innerHTML = parseMarkdown(fullResponse) + '<span class="typing-cursor">▋</span>';
                        scrollToBottom();
                    }
                } catch (e) {
                    if (e instanceof SyntaxError) return;
                    throw e;
                }
            };

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop();

                for (const line of lines) {
                    processOllamaLine(line);
                }
            }
            if (buffer.trim()) {
                processOllamaLine(buffer);
            }

            // Finish stream
            contentEl.innerHTML = parseMarkdown(fullResponse);
            highlightCodeBlocks(contentEl);
            scrollToBottom();

            // Save assistant turn
            session.messages.push({ role: 'assistant', content: fullResponse });
            saveStoredSessions(sessions);
            await renderSavedSessions();

        } catch (err) {
            console.error('Chat execution error:', err);
            contentEl.innerHTML = `
                <div style="color: #eb5757; background: rgba(235, 87, 87, 0.1); padding: 12px; border-radius: 8px; border: 1px solid rgba(235, 87, 87, 0.3);">
                    <strong><i class="fa-solid fa-triangle-exclamation"></i> Could not reach local model at ${escapeHtml(ollamaEndpoint)}</strong><br>
                    <span style="font-size: 13px; color: var(--text-secondary); margin-top: 4px; display: inline-block;">
                        ${escapeHtml(err.message)}. If running from a live web link, ensure you have enabled <code>OLLAMA_ORIGINS="*"</code> in your local terminal, or start the local server with <code>python backend/main.py</code>.
                    </span>
                </div>
            `;
        }
    }

    function handleSend() {
        const text = messageInput.value.trim();
        if (!text || isGenerating) return;

        welcomeScreen.style.display = 'none';
        messagesWrapper.style.display = 'flex';

        addMessageToUI(text, 'user');

        messageInput.value = '';
        messageInput.style.height = 'auto';
        sendBtn.classList.remove('active');
        sendBtn.setAttribute('disabled', 'true');

        sendMessage(text);
    }

    async function handleFileAttachment(e) {
        const file = e.target.files && e.target.files[0];
        if (!file || isGenerating) return;
        e.target.value = '';

        const lowerName = file.name.toLowerCase();
        if (!lowerName.endsWith('.txt') && !lowerName.endsWith('.pdf')) {
            welcomeScreen.style.display = 'none';
            messagesWrapper.style.display = 'flex';
            addMessageToUI('Only `.pdf` and `.txt` documents are supported.', 'assistant');
            return;
        }

        if (!modelSelect.value) {
            welcomeScreen.style.display = 'none';
            messagesWrapper.style.display = 'flex';
            addMessageToUI('Please connect to Ollama and select a model before attaching a document.', 'assistant');
            return;
        }

        welcomeScreen.style.display = 'none';
        messagesWrapper.style.display = 'flex';

        try {
            let extractedText = '';
            if (lowerName.endsWith('.txt')) {
                extractedText = (await file.text()).slice(0, 8000);
            } else {
                const formData = new FormData();
                formData.append('file', file);
                const resp = await fetch('/api/extract-text', {
                    method: 'POST',
                    body: formData
                });
                if (!resp.ok) {
                    let detail = `Server returned HTTP ${resp.status}`;
                    try {
                        const errJson = await resp.json();
                        if (errJson.detail) detail = errJson.detail;
                    } catch (je) {}
                    throw new Error(detail);
                }
                const data = await resp.json();
                extractedText = (data.text || '').slice(0, 8000);
            }

            if (!extractedText.trim()) {
                addMessageToUI(`The file "${escapeHtml(file.name)}" appears to be empty or unreadable.`, 'assistant');
                return;
            }

            const userLabel = `[Attached document: ${file.name}]`;
            const promptText = `I attached the document '${file.name}'. Summarize it briefly and ask how you can assist with it.\n\n--- Document Content ---\n${extractedText}`;
            addMessageToUI(userLabel, 'user');
            await sendMessage(promptText, userLabel);
        } catch (err) {
            console.error('File attachment error:', err);
            addMessageToUI(`Failed to process "${escapeHtml(file.name)}": ${escapeHtml(err.message)}`, 'assistant');
        }
    }

    // =====================================================================
    // PERSISTENT FRONTIER MEMORY MANAGEMENT (SQLITE + CLIENT FALLBACK)
    // =====================================================================

    async function renderMemories() {
        const memories = await fetchActiveMemories();
        memoryList.innerHTML = '';

        if (memories.length > 0) {
            memories.forEach(mem => {
                const item = document.createElement('div');
                item.className = 'memory-item';
                item.innerHTML = `
                    <span>${escapeHtml(mem.fact)}</span>
                    <button class="memory-del-btn" title="Delete memory" data-id="${escapeHtml(mem.id)}">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                `;
                item.querySelector('.memory-del-btn').addEventListener('click', () => {
                    deleteMemory(mem.id);
                });
                memoryList.appendChild(item);
            });
        } else {
            memoryList.innerHTML = '<div class="empty-memory">No memories saved yet. Add a preference above to test cross-session memory!</div>';
        }
    }

    async function addMemory(fact) {
        const cleanFact = fact.trim();
        if (!cleanFact) return;

        if (connectionMode === 'backend_proxy') {
            try {
                const resp = await fetch('/api/memories', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fact: cleanFact, category: 'general' })
                });
                if (resp.ok) {
                    newMemoryInput.value = '';
                    await renderMemories();
                    return;
                }
            } catch (e) {}
        }

        const memories = getStoredMemories();
        memories.unshift({
            id: 'mem_' + Date.now(),
            fact: cleanFact,
            created_at: new Date().toISOString()
        });
        saveStoredMemories(memories);
        newMemoryInput.value = '';
        await renderMemories();
    }

    async function deleteMemory(memId) {
        if (connectionMode === 'backend_proxy') {
            try {
                await fetch(`/api/memories/${encodeURIComponent(memId)}`, { method: 'DELETE' });
            } catch (e) {}
        }

        let memories = getStoredMemories();
        memories = memories.filter(m => m.id !== memId);
        saveStoredMemories(memories);
        await renderMemories();
    }

    // =====================================================================
    // EVENT LISTENERS & WIRING
    // =====================================================================

    messageInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = (this.scrollHeight) + 'px';
        if (this.value.trim() !== '') {
            sendBtn.classList.add('active');
            sendBtn.removeAttribute('disabled');
        } else {
            sendBtn.classList.remove('active');
            sendBtn.setAttribute('disabled', 'true');
        }
    });

    messageInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (this.value.trim() !== '') handleSend();
        }
    });

    sendBtn.addEventListener('click', () => {
        if (messageInput.value.trim() !== '') handleSend();
    });

    if (fileUploadBtn && hiddenFileInput) {
        fileUploadBtn.addEventListener('click', () => {
            hiddenFileInput.click();
        });
        hiddenFileInput.addEventListener('change', handleFileAttachment);
    }

    newChatBtn.addEventListener('click', () => {
        currentSessionId = null;
        welcomeScreen.style.display = 'flex';
        messagesWrapper.style.display = 'none';
        messagesWrapper.innerHTML = '';
        showView('chatView');
        renderSavedSessions();
        if (window.innerWidth <= 768) sidebar.classList.remove('open');
    });

    modelSelect.addEventListener('change', (e) => {
        const sel = e.target.value;
        if (sel) {
            localStorage.setItem('localmind_selected_model', sel);
            headerModelTitle.innerHTML = `${escapeHtml(sel)} <span class="model-badge">${badgeForModel(sel)}</span>`;
        }
    });

    menuToggle.addEventListener('click', () => sidebar.classList.toggle('open'));
    if (recheckInstallBtn) recheckInstallBtn.addEventListener('click', checkProviderStatus);
    if (retryServiceBtn) retryServiceBtn.addEventListener('click', checkProviderStatus);
    if (refreshBtn) refreshBtn.addEventListener('click', checkProviderStatus);

    // Hardware Hub Navigation
    if (exploreModelsBtn) {
        exploreModelsBtn.addEventListener('click', () => {
            showView('noModelsView');
            renderHardwareAndRecommendations();
            if (window.innerWidth <= 768) sidebar.classList.remove('open');
        });
    }

    if (backToChatBtn) {
        backToChatBtn.addEventListener('click', () => {
            showView('chatView');
        });
    }

    // Catalog filter tabs
    if (tabRecommended && tabAll) {
        tabRecommended.addEventListener('click', () => {
            tabRecommended.classList.add('active');
            tabAll.classList.remove('active');
            activeCatalogFilter = 'recommended';
            filterAndDisplayModels();
        });

        tabAll.addEventListener('click', () => {
            tabAll.classList.add('active');
            tabRecommended.classList.remove('active');
            activeCatalogFilter = 'all';
            filterAndDisplayModels();
        });
    }

    // Memory Modal Wiring
    if (manageMemoryBtn && memoryModal) {
        manageMemoryBtn.addEventListener('click', () => {
            memoryModal.style.display = 'flex';
            renderMemories();
            if (window.innerWidth <= 768) sidebar.classList.remove('open');
        });
    }

    if (closeMemoryModalBtn && memoryModal) {
        closeMemoryModalBtn.addEventListener('click', () => {
            memoryModal.style.display = 'none';
        });
    }

    if (memoryModal) {
        memoryModal.addEventListener('click', (e) => {
            if (e.target === memoryModal) {
                memoryModal.style.display = 'none';
            }
        });
    }

    if (saveMemoryBtn && newMemoryInput) {
        saveMemoryBtn.addEventListener('click', () => {
            addMemory(newMemoryInput.value);
        });

        newMemoryInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                addMemory(newMemoryInput.value);
            }
        });
    }

    // Endpoint Settings Modal Wiring
    if (endpointSettingsBtn && endpointModal) {
        endpointSettingsBtn.addEventListener('click', () => {
            endpointInput.value = ollamaEndpoint;
            endpointModal.style.display = 'flex';
            if (window.innerWidth <= 768) sidebar.classList.remove('open');
        });
    }

    if (closeEndpointModalBtn && endpointModal) {
        closeEndpointModalBtn.addEventListener('click', () => {
            endpointModal.style.display = 'none';
        });
    }

    if (endpointModal) {
        endpointModal.addEventListener('click', (e) => {
            if (e.target === endpointModal) {
                endpointModal.style.display = 'none';
            }
        });
    }

    if (saveEndpointBtn && endpointInput) {
        saveEndpointBtn.addEventListener('click', () => {
            let val = endpointInput.value.trim();
            if (!val) val = DEFAULT_OLLAMA_ENDPOINT;
            if (!/^https?:\/\//i.test(val)) {
                val = 'http://' + val;
            }
            if (val.endsWith('/')) val = val.slice(0, -1);
            ollamaEndpoint = val;
            localStorage.setItem('localmind_ollama_endpoint', ollamaEndpoint);
            endpointModal.style.display = 'none';
            checkProviderStatus();
        });
    }

    // =====================================================================
    // INITIALIZATION
    // =====================================================================
    checkProviderStatus();
});
