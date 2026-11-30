# FlowPilot — 3-minute demo video script

Record in Chrome with Gemini Nano enabled, at 1440×900 with 125% zoom so text is readable. Keep the FlowPilot status visible (**⚡ Nano ready**).
Before recording:
- Clear demo state: in Admin, click **Restore examples** and **Reset counters**.
- Pre-download the Nano model and the speech pack.
- Have `invoice-nimbus.png` and `acme-finance-sop.md` ready to attach.

| Time | Screen | Voice-over (EN) |
|---|---|---|
| 0:00–0:15 | Acme ERP dashboard, the sidebar with dozens of menus | "Enterprise apps have hundreds of screens and unwritten rules. Which account? Which vehicle? Who approves? New employees get lost, and generic AI agents don't know your company's rules." |
| 0:15–0:30 | Title card: *Teach once in the cloud, guide forever on-device* | "FlowPilot is a one-line plugin. Cloud Gemini learns your workflows once. Gemini Nano in Chrome guides every employee, for free and privately, using Firebase AI Logic hybrid inference." |
| 0:30–0:55 | Widget: type *Book a car for 8 people to SEA airport tomorrow at 6:30am, flight AS 215* | "I just type what I need. Nano picks the workflow and extracts the details on my device. See the on-device badge. Company rules add the rest: 8 people means a 16-seat van, and the cost center comes from my department. It fills the form, and I always press Submit myself." |
| 0:55–1:15 | 📎 attach the invoice, then *Record this vendor invoice* | "Got a supplier invoice? Attach the photo. Gemini Nano reads it locally: vendor, invoice number, subtotal before tax. The rules pick expense account 6100 for engineering, set the due date 30 days out, and warn that above $10,000 it needs CFO approval." |
| 1:15–1:30 | *Book a car for 2 people to JFK airport tomorrow 7am*, then FlowPilot asks, then 🎤 say "UA 1234" | "If something's missing, FlowPilot asks, because airport trips need a flight number. I answer by voice with on-device speech recognition." |
| 1:30–1:42 | *What is the approval limit for vendor bills?* and *Where can I see the trial balance?* | "Policy questions and navigation run on-device too." |
| 1:42–2:15 | Admin → **Start live teaching** → share the tab → the expert talks: "The most common one is moving stock between warehouses…" → opens *New stock transfer* → the AI asks a question out loud → **Finish** → draft with 5 rules → Save | "How does it learn? Just show it, like you'd show a new colleague. I share my screen and talk. FlowPilot listens on-device, watches the screen and my clicks, reads our user manual, and asks what it can't infer. When I press Finish, cloud Gemini turns the whole session into a Flow Card with real selectors and rules." |
| 2:15–2:20 | Quick cut: Admin → **Scan site** progress line | "It can also scan every screen and draft cards straight from your SOPs. Password forms are always skipped." |
| 2:20–2:35 | Widget: *Move 60 units of LAP-14-I7 to the Chicago warehouse* | "Seconds later, employees use the new workflow on-device, with the approval warning built in." |
| 2:35–2:50 | Admin: policy radios, usage bar, audit table | "The business decides: sponsor cloud fallback for older laptops with a daily cap, or show FlowPilot only on capable devices for zero cloud cost. Usage shows how much cloud spend was avoided, and the audit log never stores what employees typed." |
| 2:50–3:00 | Architecture slide (README diagram) and URL | "The model never clicks freely. Rules are data, App Check is enforced, and nothing is submitted without you. FlowPilot: teach once, guide forever." |

**Shot tips**
- Use the **A+ large view** once (around 1:30) to show accessibility.
- If Nano is cold, open the widget about 10 s before recording so the warm-up finishes.
- Never show `.env.local`, the DevTools Application tab or the gcloud console. Everything on screen should be fictional.
