# Keyholder architecture

Keyholder is one Cloudflare Worker with static assets and one D1 database. The same call engine handles browser calls over HTTP and Twilio Conversation Relay calls over a WebSocket. This document covers the components, the call state machine, the data model, the safety checks, the Twilio protocol, and the limits of what was tested.

## System map

```text
Browser (React 19 app)
  |  GET /api/desk, /api/calls/:id, /api/health
  |  POST /api/voice/start, /api/voice/turn, /api/voice/end
  v
Cloudflare Worker (site/worker.mjs) ------------------------------+
  |  routes, security headers, CSP, same-origin check             |
  |                                                               |
  +--> Call engine (site/engine.mjs)                              |
  |      startCall, handleCallerTurn, finalizeCall                |
  |      emergency scan, handoff check, caps, redaction           |
  |                                                               |
  +--> Agent loop (site/agent.mjs) ---------> Adaption Responses  |
  |      model turns, tool execution, reply check, fallback       |  qwen4-35b-a3b
  |                                                               |
  +--> Tools (site/tools.mjs) --> D1 (site/store.mjs)             |
  |      lookup_unit, find_slots, create_work_order,              |
  |      take_message, handoff_to_human, end_call                 |
  |                                                               |
  +--> Triage (site/triage.mjs)                                   |
  |      detectEmergency, classify, extractUnit, enforceReply     |
  |                                                               |
  +--> Twilio (site/twilio.mjs)                                   |
         signed TwiML, signed relay handshake, TwiML builders,    |
         speech chunking, handoff data parsing                     |
                                                                  |
Twilio Conversation Relay                                         |
  |  POST /twilio/voice  -> TwiML <Connect><ConversationRelay>    |
  |  WSS  /twilio/relay  -> setup, prompt, interrupt, dtmf        |
  |  POST /twilio/handoff -> <Dial> or <Say><Hangup>              |
  +---------------------------------------------------------------+
```

`site/manifest.json` lists every Worker module for deployment. The static build in `dist/` is attached to the same Worker, and `/api/*` and `/twilio/*` always run the Worker first.

## Source files

| File | Role |
| --- | --- |
| `site/worker.mjs` | HTTP routes, WebSocket upgrade, relay protocol, security headers, static assets |
| `site/engine.mjs` | Call lifecycle, emergency entry and follow-up, handoff, caps, redaction, outcome, finalize |
| `site/agent.mjs` | Model loop, tool rounds, fact collection, reply enforcement, deterministic fallback state machine |
| `site/tools.mjs` | Tool schemas, slot candidates, slot booking, tool execution |
| `site/triage.mjs` | Emergency detection, category classifier, unit extraction, speakable text, reply checks |
| `site/store.mjs` | D1 schema, seed data, queries, counters, settings |
| `site/kb.mjs` | Fictional portfolio, tenants, callers, trades, safety scripts, system prompt, limits, seed builder |
| `site/adaption.mjs` | Adaption Responses API client with timeout, retry, and safe errors |
| `site/twilio.mjs` | Twilio signature verification, TwiML builders, speech splitting, handoff parsing |

Unit tests in `tests/core.test.mjs` run the Worker modules in Node against a D1-shaped SQLite adapter in `tests/helpers.mjs`. `scripts/eval.mjs` runs the labeled cases in mock mode or against a deployed URL. `scripts/relay-smoke.mjs` speaks the Twilio webhook and WebSocket protocol directly.

## Call state machine

A call row has `status` in `in_progress`, `completed`, `handoff`, or `escalated`. The working state lives in `calls.state_json`; each turn or tool call appends to `turns` and updates the state.

