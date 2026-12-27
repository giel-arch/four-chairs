import {
    buildCouncilPrompt,
    extractAssistantContent,
    MAX_QUESTION_CHARS,
    MODEL,
    parseCouncilResponse,
    SYSTEM_PROMPT,
    sanitizeHistory,
    shareText,
    validateQuestion,
} from "./council-logic.js";

const API_URL = "https://gen.pollinations.ai/v1/chat/completions";
const STORAGE_KEY = "four-chairs:v1:history";
const REQUEST_TIMEOUT_MS = 45_000;

class AppError extends Error {
    constructor(code, message) {
        super(message);
        this.name = "AppError";
        this.code = code;
    }
}

const dom = {};
let apiKey = null;
let busy = false;
let history = [];
let currentResult = null;
let currentQuestion = "";
let toastTimer = null;

function byId(id) {
    return document.getElementById(id);
}

function cacheDom() {
    Object.assign(dom, {
        connectWrap: document.querySelector(".connect-wrap"),
        form: byId("ask-form"),
        input: byId("question-input"),
        count: byId("question-count"),
        error: byId("form-error"),
        connectBanner: byId("connect-banner"),
        askButton: byId("ask-button"),
        askLabel: byId("ask-label"),
        statusPanel: byId("status-panel"),
        statusText: byId("status-text"),
        result: byId("result"),
        resultQuestion: byId("result-question"),
        voiceGrid: byId("voice-grid"),
        synthesisHeadline: byId("synthesis-headline"),
        synthesisNext: byId("synthesis-next"),
        shareButton: byId("share-button"),
        againButton: byId("again-button"),
        historyList: byId("history-list"),
        historyCount: byId("history-count"),
        toast: byId("toast"),
    });
}

function loadHistory() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        history = sanitizeHistory(raw ? JSON.parse(raw) : []);
    } catch {
        history = [];
    }
}

function saveHistory() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch {
        // History is a convenience; the council still works without storage.
    }
}

function setError(message) {
    dom.error.hidden = !message;
    dom.error.textContent = message;
    if (message) dom.input.setAttribute("aria-invalid", "true");
    else dom.input.removeAttribute("aria-invalid");
}

function setBusy(next) {
    busy = next;
    dom.askButton.disabled = next;
    dom.askLabel.textContent = next
        ? "The table is thinking…"
        : "Convene the council";
    dom.statusPanel.hidden = !next;
    if (next) {
        dom.statusText.textContent =
            "Four different angles, one table. This usually takes a few seconds.";
    }
}

function renderCount() {
    dom.count.textContent = `${dom.input.value.length} / ${MAX_QUESTION_CHARS}`;
}

function renderConnection() {
    dom.connectBanner.hidden = Boolean(apiKey);
}

function renderHistory() {
    dom.historyCount.textContent = String(history.length);
    if (history.length === 0) {
        const empty = document.createElement("p");
        empty.className = "history-empty";
        empty.textContent =
            "Questions you ask are kept in this browser, ready for another look.";
        dom.historyList.replaceChildren(empty);
        return;
    }
    const items = history.map((entry) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "history-item";
        const question = document.createElement("span");
        question.textContent = entry.question;
        const meta = document.createElement("small");
        meta.textContent = entry.savedAt
            ? new Date(entry.savedAt).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
              })
            : "Saved question";
        button.append(question, meta);
        button.addEventListener("click", () => {
            dom.input.value = entry.question;
            renderCount();
            showResult(entry.question, entry.result, false);
        });
        return button;
    });
    dom.historyList.replaceChildren(...items);
}

function renderVoices(voices) {
    const cards = voices.map((voice) => {
        const card = document.createElement("article");
        card.className = "voice-card";
        card.dataset.tone = voice.id;

        const head = document.createElement("div");
        head.className = "voice-head";

        const seat = document.createElement("span");
        seat.className = `seat seat-${voice.id}`;
        seat.setAttribute("aria-hidden", "true");
        seat.textContent = voice.initial;

        const title = document.createElement("div");
        const name = document.createElement("h3");
        name.textContent = voice.name;
        const role = document.createElement("p");
        role.textContent = voice.role;
        title.append(name, role);
        head.append(seat, title);

        const answer = document.createElement("p");
        answer.textContent = voice.answer;
        card.append(head, answer);
        return card;
    });
    dom.voiceGrid.replaceChildren(...cards);
}

function showResult(question, result, save = true) {
    currentQuestion = question;
    currentResult = result;
    dom.resultQuestion.textContent = question;
    renderVoices(result.voices);
    dom.synthesisHeadline.textContent = result.synthesis.headline;
    dom.synthesisNext.textContent = result.synthesis.nextStep;
    dom.statusPanel.hidden = true;
    dom.result.hidden = false;

    if (save) {
        history = [
            { question, result, savedAt: Date.now() },
            ...history.filter((entry) => entry.question !== question),
        ].slice(0, 5);
        saveHistory();
        renderHistory();
    }

    dom.result.scrollIntoView({ behavior: "smooth", block: "start" });
}

