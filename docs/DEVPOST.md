## Inspiration

Every company runs on web apps that not everybody fully understands. An ERP has hundreds of screens and a thousand unwritten rules: *which account do I debit? which vehicle class for eight people? does this bill need CFO approval?* New hires get lost, experts become help desks, and the knowledge lives in people's heads. Generic browser agents don't know company rules; digital-adoption tools are cloud-only and priced per seat. We wanted the opposite: **teach the app once, then help every employee for free, privately, on their own device.**

## What it does

**FlowPilot is a drop-in AI co-pilot for business web apps** — one `<script>` tag.

**Employees** just type, say, or snap what they need. *"Book a car for 8 people to SEA airport tomorrow 6:30, flight AS 215."* FlowPilot picks the workflow, extracts the details **on-device with Gemini Nano**, applies the company's rules (8 people → 16-seat van, cost center from the department), opens the right screen, fills the form, and waits for the employee to press Save. It reads **invoice photos on-device**, **asks for missing fields** ("airport trips need a flight number" — answered by voice with on-device speech recognition), answers **policy questions** offline, and never touches passwords or presses Submit.

**Admins** use the **FlowPilot Console**, a separate app:
- **Tenants → generated embed line → allowed domains.**
- **Policy for weaker devices**: sponsor cloud fallback (with a daily cap), capable-devices-only (zero cloud cost), or cloud-only.
- **Company documents** (SOPs, manuals) that Gemini turns into business rules.
- **Admin-only teaching sessions** — private, expiring links that open the app in teaching mode:
  - **Scan the app** — FlowPilot explores every menu (even dropdowns that render on demand), opens *New* forms, reads form *structure* (never data) and drafts a **Flow Card** per form using the SOPs.
  - **Live teaching** — the expert shares the app tab and simply *talks*; FlowPilot listens on-device, watches one screenshot per pause and **asks follow-up questions out loud**, then drafts every workflow shown.
  - **Record + interview** — demonstrate once, answer Gemini's questions.
- **Flow Card library**, **usage** (on-device share, latency, cloud spend avoided) and a **metadata-only audit log**.

**It works on apps it has never seen.** With the *same embed line* we tested Odoo 18 Community (open-source ERP), which forbids framing and renders its menus on demand: the scanner visited **40 screens**, mapped **62 menu entries** and drafted **16 Flow Cards** (quotations, invoices, purchase orders, employees, time off…); then Nano ran *"Create a quotation for Deco Addict"* on-device — three menu clicks, the customer autocomplete filled, Save highlighted.

## How we built it — Firebase AI Logic hybrid inference

- **Run phase, on-device:** `getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, onDeviceParams, inCloudParams })`. Small, schema-constrained prompts (`promptOptions.responseConstraint` on Nano, `responseJsonSchema` in the cloud) classify the request, extract values, pick a menu target or answer a policy question. **Multimodal Nano** (`expectedInputs: [{type:'image'}]`) reads invoices. `response.inferenceSource` drives the on-device/cloud badge and usage metrics. An idle-time warm-up removes Nano's ~12 s cold start (warm calls ≈ 1–3 s).
- **Policy → inference mode:** *sponsor everyone* = `PREFER_ON_DEVICE` with a per-user cloud cap; *capable devices only* = `ONLY_ON_DEVICE`; *cloud only* = `ONLY_IN_CLOUD`.
- **Learn phase, cloud:** Gemini 3.5 Flash (Flash-Lite fallback) drafts Flow Cards from scans, live-teaching transcripts + keyframes, demonstrations and SOP PDFs.
- **Deterministic execution:** the model never clicks freely. It only picks a Flow Card and extracts values; navigation, derived values and validation come from a declarative rule engine (map, range, const, template, addDays, requiredIf, notEqual, min/max).
- **Cross-app compatibility layer** inspired by BrowserSkill-style agents: ARIA comboboxes, menus rendered in overlay containers, div-based forms, History-API routing, apps that forbid framing (in-tab resumable scan), stable selectors.
- **Firebase platform:** **App Check** (reCAPTCHA Enterprise) enforced for AI Logic; **Firestore** for tenants, a public config document the widget reads, teaching sessions + results, usage and audit (with security rules); **Authentication** (Google + username/password) for the console; **Hosting** for the demo, console and the cross-origin `embed.js`.
- Vite + vanilla JS, Blueprint.js CSS, driver.js for spotlights, Chrome's on-device Web Speech.

## Challenges we ran into

- **Small model, big app:** Nano can't see 40 screens. We moved knowledge into Flow Cards and rules, kept prompts tiny and schema-constrained, and added an on-device menu picker before any cloud fallback.
- **Cold start:** the first Nano prompt took ~12 s; an idle-time warm-up fixed it.
- **Real apps are messy:** menus that don't exist until opened, forms without `<form>`, autocomplete pickers, locale date pickers, `X-Frame-Options: DENY`. Odoo broke every assumption our demo app made — which is exactly why we built the compatibility layer.
- **Live teaching without the Live API:** continuous audio/video streaming is costly and its WebSocket doesn't carry the App Check token in this SDK version, so we built a turn-based loop: on-device speech-to-text, one keyframe per pause, spoken questions via TTS.
- **Trust:** only admins can teach (expiring session links), the widget runs only on allowed domains, what widgets read contains no personal data, and the audit log never stores what users typed.

## Accomplishments that we're proud of

- **91% of requests answered on-device** in our test runs; each costs $0.
- The same embed line works on a fictional ERP and on a real open-source ERP it had never seen.
- A full product, not a demo script: console, tenants, policies, teaching, library, usage, audit.

## What we learned

Hybrid inference changes the economics: put the *smart, rare* work (learning) in the cloud and the *frequent, simple* work (choosing and extracting) on the device. With good structure (Flow Cards + rules), a small on-device model is enough for daily work.

## What's next for FlowPilot

WebMCP export so Gemini in Chrome and other agents inherit the same business rules; a Chrome extension for apps whose code can't be changed; server-side domain enforcement; Flow Card versioning and approvals; more languages as Gemini Nano expands.

## Try it

- Demo app (fictional Acme ERP): https://flowpilot-hybrid-11294530.web.app
- Console: https://flowpilot-hybrid-11294530.web.app/admin.html — test account `judge@example.com` / `FlowPilot-Judge-2026`
- Code (AGPL-3.0): https://github.com/kaitorecca/flowpilot

*All companies, people, invoices and policies in the demo are fictional. Built during the hackathon with the help of AI coding assistants.*