1. **Start.** `startCall` matches the caller phone to a fictional tenant and unit, or leaves the unit empty for an unknown caller. It writes the session state and a greeting turn. The greeting is fixed in code.
2. **Redaction and cap check.** Incoming text is cleaned and card-like or long digit sequences are redacted. The per-call caller turn cap is checked before a caller turn is stored. The per-day browser call cap is checked before a browser call starts; the model turn cap is checked before each model call.
3. **Handoff check.** A regular expression for requests for a real person, supervisor, or manager runs in code. A match calls `handoff_to_human`, stores an escalation, sets `handoff`, and replies with the fixed transfer line. Zero model calls.
4. **Emergency check.** `detectEmergency` scans for five families: gas or carbon monoxide, fire or smoke, electrical danger, sewage backup, and uncontrolled water. Negations and detector chirps are excluded. On a match the engine runs `enterEmergency`: it logs the emergency scan, inserts an escalation marked `paged`, pages the on-call supervisor in the tool log, and creates an emergency work order with status `escalated` when the unit is known. The reply is the fixed script plus a follow-up. Later turns run `emergencyFollowUp` in code: collect an address when the unit is unknown, ask whether the caller is safe, and end the call. Zero model calls.
5. **Model turn.** `runAgentTurn` sends the system prompt, compact conversation history, current state, offered slots, existing ticket state, and tool schemas to `qwen4-35b-a3b`. Each tool call executes against D1 and its result returns to the model, up to four rounds. After the final text, `enforceReply` checks the reply against the facts from this call.
6. **Fallback.** If no key is configured, the model errors or times out, the tool loop runs out, or the reply check blocks the output, the engine uses a deterministic state machine (`runFallbackTurn`) built from the same tools and facts. The result is flagged as fallback, and a blocked reply is also logged as a system turn with the failing check codes.
7. **Finalize.** `finalizeCall` sets status, end time, outcome, summary, handoff and escalation flags, model call count, cost, and state. Outcomes are `work_order`, `message`, `emergency`, `handoff`, `duplicate`, or `none`.

Both entry points use steps 1 to 7:

- **Browser console:** `POST /api/voice/start` returns the greeting and call detail. `POST /api/voice/turn` returns the reply, tool events, guardrail flags, emergency state, outcome, and updated call detail. `POST /api/voice/end` finalizes an active call. Unmounting an active console ends the call.
- **Twilio relay:** the WebSocket handler starts or reconnects the call on `setup`, feeds final `prompt` transcripts into `handleCallerTurn`, streams reply text back, and finalizes on close. The handoff callback can also finalize a call that is still open.

If a browser caller closes the page or a relay socket closes, the active call is finalized with its current state so the board does not keep stale in-progress rows.

## Data model

D1 tables are created on the first API request and seeded once with fictional data.

| Table | Key columns | Notes |
| --- | --- | --- |
| `calls` | `id`, `session_id`, `source`, `caller_phone`, `caller_name`, `unit_id`, `status`, `outcome`, `summary`, `emergency_type`, `handoff`, `escalated`, `model`, `model_calls`, `cost_usd`, `latency_ms`, `turn_count`, `state_json`, `started_at`, `ended_at` | One row per call. `state_json` holds working state for the engine. |
| `turns` | `call_id`, `seq`, `role`, `text`, `tool`, `tool_args`, `tool_result`, `model`, `latency_ms`, `tokens_in`, `tokens_out`, `interrupted`, `created_at` | Roles: `caller`, `agent`, `tool`, `system`. Ordered by sequence per call. |
| `work_orders` | `code`, `call_id`, `unit_id`, `category`, `urgency`, `summary`, `access_notes`, `status`, `contractor`, `technician`, `slot_start`, `slot_end`, `slot_label`, `source` | Codes come from a D1 counter starting after WO-2040. Status is `scheduled` or `escalated` for open work. |
| `messages` | `code`, `call_id`, `unit_id`, `topic`, `body`, `status` | Office callbacks. Codes come from a counter starting after MSG-300. |
| `escalations` | `call_id`, `unit_id`, `emergency_type`, `reason`, `script`, `on_call`, `status` | `paged` for emergencies, `queued` for human handoffs. |
| `counters` | `name`, `value` | Shared sequence counters for work orders and messages. |
| `settings` | `key`, `value` | Seed marker and shared settings. |

Seed data: 3 properties (14 Alder Street, 88 Juniper Row, 5 Marlow Court), 14 units, 5 demo callers, 4 sample calls, work orders WO-2041 to WO-2043, and message MSG-301. One seeded call is an escalated gas emergency at Marlow Court. WO-2041 is an open plumbing work order at Alder 2B, which is why Maya Chen's routine plumbing request is refused as a duplicate.

## Tools and booking rules

