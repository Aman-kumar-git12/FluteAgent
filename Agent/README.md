# Project Change Desk – AI Agent

A small Node/Express service that compares two versions of a project brief and returns a structured
change list using **Google Gemini**. It is the **only** place that holds the Gemini API key. The Backend calls it; the browser never does.

```
Browser ──► Backend ──(x-agent-key)──► Agent ──► Google Gemini
```

## Run locally

```bash
cd Agent
npm install
cp .env.example .env     # set AGENT_SECRET (same as Backend) and GEMINI_API_KEY
npm run dev              # http://localhost:5001
```

Get a Gemini key at https://aistudio.google.com/apikey. No key? Set `AI_PROVIDER=rules`. It runs a free, deterministic "Label: value" diff that handles the
sample briefs in `Backend/sample-data`, so the whole app can be demoed offline.

Check it is up: `curl localhost:5001/health` → `{"status":"ok","provider":"gemini","model":"gemini-2.5-flash"}`

## Environment variables

| Name | Purpose |
|---|---|
| `PORT` | default `5001` (the Backend's default `AGENT_URL`) |
| `AGENT_SECRET` | shared secret, must equal the Backend's `AGENT_SECRET` (min 16 chars) |
| `AI_PROVIDER` | `gemini` (default), `openai` (optional alternative) or `rules` (no AI, no cost) |
| `GEMINI_API_KEY` | required when `AI_PROVIDER=gemini` |
| `GEMINI_MODEL` | default `gemini-2.5-flash` |
| `GEMINI_REASONING_EFFORT` | `none` / `low` (default) / `medium` / `high`: how long Gemini may "think". `low` keeps answers fast |
| `GEMINI_TEMPERATURE` | optional, e.g. `0` for more repeatable output |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_TEMPERATURE` | only used when `AI_PROVIDER=openai` |
| `AI_CALL_TIMEOUT_MS` | default `25000`; keep it **below** the Backend's `AI_TIMEOUT_MS` (30000) so the Agent answers with a clear 504 first. The old name `OPENAI_TIMEOUT_MS` still works |
| `MAX_INPUT_CHARS` | default `40000`, both versions together (cost control) |

The service refuses to start if any of these are invalid, for example a missing key or a short secret.

## API

### `POST /v1/compare`

Header `x-agent-key: <AGENT_SECRET>`. Request and response match the contract in `Backend/README.md`.

```json
{
  "project": { "name": "Cedar Heights" },
  "oldVersion": { "versionNumber": 1, "text": "... Entrance facade: limestone ..." },
  "newVersion": { "versionNumber": 2, "text": "... Entrance facade: terracotta ..." },
  "allowedDepartments": ["MARKETING", "SALES"]
}
```

```json
{
  "model": "gemini-2.5-flash",
  "usage": { "inputTokens": 542, "outputTokens": 411 },
  "changes": [
    {
      "field": "Entrance facade",
      "oldValue": "limestone",
      "newValue": "terracotta",
      "evidenceOld": "Entrance facade: limestone",
      "evidenceNew": "Entrance facade: terracotta",
      "departments": ["MARKETING"],
      "suggestedAction": "Update the brochure and site renders to show a terracotta facade.",
      "confidence": 0.95,
      "isInferred": false
    }
  ],
  "meta": { "provider": "gemini", "droppedItems": 0 }
}
```

Errors are always JSON `{ "error", "code" }`. The status tells the Backend how to label the failed run:

| Status | `code` | When | Backend shows |
|---|---|---|---|
| 400 | `bad_request` | missing or empty text, unknown department, invalid JSON | run FAILED |
| 401 | `unauthorized` | missing or wrong `x-agent-key` | run FAILED |
| 413 | `too_large` | documents longer than `MAX_INPUT_CHARS` | run FAILED |
| 502 | `ai_bad_output` | AI reply not JSON, wrong shape, cut off, or refused | run FAILED, Retry |
| 502 | `ai_upstream_error` | Gemini unreachable or 5xx | run FAILED, Retry |
| 503 | `ai_rate_limited` / `ai_misconfigured` | Gemini 429 (quota), or bad key or model | run FAILED, Retry |
| 504 | `ai_timeout` | no answer within `AI_CALL_TIMEOUT_MS` | run FAILED (timeout), Retry |

### `GET /health`

Public liveness check. It returns no secrets and no data.

## How the AI output is kept honest

1. **Structured output.** Gemini is called through Google's OpenAI-compatible endpoint
   (`https://generativelanguage.googleapis.com/v1beta/openai/`) with a JSON schema for the reply. The `departments`
   enum is built from `allowedDepartments`, so the model cannot invent a department. Gemini does not enforce the
   schema as strictly as OpenAI does, which is why steps 4 and 5 exist.
2. **Prompt rules.** Values and evidence must be copied word-for-word. Rewording is not a change. Added and
   removed items use `""`. Each department gets a written definition (Marketing = look, amenities and messaging;
   Sales = prices, unit mix, areas and dates).
3. **Prompt injection.** Uploaded documents are wrapped in `<old_document>` / `<new_document>` tags. The model
   is told to treat them as data, and any tags inside a document are removed so it cannot close its own wrapper.
4. **The Agent checks the output** (`src/compare/compareService.js`):
   - Malformed items are dropped and counted in `meta.droppedItems`. The run only fails if the whole reply has the wrong shape.
   - Changes where old and new values are the same are dropped, and so are duplicate fields.
   - Departments outside the allowed list are removed. If none are left, the change goes to every allowed department and is marked inferred.
   - The evidence and both values must really appear in the documents. If not, the change gets `isInferred: true` and its confidence is capped at 0.5.
5. **The Backend checks again** with the same text-normalisation rules (`Backend/src/services/changeParser.js`),
   so a buggy or compromised Agent still cannot slip unproven changes past the reviewer.
6. **No automatic retries and no logging of document text.** Retrying is a user action in the UI, so the
   Backend's timeout and daily AI limit stay accurate. Logs record only counts, tokens and timings.

## Tests

```bash
npm test
```

No API key or network is needed: tests inject a fake API client or provider.

- `api.test.js`: auth (401), validation (400 / 413), the sample briefs give exactly 3 changes, and each error maps to the right status.
- `sanitize.test.js`: invented evidence becomes inferred, departments are filtered, duplicates and no-ops are dropped, and confidence is clamped.
- `gemini.test.js`: Google's endpoint is used, the schema is Gemini-safe, a ```json fence is accepted, and an invalid key (Gemini sends 400), unknown model, quota, timeout and cut-off reply are mapped.
- `openai.test.js`: the shared request code uses a strict schema; timeout, bad key, 429, 5xx, non-JSON, cut-off and refused replies are mapped; documents cannot break out of their tags.
- `rules.test.js`: "Label: value" parsing, plus added and removed items.
- `contract.test.js`: the Agent's response is fed into the **Backend's own parser** to prove the two services agree. It is skipped if `Backend/` is not next to this folder.

## Project structure

```text
Agent/
├── src/
│   ├── server.js                 # entry, graceful shutdown
│   ├── app.js                    # Express app (provider can be injected by tests)
│   ├── config/env.js             # env validation (zod)
│   ├── errors.js                 # error -> HTTP status mapping
│   ├── logger.js                 # JSON-line logs, never document text
│   ├── middleware/               # x-agent-key check (timing-safe), error handler
│   └── compare/
│       ├── schema.js             # request schema + JSON schema for the AI reply
│       ├── prompt.js             # system prompt, injection-safe document tags
│       ├── compareService.js     # validate input -> provider -> check output
│       ├── text.js               # same normalisation as the Backend
│       └── providers/
│           ├── gemini.js         # default: Google Gemini
│           ├── openai.js         # optional alternative
│           ├── chatCompletions.js# shared request / error code for both
│           ├── rules.js          # no AI, "Label: value" diff
│           └── index.js          # picks one by AI_PROVIDER
└── tests/
```

## Deployment

Deploy it as its own private web service, for example on Render or Railway, next to the Backend. Set the
env vars in the host's dashboard, then point the Backend's `AGENT_URL` at it. The service holds no data,
so it can be restarted or scaled freely. Use HTTPS between the Backend and the Agent in production, because
`x-agent-key` is a bearer secret.

## Known limitations

- Verified live with `gemini-2.5-flash` on the sample briefs: 3 correct changes, about 4 s, about 950 tokens in total.

- Text only: the Backend extracts text from PDFs before calling the Agent, so scanned PDFs (images) cannot be compared.
- The `rules` provider only understands "Label: value" briefs. Free-form prose needs `gemini`.
- Very long documents are refused (413) rather than split into chunks.
