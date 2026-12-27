// Captures docs/four-chairs.png with Playwright.
//
// The app runs unchanged. The council endpoint returns a fixture answer and the
// account endpoints are stubbed so the connect widget shows its signed-in state
// without needing a secret in CI.
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.SCREENSHOT_PORT || 4173);
const baseUrl = `http://127.0.0.1:${port}/`;
const previewToken = "sk_screenshot_preview";
const question = "Should I move to a new city for a job I am not sure about?";
const council = {
    voices: [
        {
            id: "mara",
            answer: "Treat the move as a test, not a verdict. Price the worst case, ask whether the role can start remotely, and give yourself a ninety-day checkpoint. If the job disappoints, what would it cost to come back? That number, not the city's reputation, is the decision.",
        },
        {
            id: "silas",
            answer: "You are assuming the job is the real reason to move. Name what you want from the city itself, and what evidence would make you stay. Ask the hiring team why the role is open and who left it last. If the answers feel evasive now, distance will make them harder to read.",
        },
        {
            id: "june",
            answer: "A new city can hand you a life you cannot imagine from your current desk: new routines, new people, a shorter commute, a version of yourself that is less settled. You do not need certainty to accept a good experiment. You need enough savings to leave gracefully and enough curiosity to say yes.",
        },
        {
            id: "theo",
            answer: "People rarely regret the move they made carefully; they regret staying for a reason they never examined. Give this a year, not forever. Keep one friendship and one habit that do not depend on the job. In twelve months the question will be whether the city grew you, not whether the offer was perfect.",
        },
    ],
    synthesis: {
        headline: "Make the move reversible, then test it",
        next_step:
            "Before saying yes, ask for a start date ninety days out and write down your return plan and monthly budget.",
    },
};

function startServer() {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ["scripts/serve.mjs"], {
            cwd: root,
            env: { ...process.env, PORT: String(port) },
            stdio: ["ignore", "pipe", "inherit"],
        });
        const timer = setTimeout(() => {
            child.kill();
            reject(new Error("Static server did not start in time"));
        }, 10_000);
        child.stdout.on("data", (chunk) => {
            if (String(chunk).includes("preview")) {
                clearTimeout(timer);
                resolve(child);
            }
        });
        child.on("exit", (code) => {
            clearTimeout(timer);
            reject(new Error(`Static server exited early with code ${code}`));
        });
    });
}

const server = await startServer();
const launchOptions = {};
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) {
    launchOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
}
if (process.env.SCREENSHOT_NO_SANDBOX === "1") {
    launchOptions.chromiumSandbox = false;
    launchOptions.args = [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
    ];
}
const browser = await chromium.launch(launchOptions);
const pageErrors = [];
const externalRequests = [];

try {
    const context = await browser.newContext({
        viewport: { width: 1600, height: 900 },
        deviceScaleFactor: 1,
        colorScheme: "light",
    });
    const page = await context.newPage();

    page.on("pageerror", (error) => pageErrors.push(String(error)));
    page.on("console", (message) => {
        if (message.type() === "error") pageErrors.push(message.text());
    });
    page.on("request", (request) => {
        const url = request.url();
        if (!url.startsWith(baseUrl)) externalRequests.push(url);
    });

    await page.addInitScript((token) => {
        sessionStorage.setItem("polli::token", token);
    }, previewToken);

    await page.route(
        "https://gen.pollinations.ai/v1/chat/completions",
        async (route) => {
            const request = route.request();
            const body = request.postDataJSON();
            const authorization = request.headers().authorization || "";
            const messages = Array.isArray(body.messages) ? body.messages : [];
            const valid =
                request.method() === "POST" &&
                authorization === `Bearer ${previewToken}` &&
                body.model === "openai/gpt-5.4-nano" &&
                body.response_format?.type === "json_object" &&
                messages.length === 2 &&
                messages[0].role === "system" &&
                messages[1].role === "user" &&
                messages[1].content.includes(question);
            if (!valid) {
                await route.fulfill({
                    status: 400,
                    contentType: "application/json",
                    body: JSON.stringify({
                        error: { message: "Bad fixture request" },
                    }),
                });
                return;
            }
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    id: "chatcmpl_screenshot_preview",
                    object: "chat.completion",
                    model: "openai/gpt-5.4-nano",
                    choices: [
                        {
                            index: 0,
                            message: {
                                role: "assistant",
                                content: JSON.stringify(council),
                            },
                            finish_reason: "stop",
                        },
                    ],
                    usage: {
                        prompt_tokens: 420,
                        completion_tokens: 380,
                        total_tokens: 800,
                    },
                }),
            });
        },
    );

    await page.route(
        "https://enter.pollinations.ai/api/account/**",
        async (route) => {
            const pathname = new URL(route.request().url()).pathname;
            let payload = {};
            if (pathname.endsWith("/profile")) {
                payload = {
                    name: "giel-arch",
                    githubUsername: "giel-arch",
                    image: null,
                };
            } else if (pathname.endsWith("/key")) {
                payload = {
                    id: "key_screenshot_preview",
                    pollenBudget: 0.5,
                    permissions: {
                        models: ["openai/gpt-5.4-nano"],
                    },
                };
            } else if (pathname.endsWith("/balance")) {
                payload = {
                    accountBalance: { paid: 0.25, tier: 0.33 },
                };
            }
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(payload),
            });
        },
    );

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(
        (token) =>
            document.querySelector("polli-connect")?.apiKey === token &&
            document.getElementById("connect-banner")?.hidden === true,
        previewToken,
        { timeout: 20_000 },
    );

    await page.fill("#question-input", question);
    await page.click("#ask-button");
    await page.waitForSelector("#result:not([hidden])", { timeout: 15_000 });
    await page.waitForFunction(
        () => document.querySelectorAll(".voice-card").length === 4,
    );
    const headline = await page.textContent("#synthesis-headline");
    if (headline?.trim() !== council.synthesis.headline) {
        throw new Error(`Unexpected synthesis headline: ${headline}`);
    }

    // Let the scroll and entrance animations settle before capturing.
    await page.waitForTimeout(1200);
    await mkdir(new URL("../docs/", import.meta.url), { recursive: true });
    await page.screenshot({
        path: fileURLToPath(new URL("../docs/four-chairs.png", import.meta.url)),
        type: "png",
    });

    console.log("Question:", question);
    console.log("Voices:", council.voices.length);
    console.log(
        "External requests:",
        [...new Set(externalRequests.map((url) => new URL(url).host))].join(
            ", ",
        ),
    );
    if (pageErrors.length > 0) {
        throw new Error(`Page errors:\n${pageErrors.join("\n")}`);
    }
} finally {
    await browser.close();
    server.kill();
}