function highlightConnect() {
    window.scrollTo({ top: 0, behavior: "smooth" });
    dom.connectWrap.classList.remove("pulse-attention");
    void dom.connectWrap.offsetWidth;
    dom.connectWrap.classList.add("pulse-attention");
    window.setTimeout(
        () => dom.connectWrap.classList.remove("pulse-attention"),
        1000,
    );
}

function errorDetail(payload) {
    const raw =
        payload?.error?.message ??
        payload?.message ??
        payload?.error_description;
    return typeof raw === "string" ? raw : "";
}

async function requestCouncil(question) {
    if (!apiKey) {
        throw new AppError(
            "connect",
            "Connect Pollinations first — use Connect Pollinations in the header.",
        );
    }
    const options = {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            model: MODEL,
            max_tokens: 900,
            temperature: 0.8,
            reasoning_effort: "low",
            response_format: { type: "json_object" },
            messages: [
                { role: "system", content: SYSTEM_PROMPT },
                { role: "user", content: buildCouncilPrompt(question) },
            ],
        }),
    };
    if (typeof AbortSignal.timeout === "function") {
        options.signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    }

    let response;
    try {
        response = await fetch(API_URL, options);
    } catch (error) {
        throw new AppError(
            "network",
            error?.name === "TimeoutError" || error?.name === "AbortError"
                ? "The council took too long to answer. Try again."
                : "Could not reach Pollinations. Check your connection and try again.",
        );
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        const detail = errorDetail(payload);
        if (response.status === 401 || response.status === 403) {
            throw new AppError(
                "auth",
                "Pollinations rejected this key. Disconnect and connect again.",
            );
        }
        if (response.status === 402) {
            throw new AppError(
                "balance",
                detail || "Not enough Pollinations balance for this request.",
            );
        }
        if (response.status === 429) {
            throw new AppError(
                "rate",
                detail ||
                    "Rate limited by Pollinations. Wait a moment and try again.",
            );
        }
        throw new AppError(
            "api",
            detail || `Pollinations returned HTTP ${response.status}.`,
        );
    }

    try {
        return parseCouncilResponse(extractAssistantContent(payload));
    } catch {
        throw new AppError(
            "invalid",
            "The council's reply was incomplete. Try convening it again.",
        );
    }
}

async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    let question;
    try {
        question = validateQuestion(dom.input.value);
    } catch (error) {
        setError(error.message);
        dom.input.focus();
        return;
    }
    if (!apiKey) {
        setError(
            "Connect Pollinations first — use Connect Pollinations in the header.",
        );
        highlightConnect();
        return;
    }

    dom.input.value = question;
    renderCount();
    setBusy(true);
    try {
        const result = await requestCouncil(question);
        showResult(question, result);
    } catch (error) {
        setError(error.message || "Something went wrong. Try again.");
    } finally {
        setBusy(false);
    }
}

async function copyText(text) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // Fall through to the older copy path.
    }
    try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand("copy");
        area.remove();
        return copied;
    } catch {
        return false;
    }
}

async function handleShare() {
    if (!currentResult) return;
    const copied = await copyText(shareText(currentQuestion, currentResult));
    showToast(
        copied
            ? "The table's note is on your clipboard"
            : "Could not copy the note",
    );
}

function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(
        () => dom.toast.classList.remove("is-visible"),
        2600,
    );
}

function setApiKey(key) {
    const next = typeof key === "string" && key.length > 0 ? key : null;
    if (next === apiKey) return;
    apiKey = next;
    renderConnection();
}

async function setupConnect() {
    try {
        await customElements.whenDefined("polli-connect");
        const widget = document.querySelector("polli-connect");
        if (!widget) return;
        const sync = () =>
            setApiKey(typeof widget.apiKey === "string" ? widget.apiKey : null);
        widget.addEventListener("change", sync);
        sync();
        let attempts = 0;
        const timer = window.setInterval(() => {
            attempts += 1;
            if (widget.apiKey) {
                sync();
                window.clearInterval(timer);
            } else if (attempts >= 20) {
                window.clearInterval(timer);
            }
        }, 250);
    } catch {
        // The connect script is optional until the visitor tries to submit.
    }
}

function bindEvents() {
    dom.form.addEventListener("submit", handleSubmit);
    dom.input.addEventListener("input", () => {
        renderCount();
        if (!dom.error.hidden) setError("");
    });
    for (const chip of document.querySelectorAll("[data-example]")) {
        chip.addEventListener("click", () => {
            dom.input.value = chip.dataset.example ?? "";
            renderCount();
            setError("");
            dom.input.focus();
        });
    }
    dom.shareButton.addEventListener("click", handleShare);
    dom.againButton.addEventListener("click", () => {
        dom.result.hidden = true;
        dom.input.value = "";
        renderCount();
        setError("");
        dom.input.focus();
        dom.form.scrollIntoView({ behavior: "smooth", block: "center" });
    });
}

function init() {
    cacheDom();
    bindEvents();
    loadHistory();
    renderHistory();
    renderCount();
    renderConnection();
    setupConnect();
}

init();
