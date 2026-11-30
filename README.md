# FlowPilot — teach any web app once, run it on-device

**FlowPilot is a drop-in AI co-pilot for complex business web apps.** An admin teaches it the company's
workflows once (cloud Gemini). From then on every employee just types, says or snaps what they need —
*"book a car for 8 people to SEA airport tomorrow 6:30, flight AS 215"*, or a photo of an invoice — and
FlowPilot opens the right screen, pre-fills the form with **the company's own business rules**, asks for anything
missing, and waits for the employee to press **Save / Submit**. Daily requests run **on the employee's device with
Gemini Nano** through **Firebase AI Logic hybrid inference**; the cloud is an optional, sponsored fallback.

| | |
|---|---|
| **Live demo app** (fictional Acme ERP) | https://flowpilot-hybrid-11294530.web.app |
| **Admin console** | https://flowpilot-hybrid-11294530.web.app/admin.html |
| **Demo video** | see the Devpost submission |
| Built for | **#BuildHybridAI 2026** — Firebase AI Logic, on-device + cloud |

### For judges — testing instructions

1. **Employee experience:** open the [demo app](https://flowpilot-hybrid-11294530.web.app) in desktop Chrome, click **Ask FlowPilot** and try the prompts in [Try it](#try-it). With Gemini Nano available you'll see the green **on-device** badge; otherwise the tenant policy *Sponsor everyone* answers from the cloud (**cloud** badge).
2. **Admin console:** open the [console](https://flowpilot-hybrid-11294530.web.app/admin.html) and sign in with the test account
   **username `judge@example.com` / password `FlowPilot-Judge-2026`** (a demo-only account).
   In the **Acme demo** tenant you can view the generated embed line and allowed domains, change the policy, upload a document, create a **teaching session** (scan / live teaching / record + interview), review drafted Flow Cards, usage and the audit log.
3. **Odoo:** the Odoo integration test is shown in the video and screenshots. The Odoo server is **not hosted** for judging, because it would need a server running at all times. The *Odoo demo* tenant in the console keeps the Flow Cards learned from the Odoo scan (read-only view); teaching sessions there need a running Odoo, so use the Acme demo tenant. Everything above runs on the two Firebase Hosting pages, which have stable URLs. To reproduce the Odoo test locally, see [`examples/odoo`](examples/odoo/docker-compose.yml) and [`scripts/inject-proxy.mjs`](scripts/inject-proxy.mjs).
4. **Enable Gemini Nano** (optional, recommended): Chrome 139+ desktop, ≥ 20 GB free disk, `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` → *Enabled*, restart, then press **Enable on-device AI** in the widget (one-time model download).

All companies, people, invoices and policies in the demo are fictional.

---

## The problem

Enterprise software (ERP, HR, fleet, finance) has hundreds of screens and unwritten rules: *which account do I
debit? which vehicle class for 8 people? does this bill need CFO approval?* New employees get lost; generic browser
agents don't know company rules; digital-adoption platforms are cloud-only with per-seat pricing; and asking every
employee to buy an AI subscription doesn't scale.

## The idea: learn rarely in the cloud, run daily on the device

| | **Learn** (rare, smart) | **Run** (every day, cheap) |
|---|---|---|
| Who | Admin / domain expert, in the **FlowPilot console** | Every employee, in the **widget** inside the app |
| Model | Cloud Gemini (`gemini-3.5-flash`, `-flash-lite` when busy) via Firebase AI Logic | **Gemini Nano in Chrome** via Firebase AI Logic `PREFER_ON_DEVICE` |
| Input | Site scan, live teaching (voice + screen), demonstration + interview, SOPs / manuals | Text, voice (on-device speech), invoice photo |
| Output | **Flow Cards**: navigation + fields + declarative business rules (JSON) | Pick a Flow Card, extract values, apply rules, fill, ask for missing fields, answer policy questions |
| Cost | A few cloud calls per workflow, once | **$0 per request** on capable devices |

## What it does

**For employees** (one `<script>` tag in the app):
- **Do a task by asking** — Nano classifies the request to a Flow Card and extracts the values on-device; the rule engine adds derived values (vehicle class, accounts, due date, description format), tagged `rule`.
- **Read a document photo on-device** — attach an invoice; multimodal Nano reads vendor, number, date, amount; rules add account, due date and the CFO-approval warning.
- **Ask for what's missing** — "I still need: Flight number"; the employee types or says it and only that field is filled.
- **Navigate** — "where is the trial balance?" opens it, including menus that only render when opened (learned site map).
- **On-device policy Q&A** — answered from the learned rules, never leaving the device.
- **Voice input** with Chrome's on-device speech recognition; **large view** for accessibility; **guide-only** mode.
- **Safety** — never presses Save/Submit, never touches password/OTP/card fields, shows rule notes and warnings at review.

**For admins** — the **FlowPilot console** (separate page, Google or username/password sign-in):
- **Tenants**: create one per app → FlowPilot generates the **embed line**; restrict it to **allowed domains**.
- **Policy** for weaker devices: *sponsor everyone* (cloud fallback with a per-user daily cap), *capable devices only* (zero cloud cost), *cloud only*.
- **Company documents** (SOPs, manuals) that cloud Gemini turns into rules.
- **Teaching sessions** — *only admins can teach*: the console creates a private, expiring link (one method, one domain). Opening it shows a confirmation banner in the app; results flow back to the console:
  - **Scan the app** — explores every menu (dropdowns/popovers too), opens list screens' *New* form, snapshots form structure (never values), drafts a Flow Card per form using the documents.
  - **Live teaching** — the expert shares the app tab and talks; FlowPilot listens (on-device speech), watches (one keyframe per pause) and asks spoken follow-up questions; *Finish* drafts every workflow shown.
  - **Record + interview** — the expert demonstrates once; Gemini interviews the admin in the console.
- **Flow Card library**, **usage** (on-device share, latency, cloud spend avoided) and a **metadata-only audit log**.

## Works on apps it has never seen

FlowPilot ships no per-app adapters. A small compatibility layer (`src/flowpilot/compat.js`) relies on patterns most
web UIs share — the approach of browser agents like Tencent's BrowserSkill:

| Pattern | How FlowPilot handles it |
|---|---|
| Menus rendered on demand (dropdowns, popovers in overlay containers) | Click each toggle, collect links that *appeared anywhere*, store a **site map** of click paths |
| Forms without `<form>` (div-based UIs) | Smallest container with ≥ 2 labelled inputs + a Save/Submit control |
| Autocomplete / many-to-one pickers (ARIA combobox) | Type, wait for the suggestion list, pick the best match |
| Text date pickers | ISO date → the page locale's format |
| History-API routing (SPAs) | Route-change detection via Navigation API / `popstate` / polling |
| Apps that forbid framing (`X-Frame-Options`) | The scanner runs visibly in the app tab and resumes across page loads |
| Unstable ids | Prefer `data-testid`, `name`, `aria-label`, wrapper `name`, semantic classes |

**Tested on Odoo 18 Community** (open-source ERP) with the *same embed line*: the scanner discovered the app menus
and the Quotation, Invoice, Purchase, Employee, Vehicle and Time Off forms; Nano then ran "Create a quotation for
Deco Addict" on-device — three menu clicks, the customer autocomplete filled, Save highlighted. See
[examples/odoo](examples/odoo) to reproduce it locally.

## How Firebase is used

- **Firebase AI Logic** (`src/flowpilot/ai.js`) — `getGenerativeModel(ai, { mode, inCloudParams, onDeviceParams })` with
  `InferenceMode.PREFER_ON_DEVICE` / `ONLY_ON_DEVICE` / `ONLY_IN_CLOUD` chosen by the tenant policy; `response.inferenceSource`
  drives the on-device / cloud badge and usage metrics; structured output via `responseJsonSchema` (cloud) and
  `promptOptions.responseConstraint` (Nano); multimodal on-device input (`expectedInputs: [{ type: 'image' }]`) for invoices;
  an idle-time Nano warm-up removes the ~12 s cold start. Cloud Gemini powers learning (`learn.js`, `live-teach.js`).
- **App Check** (reCAPTCHA Enterprise in production, debug token only in dev builds) — enforced for AI Logic.
- **Cloud Firestore** (`src/flowpilot/store.js`, [`firestore.rules`](firestore.rules)) — tenants (admin-only), a public
  config sub-document the widget reads (no personal data), teaching sessions + results, usage counters, audit log.
- **Firebase Authentication** — Google and email/password sign-in for the console; rules check verified admin emails.
- **Firebase Hosting** — demo app, console and the cross-origin `embed.js` (CORS headers).

```
 ┌──────────── FlowPilot console (admin) ────────────┐        ┌──────── Any web app ─────────┐
 │ tenants · embed line · allowed domains · policy    │        │  <script src=…/embed.js      │
 │ documents · teaching sessions · library · audit    │        │   data-tenant="acme">        │
 └──────┬──────────────────────────────┬──────────────┘        │  widget ─ Gemini Nano        │
        │ cloud Gemini (AI Logic)      │ Firestore             │  (AI Logic PREFER_ON_DEVICE) │
        ▼                              ▼                       │  rule engine · compat layer  │
   draft Flow Cards  ───────►  tenants/{t}/public/config ◄──────┤                              │
                                sessions/{id}/results  ◄────────┤  teaching session link:     │
                                                                │  scan · live · record        │
                                                                └──────────────────────────────┘
```

## Security & privacy

- **App Check enforced** for Firebase AI Logic; the dev debug token is never shipped in `dist`.
- **Employees' requests stay on their device** when Nano is available; documents go to the cloud only while an admin teaches.
- **Only admins can teach** — teaching sessions are admin-created, random-id, single-domain, expiring links; Firestore rules accept results only for open sessions.
- **Domain whitelist** per tenant (client-side gate; the widget stays hidden elsewhere).
- **No personal data in what widgets read** — admin emails live in the admin-only tenant document.
- **Sensitive fields** (`password`, `cc-*`, `one-time-code`, `data-fp-sensitive`) are never read, recorded, scanned or filled; **FlowPilot never submits**.
- **Audit log is metadata-only** — no input values or request text.
- **Live teaching without the Gemini Live API** — turn-based (one screenshot + short transcript per pause, on-device speech-to-text) for cost, and because the Live WebSocket doesn't carry the App Check token in this SDK version.

## Try it

| Prompt (demo app) | What happens |
|---|---|
| `Book a car for 8 people to SEA airport tomorrow at 6:30am, flight AS 215` | Van 16 seats + cost center by rule, date/time resolved — on-device |
| `Book a car for 2 people to JFK airport tomorrow at 7am` → `UA 1234` | Asks for the flight number, fills only that field |
| `Record a $2,500 service fee from Pinecrest Labs, paid by wire, invoice INV-2026-118` | Debit 1010 / credit 4000 by rule |
| attach [`invoice-nimbus.png`](public/samples/invoice-nimbus.png) + `Record this vendor invoice` | Nano reads the invoice; account 6100, due date +30 days, CFO warning |
| `What is the approval limit for vendor bills?` | Answered on-device from the learned SOP rule |
| `Where can I see the trial balance?` | Opens the report |

Measured on Chrome 158 / Windows / Gemini Nano after warm-up: classify 1–2 s, extraction 2–3 s, invoice image ~4–9 s, menu pick 1–2 s.

## Run locally

```bash
npm install
cp .env.example .env.local      # your Firebase web config + App Check keys
npm run dev                      # demo app http://localhost:5173 · console /admin.html
npm run build                    # dist/ (index.html, admin.html, embed.js)
FIREBASE_TOKEN="$(gcloud auth print-access-token)" node scripts/deploy-hosting.mjs <project-id>
```

Firebase setup: create a web app; enable Firebase AI Logic (Gemini Developer API); register App Check (reCAPTCHA
Enterprise for your domains + a debug token for localhost) and enforce it; enable Firestore and deploy
[`firestore.rules`](firestore.rules); enable Authentication (Google and/or email/password).

**Embed in your app** (the console generates this line for each tenant):

```html
<script type="module" src="https://<your-flowpilot-host>/embed.js" data-tenant="acme-erp-x7k2" data-user="{{ current_user.name }}"></script>
```

**Try it on Odoo** (or any app) without changing its code: [`examples/odoo`](examples/odoo/docker-compose.yml) +
[`scripts/inject-proxy.mjs`](scripts/inject-proxy.mjs), which adds the embed line to every HTML page (and blocks Odoo's
database manager when exposed through a tunnel).

## Project layout

```
index.html, src/erp/          Fictional "Acme ERP" host app (Blueprint.js look, 40+ screens)
admin.html, src/console/      FlowPilot console (tenants, policy, documents, teaching sessions, library, usage, audit)
src/flowpilot/
  embed.js                    one-line drop-in entry (config sync, domain check, teaching sessions)
  ai.js                       Firebase AI Logic: hybrid model, App Check, image parts, Nano warm-up, cloud chat
  brain.js                    classify / extract / navigate / policy Q&A (small, schema-constrained prompts)
  engine.js, rules.js         deterministic executor + declarative rule engine
  compat.js, dom-index.js     cross-app layer: menus, div forms, comboboxes, routes, stable selectors
  scan.js                     app scanner (hidden frame or resumable in-tab)
  live-teach.js, learn.js     live teaching (screen keyframes + on-device speech + spoken questions), Flow Card drafting
  teach-session.js, store.js  admin-created teaching sessions; Firestore tenant store
  widget.js, speech.js, icons.js  employee UI
firestore.rules               security rules
examples/odoo, scripts/       Odoo integration test, inject proxy, Hosting deploy
```

## Built during the hackathon

Everything in this repository was written during the #BuildHybridAI submission period. Development used AI coding
assistants (Claude Code). Third-party libraries are listed in [NOTICE.md](NOTICE.md); design ideas from BrowserSkill,
browser-use, Nanobrowser and Brow were re-implemented, no code copied.

## Roadmap

WebMCP export of Flow Cards; Chrome-extension packaging for apps whose source can't be changed; server-side domain
enforcement; Flow Card versioning with an approval workflow; more languages as Gemini Nano expands.

## License

[GNU AGPL-3.0](LICENSE). Third-party notices in [NOTICE.md](NOTICE.md).
