# Demo video script (≈ 2:59)

Recorded with Chrome DevTools screencast on the live system (fictional data). Narration and character voices are synthetic (TTS); the live-teaching AI questions are the real questions Gemini asked during the recording. A cursor overlay and captions were added for readability.

## Title
> Every company runs on web apps that not everybody fully understands. FlowPilot learns them once, then guides every employee, right on their own device.

## Employee asks (Acme ERP, Gemini Nano on-device)
> Meet Jordan in Sales. Booking a company car means the right menu, the vehicle policy, the cost center, and a flight number for airport trips.
> With FlowPilot, Jordan just asks. Gemini Nano, running on-device through Firebase AI Logic, picks the workflow and extracts the details locally. Company rules add the rest: eight people means a sixteen-seat van. FlowPilot fills the form, and Jordan reviews and submits.

## Invoice photo + voice answer
> A supplier invoice? Attach the photo. Nano reads it on the device, and the rules pick the expense account, set the due date, and flag that it needs CFO approval.
> If something is missing, FlowPilot asks, and Jordan can simply answer by voice, with on-device speech recognition.

## FlowPilot console
> Admins work in the FlowPilot console. Each app is a tenant: FlowPilot generates the one-line embed snippet, and the widget only runs on the domains you allow. You decide who gets the assistant, and the usage panel shows most requests never touch the cloud.

## Admin-only teaching session: scan an unseen app (Odoo)
> Now the hard part: an app FlowPilot has never seen. An open-source ERP, with the same embed line. Only an admin can start a teaching session. The private link opens the app, and after one click, FlowPilot explores every menu, even dropdowns that render on demand, and reads the structure of each form, never the data.
> Cloud Gemini drafts a Flow Card for every form it found. One click saves it.

## Employee on Odoo, on-device
> Moments later, an employee just asks. On-device, FlowPilot navigates three menus, fills the customer picker, and highlights Save.

## Live teaching (voice + shared tab)
> Some knowledge only lives in people's heads. In live teaching, the expert shares the app tab and simply talks. FlowPilot listens on-device, watches the screen, and asks questions out loud, sending one screenshot per pause instead of a costly stream.
> Press Finish, and the whole conversation becomes draft Flow Cards.

## Architecture & close
> Learn once in the cloud. Run on every device. Built with Firebase AI Logic hybrid inference, App Check, Firestore and Authentication, and fully open source. FlowPilot.

## Character lines
- Jordan (voice answer): “UA 1234.”
- Expert (live teaching): “The most common one is booking a company car. Up to three people get a sedan, up to six an SUV, and more than that a sixteen-seat van.”
