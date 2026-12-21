<!-- ============================== HEADER ============================== -->
<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:0b7285,50:4285F4,100:5f3dc4&height=200&section=header&text=Change%20Desk%20Agent&fontSize=46&fontColor=ffffff&animation=fadeIn&fontAlignY=36&desc=AI%20comparison%20service%20%C2%B7%20Google%20Gemini%20%C2%B7%20evidence-checked%20output&descAlignY=58&descSize=16" alt="Project Change Desk – AI Agent" />
</p>

<p align="center">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=20&duration=2800&pause=900&color=4285F4&center=true&vCenter=true&width=720&lines=Two+versions+in+%F0%9F%93%84%F0%9F%93%84;Structured+changes+out+%F0%9F%A7%BE;Every+value+checked+against+the+text+%F0%9F%94%8E;The+only+place+the+AI+key+lives+%F0%9F%94%90" alt="Typing animation" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A518-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express-4-000000?style=for-the-badge&logo=express&logoColor=white" alt="Express" />
  <img src="https://img.shields.io/badge/Gemini-2.5%20Flash-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Gemini 2.5 Flash" />
  <img src="https://img.shields.io/badge/Validation-zod-3E67B1?style=for-the-badge&logo=zod&logoColor=white" alt="zod" />
  <img src="https://img.shields.io/badge/Tests-Jest-C21325?style=for-the-badge&logo=jest&logoColor=white" alt="Jest" />
  <img src="https://img.shields.io/badge/Deploy-Render-46E3B7?style=for-the-badge&logo=render&logoColor=black" alt="Render" />
</p>

<p align="center">
  <a href="#-overview">Overview</a> •
  <a href="#-run-locally">Run</a> •
  <a href="#-environment-variables">Env vars</a> •
  <a href="#-api">API</a> •
  <a href="#-how-the-ai-output-is-kept-honest">AI safety</a> •
  <a href="#-tests">Tests</a> •
  <a href="#-deployment">Deploy</a>
</p>

<p align="center"><b>🔗 Project repositories</b></p>
<p align="center">
  <a href="https://github.com/Aman-kumar-git12/FluteDev"><img src="https://img.shields.io/badge/Frontend-FluteDev-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="Frontend repo: FluteDev" /></a>
  <a href="https://github.com/Aman-kumar-git12/FluteBackend"><img src="https://img.shields.io/badge/Backend-FluteBackend-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Backend repo: FluteBackend" /></a>
  <a href="https://github.com/Aman-kumar-git12/FluteAgent/tree/main/Agent"><img src="https://img.shields.io/badge/Agent-FluteAgent%20(you%20are%20here)-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Agent repo: FluteAgent" /></a>
</p>

<img src="https://user-images.githubusercontent.com/73097560/115834477-dbab4500-a447-11eb-908a-139a6edaec5c.gif" width="100%" alt="divider" />

## 📌 Overview