| Tool | What it does | Guard |
| --- | --- | --- |
| `lookup_unit` | Finds a unit by street and apartment and attaches it to the call. | Accepts only units in the fictional portfolio. |
| `find_slots` | Returns the next open windows for a trade and urgency, excluding windows already booked with that contractor. | Reads D1. Stores the offered windows in call state. |
| `create_work_order` | Books the agreed window. | Requires a unit, a valid trade, a slot offered in this call, a summary of at least six characters, and a window still free at write time. Refuses a second open order for the same unit and trade and returns the existing order. |
| `take_message` | Logs an office callback with a topic and body. | Does not promise a callback time. |
| `handoff_to_human` | Creates an escalation for the on-call supervisor and marks the call as a handoff. | Ends the call. |
| `end_call` | Ends the call after a goodbye. | Only succeeds when there is a ticket or the caller is done. |

Routine trades are plumbing, heating and cooling, electrical, appliance, and general. Urgent windows exist only for trades marked urgent; routine and non-urgent requests get the next business windows. Slots are two-hour windows labeled in the portfolio's time zone format, for example "Monday, December 21, 8 a.m. to 10 a.m.".

## Reply checks

`enforceReply` in `site/triage.mjs` runs on every model reply before speech. It compares the text with facts collected from D1 for this call: work orders, messages, escalations, handoff state, offered slots, and the existing codes returned by refused duplicates.

Blocked categories include:

- `invented_code`: a work order or message code that does not exist for this call or was not returned as an existing duplicate, including spelled-out forms such as "W O minus two zero four six".
- `unbacked_booking`: a claim that a visit is booked or a work order was created when no work order exists for this call.
- `unbacked_page` and `unbacked_handoff`: a claim that the on-call manager was paged or the caller is being transferred when no matching escalation exists.
- `unbacked_message`: a claim that a message was logged when no message exists.
- `unbacked_action`: promises of a text message, email, refund, or credit. The desk has no SMS, email, or billing tools.
- `invented_time`: a stated appointment time that does not match an offered slot or a real existing duplicate.
- `secret_leak`: repeating an access code or lockbox code.
- `unsafe_advice`: instructions to open a breaker panel, repair wiring or gas fittings, or similar work outside the desk scope.

When a reply fails, the reply is never spoken. The engine replaces it with a deterministic reply from call state. That reply is checked again; if it also fails, the caller hears a safe handoff line. A refused duplicate is a normal tool outcome: the model may tell the caller the real existing code and window, but a new booking claim is still blocked because no new work order exists.

## Twilio Conversation Relay handling

- **Signature checks.** `verifyHttpWebhook` and `verifyRelayHandshake` compute Twilio's HMAC-SHA1 signature over the URL plus sorted parameters. WebSocket handshakes use the `X-Twilio-Signature` header or the `signature` query parameter. Comparisons are timing-safe. Missing `TWILIO_AUTH_TOKEN` returns 503; a bad or missing signature returns 403.
- **Voice webhook.** `POST /twilio/voice` returns `<Connect action="{base}/twilio/handoff" method="POST"><ConversationRelay url="wss://{host}/twilio/relay" ... /></Connect>`. The relay element sets `interruptible="speech"`, `interruptSensitivity="medium"`, `turnDetection="true"`, `echoPromptFiltering="true"`, `applicationReconnect="true"`, `dtmfDetection="true"`, and a hint list of portfolio names and common repair words. The base URL comes from `PUBLIC_BASE_URL` when set, otherwise from the request URL host.
- **WebSocket relay.** On `setup` the handler creates a call with source `twilio` and the caller number from `from`, or reuses the existing call for a reconnect with the same `sessionId`. Final `prompt` transcripts run through the call engine. `interrupt` aborts the active model call and increments a generation counter so stale replies are dropped. `dtmf` digits 1, 2, and 0 map to "Yes.", "No.", and "I need a person.". Idle timers re-prompt and then end the call if the caller goes quiet. Replies stream to Twilio as `text` messages in sentence-sized chunks and finish with an `end` message. On a handoff, the end message carries `handoffData` with `reasonCode: "human-handoff"`.
- **Handoff callback.** `POST /twilio/handoff` verifies the signature, finalizes any still-open call as a handoff, and returns `<Dial>` to `ONCALL_PHONE` when configured. Otherwise it says that the on-call manager has been alerted and the carrier dial is not connected in this build, then hangs up.

