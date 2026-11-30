# Devpost submission — FlowPilot

**Tagline (≤200 chars):** Teach once in the cloud, guide forever on-device: a drop-in assistant that knows your company's workflows and rules, and runs on Gemini Nano in Chrome.

**Category:** Best Web / Chrome App

**Built with:** Firebase AI Logic (hybrid inference), Gemini Nano (Chrome Prompt API, multimodal), Gemini 3.5 Flash / Flash-Lite, Firebase App Check (reCAPTCHA Enterprise), Firebase Hosting, Chrome on-device speech recognition, JavaScript, Vite, driver.js

---

## Inspiration
In our day jobs we deploy and support enterprise systems: ERPs, core banking, HR and fleet tools. New employees never know where a screen is, and even veterans forget the unwritten rules. *Which account do I debit for a service fee paid by transfer? Which vehicle class for 8 people? Does this bill need CFO approval?* Generic AI browser agents can click around, but they don't know a company's rules. Digital-adoption platforms do, but they are cloud-only and priced per seat. We wanted the knowledge of a senior colleague, delivered for free on every employee's laptop.

## What it does
FlowPilot is a one-line `<script>` plugin for any web app. It works in two phases:

**Learn (cloud Gemini, rarely)**
- **Live teaching:** the expert shares the screen and simply *talks*, walking through the most common workflows like they would with a new hire. FlowPilot listens with on-device speech recognition, watches the screen and the clicks, asks follow-up questions out loud, and cross-checks the user manual. At the end it drafts a Flow Card for every workflow shown.
- The business owner uploads SOPs and manuals.
- **Scan the site:** FlowPilot visits every menu entry in a hidden frame, finds forms nobody has taught it yet, and has Gemini draft a **Flow Card** for each one. The SOP clauses become declarative rules.
- Or record one demonstration and let Gemini interview the expert (at most 6 questions).

**Run (Gemini Nano, every day)**

An employee types, says, or snaps a photo of what they need. Gemini Nano on the device:
- picks the right Flow Card, or opens the right menu ("where's the trial balance?");
- extracts the values, even from an **invoice image**;
- answers policy questions ("what's the approval limit?").

A deterministic rule engine then:
- derives everything else: accounts, vehicle class, due date, description format;
- navigates, highlights and pre-fills the form;
- asks for anything missing ("I still need the flight number");
- spotlights **Submit**. FlowPilot never submits on its own.

**Admin policy for weaker devices.** The business chooses to *sponsor* cloud fallback (with a daily cap per user) or to show the assistant *only on capable devices* (zero cloud cost). A usage panel shows the on-device share and the cloud spend avoided. An audit log records metadata only.

## How we built it
- **Firebase AI Logic hybrid inference** for every daily call: `getGenerativeModel(ai, { mode, inCloudParams, onDeviceParams })`. The admin policy maps to `PREFER_ON_DEVICE`, `ONLY_ON_DEVICE` or `ONLY_IN_CLOUD`, and `inferenceSource` drives the ⚡/☁ badges and stats.
- **Small, schema-constrained prompts that Nano handles well:** pick one of N (an enum) and fill a JSON schema generated from the Flow Card. The same schema is `responseJsonSchema` in the cloud and `responseConstraint` on device.
- **Multimodal Nano:** `expectedInputs: [{type:'image'}]` lets it read invoices locally. We ask it to copy numbers *as printed*, with separators, and normalize them in code. That fixed a dropped-digit error we saw in testing.
- **Token-budget routing:** oversized prompts go to the cloud, or are refused under capable-only. **Warm-up:** we pre-load Nano when the browser is idle, because the first prompt costs about 12 s and later ones about 1 s.
- **Safety by design:** the LLM never clicks freely. Selectors and rules come from Flow Cards, and the rule engine is data-only (no `eval`), so prompt injection can't trigger arbitrary actions. Password, OTP and card fields are never read or filled. App Check is enforced with reCAPTCHA Enterprise.
- **Ideas from open source** (re-implemented): a VOM-style semantic snapshot and observation budgets from Tencent/BrowserSkill, and indexing interactive elements as browser-use and Nanobrowser do.
- The demo host is a fictional "Acme ERP" with 40+ screens, deployed on Firebase Hosting through its REST API.

## Challenges we ran into
- **Small-model behaviour.** Nano often answered "none" for "change my password". We added an on-device menu picker before any cloud call, so navigation stays at $0.
- **Image numbers.** Nano read 150,000,000 as 1,500,000,000 when asked for digits only. Copying the number as printed fixed it (4 out of 4 runs correct).
- **Cold start.** The first Nano prompt took about 12 s. The idle-time warm-up hides this.
- **Live teaching without the Live API.** Streaming audio and video to the Live API costs a lot, and its WebSocket doesn't carry App Check tokens in our SDK version. So we built live teaching on turn-based multimodal calls instead: a screen keyframe and a transcript are sent only when the expert pauses, speech-to-text runs on-device, questions are read aloud with browser TTS, and the lite model keeps turns low-latency.
- **LLM-authored rules.** Drafts missed thresholds or wrote "today" literally. We tightened the prompt ("every numbered SOP item becomes a rule") and added a `{today}` token and an `addDays` rule type.
- **Setup:** Nano needs 20 GB free disk space, and Chrome throttles timers in hidden windows. Both are now documented.

## Accomplishments that we're proud of
- In testing on Chrome 158 with Nano, every daily flow runs **⚡ on-device**: car booking, journal entry, vendor bill from a photo, leave request, policy Q&A and navigation, at about 1–5 s each.
- We go **from an SOP to a working on-device workflow in about a minute**: scan, draft (about 20 s in the cloud), save, use.
- A clear business model: **the site owner pays once to learn, and guidance is free forever after.**

## What we learned
On-device models shine when the task is shaped for them: enum choices, schema filling and short contexts. Keep the "knowledge" in data (Flow Cards) and use the cloud model to *write* that data.

## What's next for FlowPilot
- Export Flow Cards as **WebMCP** tools, so Gemini in Chrome and other agents inherit the same rules.
- A Chrome extension for apps you can't modify.
- A Firestore-backed library with approval workflows.
- More languages as Nano's supported languages grow.

**Try it:** https://flowpilot-hybrid-11294530.web.app (fictional data; Chrome with Gemini Nano shows ⚡ on-device)
