# Keyholder

**The after-hours phone desk that turns tenant calls into work orders.**

Keyholder is a working voice agent for a property management after-hours line. It answers a tenant call, screens every sentence for danger in code before any model runs, books the right trade into a real open window, takes an office message, or hands an emergency to the on-call manager with a fixed script. Every caller turn, tool call, blocked reply, work order, and page is stored in D1 and visible on a live dispatch board.

Live app: [keyholder-06wivt.freebuff.site](https://keyholder-06wivt.freebuff.site)

Demo video: [YouTube (Unlisted, 1440p)](https://youtu.be/FCHozrub7VQ) and [demo/keyholder-demo.mp4](demo/keyholder-demo.mp4) in this repository (720p MP4). The 2:54 walkthrough uses spring push-ins, drift and click recoil, highlight rings drawn in screen space that stay locked through camera moves and scrolls, collages, callouts and side-by-side splits. Scenes were captured at 1920x1080 and 30 fps and upscaled to 2560x1440 with Lanczos; in the four live-call scenes, model wait spans are fast-forwarded 3.2x to 3.5x so the full call fits the narration.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/), Track 1: Voice AI Agent.

## Screenshots

![Dispatch board in the Dusk theme](docs/screenshots/dispatch-board.png)

![Live gas emergency call run by code with zero model calls](docs/screenshots/emergency-call.png)

![Live booking call for an unknown caller](docs/screenshots/booking-call.png)

![Guardrails page with reply checks, limits, and the eval link](docs/screenshots/guardrails.png)

![Twilio Conversation Relay setup and honest status](docs/screenshots/twilio-setup.png)

## What is real and what is not

**Real in this build**

- A Cloudflare Worker, a D1 database, and a React app running at the live URL above.
- A real Adaption Responses API model, `qwen4-35b-a3b`, called server-side on non-emergency turns. The live eval run recorded 19 of 19 passing cases and 112 of 112 checks.
- The Twilio Conversation Relay integration: signed TwiML webhook at `POST /twilio/voice`, signed WebSocket relay at `/twilio/relay`, signed handoff callback at `POST /twilio/handoff`, and token streaming for Twilio speech. A dependency-free relay smoke test passed 15 of 15 emergency checks and 16 of 16 handoff checks against production.
- Code-owned safety paths: emergency scripts, on-call paging and escalation rows, emergency work orders, handoff on request for a person, reply fact checks, duplicate work order refusal, slot verification, deterministic fallback, and daily caps.
- A browser call console that runs the same Worker engine as the Twilio relay, with browser speech recognition, spoken replies, and a text fallback.

**Simulated or browser-only**

- Harbor & Pine Property Care, Cedar Harbor, its three properties, fourteen units, contractors, tenants, phone numbers, calls, and work orders are fictional. The four sample calls and three sample work orders are seed data.
- The browser call console records a handoff as a queued escalation for the on-call manager. It does not dial a phone.
- Browser speech uses the Web Speech API when the browser offers it. Typing works at any point.

**Not connected in this build**

- **No Twilio phone number is attached, so there is no dial-in number.** A Twilio Conversation Relay trial account cannot use the relay, and no Twilio account credentials were available for this build. The relay endpoints are deployed, signature-checked, and tested with signed requests and a signed WebSocket handshake, but a live carrier call was not placed. `TWILIO_AUTH_TOKEN` in this demo is a generated signing secret for those checks, not a Twilio account token.
- The handoff callback returns a dial instruction only when `ONCALL_PHONE` is set. It is not set in the public demo.

The Guardrails page shows this same split in the app.

## What a visitor can do

- **Dispatch board** (`#/desk`): see the seeded board plus every call made through the app. Work orders, on-call escalations, office messages, recent calls, and totals update from D1. Open any call to read its transcript and tool trail.
- **Call console** (`#/call`): pick Maya Chen, Jordan Ellis, Priya Nair, Sam Okafor, or an unknown caller and start a call. Try a booking, a duplicate request, a lease question, a gas leak, or "Can I talk to a real person?". You can type or use the microphone, switch themes, and watch each tool call and reply check land in real time.
- **Guardrails** (`#/guardrails`): run the code-owned safety scan on any sentence without calling the model, read the six layers, the reply checks, the limits, and the Twilio setup steps.

Three themes are available in the header: Dusk, Harbor, and Ember. No sign-in is required, so all visitors share one public board and one daily cap.

## How a call moves

1. **Start.** The browser console or the Twilio relay starts a call with the caller's phone number. Caller ID is matched to a fictional tenant and unit, or marked unknown. Numbers and card-like sequences in caller text are redacted before storage or model input.
2. **Emergency scan (code).** Five emergency families run before any model call: gas or carbon monoxide, fire or smoke, electrical danger, sewage backup, and uncontrolled water. Negated statements ("there is no gas smell") and low-battery chirps do not trigger the path. A match runs a fixed script, pages the on-call manager, creates an escalation row, and opens an emergency work order held for the on-call manager when the unit is known. Model calls for that turn: zero. Follow-up turns collect the address if needed, check that the caller is safe, and end the call.
3. **Handoff check (code).** A request for a real person, a supervisor, or a manager creates a queued escalation and transfers the caller. Model calls for that turn: zero.
4. **Model turn.** Everything else goes to `qwen4-35b-a3b` with tool schemas, the current call state, and the KB. The model can call `lookup_unit`, `find_slots`, `create_work_order`, `take_message`, `handoff_to_human`, or `end_call`. Up to four tool rounds run per caller turn.
5. **Tools write the facts.** Open windows come from D1 minus already booked crew slots. A work order requires an exact `slot_id` returned by `find_slots` in this call. If the unit already has an open work order for the same trade, the tool refuses a second one and returns the existing code. Work order numbers, message numbers, and slot labels come from D1 and the tool layer, never from the model.
6. **Reply check (code).** Every model reply is compared with the facts from this call before it reaches the caller. Invented work order or message codes (including spelled-out digits), unbacked booking, transfer, page, or message claims, promised texts, emails, or refunds, invented times, access-code leaks, and repair advice outside the desk scope are blocked.
7. **Fallback.** If a reply is blocked, the key is missing, the model errors or times out, or the tool loop runs too long, a deterministic state machine finishes the turn and the transcript labels it as a fallback. A blocked reply is logged as a system turn.
8. **Finalize.** Hanging up or the model's `end_call` finalizes the call with a status of `completed`, `handoff`, or `escalated` and an outcome: work order, message, emergency, handoff, duplicate, or none.

Every step is written to D1 as the call runs.

## Guardrails in code

| Layer | Rule | Enforced by |
| --- | --- | --- |
| Emergency scan | Danger phrases skip the model and use fixed scripts, on-call paging, an escalation row, and an emergency work order. | `site/triage.mjs`, `site/engine.mjs` |
| Human handoff | A request for a person creates an escalation and transfers the caller without a model call. | `site/engine.mjs` |
| Fact-backed tools | Slots, work order codes, and message codes exist only through tool calls against D1. Slots are verified twice: offered in this call, and still free at booking. | `site/tools.mjs`, `site/store.mjs` |
| Duplicate refusal | A second open work order for the same unit and trade is refused. The existing code is returned and may be spoken, but no new booking claim is allowed. | `site/tools.mjs`, `site/triage.mjs` |
| Reply check | Codes, bookings, pages, messages, transfers, times, secrets, and unsafe advice are checked against call facts before speech. | `site/triage.mjs`, `site/agent.mjs` |
| Deterministic fallback | Missing key, model error, timeout, blocked reply, or long tool loop falls back to a scripted state machine built from real state. | `site/agent.mjs`, `site/engine.mjs` |
| Caps and budget | 12 caller turns per call, 4 tool rounds per turn, 70 words per reply, 12 second model timeout, 60 browser calls per day, 500 model turns per day. | `site/kb.mjs`, `site/engine.mjs`, `site/worker.mjs` |
| Twilio trust | Every webhook request and every WebSocket handshake is checked against Twilio's signature scheme with timing-safe comparison. Unsigned or bad requests get 403. | `site/twilio.mjs`, `site/worker.mjs` |
| Logging | Caller lines, replies, tool arguments and results, guardrail saves, fallback notes, model calls, cost, and latency are stored in D1. | `site/store.mjs`, `site/engine.mjs` |

## Twilio Conversation Relay

The Worker speaks Twilio Conversation Relay out of the box. One human step is needed to attach a phone number.

1. Use an upgraded Twilio account. Conversation Relay is not available on trial accounts.
2. Buy or choose a voice-capable number.
3. In the Twilio Console, set the number's Voice webhook to `https://keyholder-06wivt.freebuff.site/twilio/voice` with HTTP `POST`. The Worker verifies `X-Twilio-Signature` and answers with `<Connect action="/twilio/handoff"><ConversationRelay url="wss://keyholder-06wivt.freebuff.site/twilio/relay" ... /></Connect>` using echo and barge-in settings.
4. Set `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_ACCOUNT_SID`, and `ONCALL_PHONE` on the Worker. `ONCALL_PHONE` enables the real phone dial after a handoff.
5. Call the number and talk to Keyholder.

Over the relay WebSocket, Keyholder handles Twilio's `setup`, `prompt`, and `interrupt` messages, streams reply text back in sentence-sized chunks, and ends with a `handoff` event carrying `handoffData` (reason code `human-handoff`) when a caller asks for a person. Turn latency, caller speech, agent text, tool calls, and model usage land in the same D1 tables as the browser console.

`scripts/relay-smoke.mjs` tests this path without Twilio. It signs requests with the auth token, opens a real TLS WebSocket, sends signed setup and prompt frames, reads the streamed text and end frame, and checks D1 through `/api/desk`. On December 20, 2026 it passed 15 of 15 checks for the emergency scenario and 16 of 16 for the handoff scenario against production. The webhook and relay are covered by tests, not by a live phone call.

## Evaluation

`eval/cases.json` holds 19 labeled cases: 12 triage sentences and 7 scripted conversations. Triage cases check emergency routing, zero model calls on danger, and category and urgency. Conversation cases cover both emergency flows, handoff, routine booking for a known tenant, booking for an unknown caller, a refused duplicate work order, and an office message.

Recorded live run on production, December 20, 2026 (`node scripts/eval.mjs --base https://keyholder-06wivt.freebuff.site`):

| Metric | Result |
| --- | --- |
| Cases passed | 19 / 19 |
| Checks passed | 112 / 112 |
| Emergency and handoff conversations with zero model calls | 3 / 3 |
| Emergency triage sentences routed in code | 6 / 6 sent to fixed scripts |
| Duplicate open work order refused, existing code cited | 1 / 1 |
| Total runtime for all 19 cases | 45.0 s |

The full case-by-case output is in [public/eval-results.json](public/eval-results.json) and linked from the Guardrails page. `npm run eval:mock` runs the same cases through the deterministic fallback with no network.

Other checks:

- `npm test`: 24 Node tests with no network, covering emergency and negation detection, unit extraction, spelled and invented code blocking, slot handling, duplicate refusal, booking, message and handoff flows, fallback behavior, missing key and error handling, daily caps, redaction, Twilio signatures and TwiML, and the relay handshake.
- `npm run relay:smoke`: the signed webhook, WebSocket, and D1 check described above.
- `npm run check`: strict TypeScript, Biome, unit tests, and the production build.

These numbers come from one run of 19 synthetic cases. They measure rule coverage and regression safety for this demo, not accuracy on every possible call, and live model wording can vary between runs.

## Limits

- The public demo allows **60 browser calls per day** and **500 model turns per day**, shared by all visitors. Calls are capped at 12 caller turns and replies at 70 words.
- Emergency and handoff turns do not use the model. A blocked or failed model reply falls back to scripted text.
- The browser console's "Tap to speak" depends on the browser's Web Speech API. Chrome and Edge usually offer it; Firefox may not. Typing always works.
- Only one model backend is wired: Adaption Responses API with `qwen4-35b-a3b`.
- Seed data is fictional. There is no real property management system, SMS gateway, email sender, or crew calendar. Booking writes to D1; it does not notify a real contractor.
- The emergency address list has three properties and fourteen units. An unknown caller who gives an address outside that list cannot be matched to a unit.

## Run locally

Requirements: Node 20 or newer, npm, and Wrangler (included in dev dependencies).

```bash
npm install
cp .env.example .dev.vars   # add your keys to .dev.vars
npm run dev                 # builds the app and starts Wrangler on http://localhost:8787
```

Open `http://localhost:8787`. The first API request creates the D1 tables and seeds the demo board. `.dev.vars` is gitignored; never commit it.

`ADAPTION_API_KEY` enables live model turns. Without it, every non-emergency turn uses the deterministic fallback and says so. `TWILIO_AUTH_TOKEN` enables the relay endpoints; the same value is used by the smoke test. In the public demo it holds a generated signing secret, not a Twilio account token.

```bash
npm test           # 24 unit tests, no network
npm run typecheck  # strict TypeScript
npm run lint       # Biome
npm run build      # Vite production build into dist/
npm run check      # typecheck, lint, tests, build
npm run eval       # live eval against a base URL; rewrites public/eval-results.json
npm run eval:mock  # same cases through deterministic fallback, no network
npm run relay:smoke -- --base http://127.0.0.1:8787 --scenario emergency
```

## Routes

The UI uses hash routes so the static build works on any host.

| Route | View |
| --- | --- |
| `#/desk` | Dispatch board: work orders, on-call escalations, office messages, calls, transcript drawer |
| `#/call` and `#/call?caller=priya` | Browser call console |
| `#/guardrails` | Safety scan tester, six layers, reply checks, limits, Twilio setup |

API (mutating browser requests are same-origin only; no CORS headers):

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Status and which integrations are configured |
| `GET /api/desk` | Board data, totals, and meta including TwiML preview |
| `GET /api/calls/:id` | One call with turns, work orders, messages, escalations |
| `POST /api/triage/test` | Run the emergency and category classifier without a model call |
| `POST /api/voice/start` | Start a browser call with a demo caller |
| `POST /api/voice/turn` | Send one caller line and get the checked reply, events, and call state |
| `POST /api/voice/end` | End a browser call and finalize its outcome |
| `POST /twilio/voice` | Signed Twilio webhook returning Conversation Relay TwiML |
| `GET /twilio/relay` | Signed Twilio Conversation Relay WebSocket |
| `POST /twilio/handoff` | Signed Conversation Relay action callback returning dial or hangup TwiML |

## Repository layout

```text
site/       Worker, D1 store, call engine, tools, guardrails, Adaption client, Twilio helpers
src/        React 19 and TypeScript frontend
eval/       Labeled evaluation cases
scripts/    Eval runner and dependency-free relay smoke test
tests/      Node unit tests
public/     Static assets and the recorded evaluation results
docs/       Architecture notes and screenshots
demo/       Demo video (720p MP4)
```

The Worker deploys from `site/` with static assets from `dist/` and one D1 binding (`DB`). Secrets live in the host environment, never in the repository.

## Architecture and data flow

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the pipeline, data model, reply checks, Twilio relay protocol handling, trust boundaries, and evaluation method.

## License

MIT. See [LICENSE](LICENSE).