A small Node/Express service that compares two versions of a project brief and returns a structured
change list using **Google Gemini**. It is the **only** place that holds the Gemini API key.
The [Backend](https://github.com/Aman-kumar-git12/FluteBackend) calls it; the [browser](https://github.com/Aman-kumar-git12/FluteDev) never does.

```mermaid
flowchart LR
    FE["🖥️ Browser"] --> BE["⚙️ Backend"]
    BE -- "POST /v1/compare<br/>x-agent-key" --> AG["🤖 Agent<br/>(this service)"]
    AG -- "GEMINI_API_KEY" --> G["✨ Google Gemini"]
    style AG fill:#4285F4,color:#fff,stroke:#1a56c4
```

| | |
|---|---|
| 🔐 **Key isolation** | The AI key never leaves this service. The Backend authenticates with a shared secret (compared in constant time). |
| 🧾 **Structured output** | A JSON schema for the reply; departments are limited to the ones the organisation allows. |
| 🔎 **Evidence check** | Every value and quote must really appear in the documents, or the change is marked *inferred* and capped at 50 % confidence. |
| 🛡️ **Prompt-injection safe** | Documents are wrapped in tags and treated as data. Tags inside a document are stripped. |
| 🔁 **Swappable provider** | `gemini` (default) · `openai` · `rules` (free, offline, deterministic). |
| 🙈 **Private logs** | Only counts, tokens and timings are logged, never document text. |

### 🔄 What happens on one comparison

```mermaid
sequenceDiagram
    autonumber
    participant BE as ⚙️ Backend
    participant MW as 🔐 auth middleware
    participant CS as 🧠 compareService
    participant PR as 🔌 provider (gemini)
    participant G as ✨ Gemini API

    BE->>MW: POST /v1/compare + x-agent-key
    alt wrong / missing key
        MW-->>BE: 401 unauthorized
    end
    MW->>CS: validated request (zod)
    CS->>CS: size check (MAX_INPUT_CHARS) → 413 if too long
    CS->>PR: compare(old, new, allowedDepartments)
    PR->>PR: build prompt · wrap each doc in its own data tag
    PR->>G: chat.completions (JSON schema, reasoning_effort = GEMINI_REASONING_EFFORT)
    alt answer within AI_CALL_TIMEOUT_MS
        G-->>PR: JSON changes
        PR-->>CS: raw changes + usage
        CS->>CS: drop malformed / no-op / duplicate items
        CS->>CS: filter departments · verify evidence → isInferred, cap confidence
        CS-->>BE: 200 { model, usage, changes[], meta }
    else timeout / 429 / 5xx / bad JSON
        G--xPR: error
        PR-->>CS: typed error
        CS-->>BE: 502 / 503 / 504 { error, code }
    end
    Note over BE: Backend validates again with its own parser before saving
```

### 🔌 Choosing a provider

```mermaid
flowchart TD
    E{"AI_PROVIDER"} -->|gemini · default| GM["✨ gemini.js<br/>Google's OpenAI-compatible endpoint<br/>needs GEMINI_API_KEY"]
    E -->|openai| OA["🟢 openai.js<br/>needs OPENAI_API_KEY"]
    E -->|rules| RU["📏 rules.js<br/>'Label: value' diff<br/>no key · no cost · offline"]
    GM & OA --> CC["chatCompletions.js<br/>shared request + error mapping"]
```

<img src="https://user-images.githubusercontent.com/73097560/115834477-dbab4500-a447-11eb-908a-139a6edaec5c.gif" width="100%" alt="divider" />

## 🚀 Run locally

```bash
cd Agent
npm install
cp .env.example .env     # set AGENT_SECRET (same as Backend) and GEMINI_API_KEY
npm run dev              # http://localhost:5001
```

> [!TIP]
> Get a Gemini key at https://aistudio.google.com/apikey. No key? Set `AI_PROVIDER=rules`. It runs a free, deterministic "Label: value" diff that handles the
> sample briefs in `Backend/sample-data`, so the whole app can be demoed offline.

Check it is up: `curl localhost:5001/health` → `{"status":"ok","provider":"gemini","model":"gemini-2.5-flash"}`

## 🔐 Environment variables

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

<img src="https://user-images.githubusercontent.com/73097560/115834477-dbab4500-a447-11eb-908a-139a6edaec5c.gif" width="100%" alt="divider" />

## 📡 API

### 🧾 `POST /v1/compare`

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

### 🩺 `GET /health`

Public liveness check. It returns no secrets and no data.

<img src="https://user-images.githubusercontent.com/73097560/115834477-dbab4500-a447-11eb-908a-139a6edaec5c.gif" width="100%" alt="divider" />

## 🛡️ How the AI output is kept honest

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

<img src="https://user-images.githubusercontent.com/73097560/115834477-dbab4500-a447-11eb-908a-139a6edaec5c.gif" width="100%" alt="divider" />

## 🧪 Tests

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

<img src="https://user-images.githubusercontent.com/73097560/115834477-dbab4500-a447-11eb-908a-139a6edaec5c.gif" width="100%" alt="divider" />

## 📂 Project structure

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

<img src="https://user-images.githubusercontent.com/73097560/115834477-dbab4500-a447-11eb-908a-139a6edaec5c.gif" width="100%" alt="divider" />

## ☁️ Deployment

Deploy it as its own **private web service** next to the Backend. It holds no data, so it can be restarted or
scaled freely.

```mermaid
flowchart LR
    GH["🐙 GitHub push"] --> RB["☁️ Render build<br/>root package.json → postinstall<br/>npm install --prefix Agent"]
    RB --> SV["🤖 Agent web service<br/>npm start --prefix Agent"]
    BE["⚙️ Backend<br/>AGENT_URL + AGENT_SECRET"] -- HTTPS --> SV
    SV --> G["✨ Gemini"]
```

**On Render**

1. New **Web Service** from this repository. Either set **Root Directory** to `Agent`, or leave it empty: the
   repo-root [`package.json`](../package.json) installs and starts `./Agent` for you.
2. Build `npm install` · Start `npm start`.
3. Add the environment variables in the dashboard (**never** in git): `AGENT_SECRET`, `AI_PROVIDER=gemini`,
   `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_REASONING_EFFORT`, `AI_CALL_TIMEOUT_MS`, `MAX_INPUT_CHARS`, `NODE_ENV=production`.
4. On the Backend, set `AGENT_URL` to this service's `https://…onrender.com` address and the **same** `AGENT_SECRET`.
5. Check `GET /health` → `{"status":"ok","provider":"gemini",…}`.

> [!CAUTION]
> `AGENT_SECRET` and `GEMINI_API_KEY` are bearer secrets. Never paste them into issues, chats or screenshots.
> If one leaks, rotate it: create a new Gemini key in AI Studio, and set a new `AGENT_SECRET` on **both** the Agent and the Backend.
> Always use HTTPS between the Backend and the Agent.

<img src="https://user-images.githubusercontent.com/73097560/115834477-dbab4500-a447-11eb-908a-139a6edaec5c.gif" width="100%" alt="divider" />

## ⚠️ Known limitations

- Verified live with `gemini-2.5-flash` on the sample briefs: 3 correct changes, about 4 s, about 950 tokens in total.

- Text only: the Backend extracts text from PDFs before calling the Agent, so scanned PDFs (images) cannot be compared.
- The `rules` provider only understands "Label: value" briefs. Free-form prose needs `gemini`.
- Very long documents are refused (413) rather than split into chunks.

<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:5f3dc4,50:4285F4,100:0b7285&height=110&section=footer" alt="footer" />
</p>
