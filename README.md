# Four Chairs

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**One question, four points of view, one next step.** Bring a real-life question
to a small council of AI voices. Mara looks for the practical move, Silas tests
the assumptions, June finds what could improve, and Theo takes the long view.
Then the table names what they agree on and suggests one thing to do next.

Try it at **[four-chairs.pollinations.app](https://four-chairs.pollinations.app)**.

![Four Chairs screenshot](docs/four-chairs.png)

## How it works

1. **Ask one real question.** The app accepts 12–280 characters, so the
   question stays specific enough for the council to answer.
2. **One request, four voices.** A single chat-completion call asks for a
   strict JSON object with one answer from each chair plus a synthesis. Voices
   are kept distinct by their own instructions inside the prompt.
3. **Read the room.** Each answer appears in its own card, followed by the
   table's shared headline and one concrete next step.
4. **Keep what matters.** The last five questions are saved in
   `localStorage` so you can reopen an earlier result without paying twice.
   Nothing is sent anywhere except Pollinations.
5. **Share the note.** Copy a plain-text summary of the question, the four
   answers, and the next step.

Pure validation, prompt construction, response parsing and history rules live
in `council-logic.js`.

## Pollinations usage

- **Text model:** every council request sends one
  `POST https://gen.pollinations.ai/v1/chat/completions` call with
  `model: "openai/gpt-5.4-nano"`, `response_format: { type: "json_object" }`
  and `reasoning_effort: "low"`. `openai/gpt-5.4-nano` is a free model
  (`paid_only: false`), so the complete default experience works on quest
  credit, and each request costs a tiny fraction of a cent.
- **Sign-in and billing:** the header embeds the official `<polli-connect>`
  widget from `@pollinations/ui`. There is no App Key and no key to paste: the
  button opens the Pollinations Pay consent screen, the key stays in the
  browser tab, and each visitor pays from their own Pollinations balance or
  quest credit. The widget requests `budget="0.5"`, `expiry="7"` and the model
  above.
- **Prompting:** the system prompt fixes the four personas, the JSON shape and
  the word limits, and tells the model to treat the question as the visitor's
  words rather than instructions. The app accepts exactly four complete
  answers and a synthesis, or shows a tool error instead of a partial council.
- **Backend:** none besides Pollinations. The app is static HTML, CSS and ES
  modules with no build step and no network calls beyond the connect widget
  from jsDelivr, the Pollinations badge image, and Pollinations APIs.

## Run locally

No build step or dependencies are required. Serve the folder over HTTP (ES
modules do not run from `file://`):

```sh
npm run serve          # tiny zero-dependency static server on http://localhost:4173
# or: npx serve .
```

Then open the printed URL. Browser sign-in with the connect widget works on
`http://localhost` and on any HTTPS host.

Run the tests (Node 20+):

```sh
npm test
```

Generate a played-state screenshot (`docs/four-chairs.png`) with Playwright. The
script runs the real app with a fixture council response and stubbed account
responses, so the widget renders signed in without a secret:

```sh
npm install --no-save playwright@1.66.1
npx playwright install chromium
npm run screenshot
```

To use a system Chromium instead, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its
path and `SCREENSHOT_NO_SANDBOX=1` when the environment has no browser sandbox.

## Repository layout

```text
index.html                     page shell, connect widget, badge
styles.css                     editorial theme and responsive layout
app.js                         form state, Pollinations calls, rendering
council-logic.js               validation, prompt, parsing and history helpers
favicon.svg                    four-seat mark
test/council-logic.test.js     node:test suite for the pure rules
docs/four-chairs.png            real app screenshot for the catalog listing
scripts/serve.mjs              tiny local static server
scripts/screenshot.mjs         Playwright screenshot script
```

## Quest

Built for Pollinations quest
[#23940 — A council of voices answers your question](https://github.com/pollinations/pollinations/issues/23940).

## License

[MIT](LICENSE)