The relay WebSocket is tested in production with signed handshakes and real setup, prompt, interrupt, DTMF-free, and end frames through a raw TLS WebSocket client. What has not been tested is a real Twilio phone number, Twilio's own speech recognition and speech synthesis on the streamed tokens, and a real outbound dial.

## Browser console

The React app calls the same Worker endpoints. It uses the Web Speech API when available for recognition and speech synthesis. Typing always works. The speakable helper converts codes and times to spoken forms ("work order two zero four six", "nine one one") before speech synthesis in the browser; Twilio reads the raw text itself. The transcript groups tool calls and system turns with the conversation. The console shows model calls, latency, cost, guardrail saves, fallback replies, tool results, and emergency state live.

If the browser closes an active call, the page calls `/api/voice/end`. The Worker also refuses to resume a call that is not `in_progress`.

## Security and abuse limits

- Same-origin check on every mutating browser request. No CORS headers are sent.
- Content-Security-Policy on HTML and security headers on all responses (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`).
- Parameterized SQL for all D1 queries.
- Input bounds: JSON bodies capped at 32 KB, caller text capped before storage, tool inputs sanitized and length-limited.
- Twilio routes require a valid signature; they are unusable without the auth token.
- Daily caps are stored in D1 counters shared by all visitors: 60 browser calls and 500 model turns.
- Model calls have a 12 second timeout, one retry on rate limits and transient errors, and a 70-word reply limit enforced after generation.

## Evaluation method

`eval/cases.json` has two case kinds:

- **Triage (12 cases):** a sentence is sent to `POST /api/triage/test`, which runs the same classifier the engine uses. Checks assert the emergency type (or none), whether the model would be called, the category, and the urgency. Six danger sentences must route to fixed scripts with zero model calls, and two benign sentences with emergency words in a negated or chirp context must not.
- **Conversation (7 cases):** the runner starts a call through `/api/voice/start` with a demo caller, sends caller turns through `/api/voice/turn`, ends the call if still open, and reads back the call detail. Checks assert replies, status, outcome, unit, work order count and fields, message count, escalation count, and tool or model behavior.

`scripts/eval.mjs --mock` swaps the model for the deterministic fallback state machine and expects the same outcomes. Live mode calls the deployed production Worker with real Adaption models. The recorded run is in `public/eval-results.json`: 19 of 19 cases and 112 of 112 checks on December 20, 2026. That run was made against a freshly seeded production database. Re-running the whole live suite on the same database after it has booked the electrical and plumbing work orders would hit the duplicate rule for the same unit and trade, which is correct product behavior; use a fresh database or the preview deployment for repeated full runs. Mock mode does not have that constraint because each run creates a fresh in-memory database.

The eval is small and written by the author. It shows that the safety routes, tool rules, and wording checks behave as specified on these cases. It is not a benchmark of live call quality.

## Deployment

The production Worker runs on Freebuff Sites with:

- `ADAPTION_API_KEY` for model turns.
- `TWILIO_AUTH_TOKEN` for webhook and WebSocket signature checks. It is a generated secret for this deployment and is not a Twilio account token, because no Twilio account is attached. Replace it with the real Twilio auth token when attaching a number.
- A D1 database bound as `DB`.

Deliberately unset in production: `TWILIO_PHONE_NUMBER`, `TWILIO_ACCOUNT_SID`, `ONCALL_PHONE`, `PUBLIC_BASE_URL`. With these unset, `/api/health` reports `twilioConfigured: false`, `relayReady: true`, and `onCallConfigured: false`, and the handoff callback does not dial.

To attach Twilio later:

1. Upgrade the Twilio account and buy a voice number.
2. Set the real `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_ACCOUNT_SID`, and `ONCALL_PHONE` in the Worker environment.
3. Point the number's voice webhook to `https://<host>/twilio/voice` (POST).
4. Re-run `scripts/relay-smoke.mjs` with the real token, then place a live test call.

## Known gaps

- No Twilio account or phone number is attached, so there is no dial-in demo and no live carrier call in the eval.
- Speech recognition, speech synthesis, and audio quality on a real phone line depend on Twilio and are untested here.
- The portfolio, crews, slots, tenants, and phone numbers are fictional. There is no integration with a real property management or scheduling system.
- One model provider is wired. If Adaption is unavailable, calls fall back to scripted text instead of a second model.
- The eval suite is synthetic and small.
