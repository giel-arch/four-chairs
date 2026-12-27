import assert from "node:assert/strict";
import test from "node:test";
import {
    buildCouncilPrompt,
    extractAssistantContent,
    MAX_QUESTION_CHARS,
    parseCouncilResponse,
    sanitizeHistory,
    shareText,
    VOICES,
    validateQuestion,
} from "../council-logic.js";

const validResponse = () => ({
    voices: VOICES.map((voice) => ({
        id: voice.id,
        answer: `${voice.name} says something useful about the question.`,
    })),
    synthesis: {
        headline: "Start smaller than you think",
        next_step: "Write down the one cost you are avoiding, then test it.",
    },
});

test("validateQuestion trims, collapses whitespace and enforces the limits", () => {
    assert.equal(
        validateQuestion("  Should   I move\nfor this job?  "),
        "Should I move for this job?",
    );
    assert.throws(() => validateQuestion("too short"), /at least 12/);
    assert.throws(
        () => validateQuestion("a".repeat(MAX_QUESTION_CHARS + 1)),
        /280 characters or fewer/,
    );
});

test("buildCouncilPrompt names every chair and quotes the question", () => {
    const prompt = buildCouncilPrompt("Should I take the smaller job?");
    assert.match(prompt, /Should I take the smaller job\?/);
    for (const voice of VOICES) {
        assert.match(prompt, new RegExp(voice.name));
        assert.match(prompt, new RegExp(voice.id));
    }
});

test("extractAssistantContent reads string and multipart content", () => {
    assert.equal(
        extractAssistantContent({
            choices: [{ message: { content: "hello" } }],
        }),
        "hello",
    );
    assert.equal(
        extractAssistantContent({
            choices: [
                {
                    message: {
                        content: [{ text: "hello " }, { text: "there" }],
                    },
                },
            ],
        }),
        "hello there",
    );
    assert.equal(extractAssistantContent(null), "");
});

test("parseCouncilResponse maps the four voices and synthesis", () => {
    const result = parseCouncilResponse(JSON.stringify(validResponse()));
    assert.deepEqual(
        result.voices.map((voice) => voice.id),
        ["mara", "silas", "june", "theo"],
    );
    assert.equal(result.voices[0].name, "Mara");
    assert.equal(result.synthesis.headline, "Start smaller than you think");
    assert.match(result.synthesis.nextStep, /one cost/);
});

test("parseCouncilResponse accepts fenced JSON and rejects incomplete answers", () => {
    const fenced = `\`\`\`json\n${JSON.stringify(validResponse())}\n\`\`\``;
    assert.equal(
        parseCouncilResponse(fenced).synthesis.nextStep,
        "Write down the one cost you are avoiding, then test it.",
    );

    const missingVoice = validResponse();
    missingVoice.voices = missingVoice.voices.slice(0, 3);
    assert.throws(
        () => parseCouncilResponse(JSON.stringify(missingVoice)),
        /missing answer from theo/,
    );

    const missingSynthesis = validResponse();
    missingSynthesis.synthesis = {};
    assert.throws(
        () => parseCouncilResponse(JSON.stringify(missingSynthesis)),
        /missing synthesis headline/,
    );
});

test("parseCouncilResponse rejects non-object JSON", () => {
    assert.throws(() => parseCouncilResponse("[]"), /not an object/);
    assert.throws(() => parseCouncilResponse(""), /empty response/);
    assert.throws(() => parseCouncilResponse("not json"), /Unexpected token/);
});

test("shareText includes the question, all voices and the next step", () => {
    const text = shareText(
        "Should I take the smaller job?",
        parseCouncilResponse(JSON.stringify(validResponse())),
    );
    assert.match(text, /Four Chairs/);
    assert.match(text, /Should I take the smaller job\?/);
    assert.match(text, /Mara \(The Pragmatist\)/);
    assert.match(text, /Theo \(The Long View\)/);
    assert.match(text, /The table agrees: Start smaller/);
    assert.match(text, /Next step: Write down/);
});

test("sanitizeHistory drops malformed entries and keeps the newest five", () => {
    const good = parseCouncilResponse(JSON.stringify(validResponse()));
    const value = [
        ...Array.from({ length: 7 }, (_, index) => ({
            question: `Question number ${index} is long enough?`,
            result: good,
            savedAt: index,
        })),
        { question: "no", result: good },
        { question: "A valid question but no result" },
        null,
    ];
    const history = sanitizeHistory(value);
    assert.equal(history.length, 5);
    assert.equal(history[0].question, "Question number 0 is long enough?");
    assert.equal(history[4].question, "Question number 4 is long enough?");
});

test("sanitizeHistory returns an empty list for non-arrays", () => {
    assert.deepEqual(sanitizeHistory(null), []);
    assert.deepEqual(sanitizeHistory({}), []);
});
