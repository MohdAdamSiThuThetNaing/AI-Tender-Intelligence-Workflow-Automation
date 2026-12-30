# Tender Buddy 2.7

A web application that takes a tender from the first email to the final result. It reads tender documents, checks them against a company profile, advises **Go, Hold or No-Go**, and guides the team through approval, proposal preparation, submission and outcome.

**AI reads and advises. Code checks and calculates. People decide.**

All companies, people and tenders in this repository are invented.

## Demo videos

### Full tour (4 min 42 s)

[![Watch the full tour](https://img.youtube.com/vi/j6S9jD5eIe0/hqdefault.jpg)](https://youtu.be/j6S9jD5eIe0)

[Watch the full tour on YouTube](https://youtu.be/j6S9jD5eIe0). It follows one tender from the first email to the final result, then shows every page around it. It shows the current version.

| Time | Part |
|---|---|
| [0:00](https://youtu.be/j6S9jD5eIe0?t=0) | Introduction |
| [0:17](https://youtu.be/j6S9jD5eIe0?t=17) | Identified: an email becomes a tender |
| [0:33](https://youtu.be/j6S9jD5eIe0?t=33) | Duplicates, and one email with five tenders |
| [0:45](https://youtu.be/j6S9jD5eIe0?t=45) | Two closing dates in one document |
| [0:55](https://youtu.be/j6S9jD5eIe0?t=55) | Pursuit: advice, Path to Go and approvals |
| [1:27](https://youtu.be/j6S9jD5eIe0?t=87) | Preparation: folder and cost to bid |
| [1:39](https://youtu.be/j6S9jD5eIe0?t=99) | Addendum, replaced requirements and wrong files |
| [2:04](https://youtu.be/j6S9jD5eIe0?t=124) | The formal Go / No-Go decision |
| [2:15](https://youtu.be/j6S9jD5eIe0?t=135) | Proposal: the compliance matrix |
| [2:25](https://youtu.be/j6S9jD5eIe0?t=145) | Submission |
| [2:35](https://youtu.be/j6S9jD5eIe0?t=155) | Won and lost |
| [2:50](https://youtu.be/j6S9jD5eIe0?t=170) | Register and search |
| [3:01](https://youtu.be/j6S9jD5eIe0?t=181) | Calendar and reminders |
| [3:18](https://youtu.be/j6S9jD5eIe0?t=198) | Ask AI |
| [3:30](https://youtu.be/j6S9jD5eIe0?t=210) | Learning agents |
| [3:39](https://youtu.be/j6S9jD5eIe0?t=219) | Board overview |
| [3:46](https://youtu.be/j6S9jD5eIe0?t=226) | Confidential tenders and roles |
| [4:05](https://youtu.be/j6S9jD5eIe0?t=245) | System health, held-up tenders and backups |
| [4:27](https://youtu.be/j6S9jD5eIe0?t=267) | On any screen |

The screens show sample data. Reading and advice in this video come from the fixed rules, without AI. The mailbox, SharePoint, WorkflowMax and Teams are simulated. The voice is computer-generated.

Two shorter videos show earlier versions: the [workflow journey (3.5 minutes)](https://youtu.be/cBquXoWvD2M) and an [overview (1.5 minutes)](https://youtu.be/cI_p2uqNo64).

### All 16 scenarios (7 minutes)

[Watch the full walkthrough on YouTube](https://youtu.be/co7Tc-QuEWM). It was recorded before the new name and design, so the screens look different. The workflow is the same, except that an addendum must now be read before the work goes on.

<details>
<summary>Scenarios and times</summary>

**Recorded with Google Gemini**

| Time | Scenario | What it shows |
|---|---|---|
| [0:17](https://youtu.be/co7Tc-QuEWM?t=17) | 1. Register from a document | Gemini reads PDF, Word, email and ZIP files |
| [0:30](https://youtu.be/co7Tc-QuEWM?t=30) | 4. Detect a duplicate | The same tender from another portal does not create a second record |
| [0:38](https://youtu.be/co7Tc-QuEWM?t=38) | 3. Several opportunities | One email becomes five tenders |
| [0:44](https://youtu.be/co7Tc-QuEWM?t=44) | AI assessment | Score, reasons, advice and source quotes |
| [1:19](https://youtu.be/co7Tc-QuEWM?t=79) | 7. Pursue decision | The Portfolio Leader starts the preparation |
| [1:32](https://youtu.be/co7Tc-QuEWM?t=92) | 8. Tender folder | Folders and files in the simulated library |
| [1:43](https://youtu.be/co7Tc-QuEWM?t=103) | 9. Formal Go decision | The Executive decides, not the AI |
| [1:57](https://youtu.be/co7Tc-QuEWM?t=117) | 12. Submission | Time, method, confirmation number and documents |
| [2:22](https://youtu.be/co7Tc-QuEWM?t=142) | 16. AI assistant | Answers with sources, and says when it finds none |

**Recorded with fixed rules, without AI**

| Time | Scenario | What it shows |
|---|---|---|
| [2:44](https://youtu.be/co7Tc-QuEWM?t=164) | 2. Register before the documents arrive | Manual entry, completed later from a ZIP file |
| [3:15](https://youtu.be/co7Tc-QuEWM?t=195) | 5. Addendum | A new closing date on the existing tender |
| [3:36](https://youtu.be/co7Tc-QuEWM?t=216) | 6. Failed mandatory requirement | No-Go, whatever the score |
| [4:10](https://youtu.be/co7Tc-QuEWM?t=250) | 10. Unauthorised approval | The server refuses with status 403 |
| [4:36](https://youtu.be/co7Tc-QuEWM?t=276) | 11. Compliance matrix and handover | Requirements, checklist and proposal package |
| [5:00](https://youtu.be/co7Tc-QuEWM?t=300) | 13. Won tender | Project handover to a simulated WorkflowMax |
| [5:12](https://youtu.be/co7Tc-QuEWM?t=312) | 14. Lost tender | Reasons, lessons learned and archive |
| [6:05](https://youtu.be/co7Tc-QuEWM?t=365) | 15. Failed synchronisation | Recovery without lost or repeated files |

The voice is computer-generated, and waiting times are sped up.

</details>

## Who does what

| | Work |
|---|---|
| **AI (Google Gemini)** | Reads documents, classifies emails, extracts details, judges eight scoring criteria, answers questions, reads scanned PDFs |
| **Code** | Checks every AI quote against the document, finds duplicates, calculates the score, applies the rules, controls access, keeps folders and history up to date |
| **People** | Confirm details, choose Pursue or Decline, make the formal Go / No-Go decision, submit the tender, record the result |

## Workflow

```mermaid
flowchart TD
  IN["Email, upload or manual entry"] --> W["Tender Watcher reads it and code checks every quote"]
  W -->|New tender| ID[Identified]
  W -->|Not clear| P["A person settles it"]
  P --> ID
  ID --> AN["Go / No-Go Analyst gives a score and advice"]
  AN --> PU{"Pursuit decision<br/>Portfolio Leader"}
  PU -->|More information| PU
  PU -->|Decline| X[Declined]
  PU -->|Pursue| PR["Preparation<br/>Tender Coordinator"]
  PR --> GO{"Go / No-Go<br/>Executive"}
  GO -->|Hold| GO
  GO -->|No-Go| X
  GO -->|Go| PP["Proposal<br/>compliance matrix"]
  PP --> SU["Submission<br/>a person submits"]
  SU --> AW[Awaiting result]
  AW --> WON["Won<br/>project handover"]
  AW --> LOST["Lost<br/>lessons learned"]
  AD["Addendum"] -.->|A person must read it| PR
  AD -.->|After Go, it can send the tender back| GO
```

| Stage | Who acts | What has to happen before the next stage |
|---|---|---|
| **Identified** | AI and code | The file is read, the tender is registered, and the first assessment is done. The screen shows each step live. |
| **Pursuit decision** | Portfolio Leader | Pursue, Decline, or ask for more information. A leader decides only for the own portfolio. |
| **Preparation** | Tender Coordinator | A closing date, a responsible person and a folder. Conflicting information is resolved. The cost to bid can be estimated. |
| **Go / No-Go** | Executive | Go, No-Go or Hold, with a reason. Go is refused while a mandatory requirement is not met or after the closing date. |
| **Proposal** | Coordinator, Project Manager, Reviewer | Every mandatory requirement is met and has a response. Then the final compliance review is confirmed. |
| **Submission** | Tender Coordinator | A person submits the tender outside the app, and records how. The app never submits. |
| **Awaiting result** | Coordinator or Portfolio Leader | Won creates the project handover. Lost asks for the reasons and the lessons learned. |

These rules apply along the way:

- **Addendum:** the tender cannot go to review, Go or submission until a person has read what changed. After a Go, the coordinator can send it back to the Go / No-Go decision. A new mandatory requirement opens a finished compliance review again.
- **Reminders:** after 24 and 48 hours without a decision, and 3 days and 1 day before the closing date. An administrator can change these times.
- **Cover:** while a person is away, the chosen stand-in decides. The record shows both names.
- **Withdraw:** possible from every open stage, with a reason.
- **Advice is never a decision.** AI cannot move a tender past the pursuit decision.

The names in the table are the default roles. [Who may do what](#who-may-do-what) lists all rights.

## Menu

| Group | Pages | Who sees it |
|---|---|---|
| | Home, Inbox, Tenders, Ask AI | Everybody. Inbox: people who may add tenders |
| **Decide** | Approvals, Overview | Everybody |
| **Plan** | Calendar, Reminders | Everybody |
| **AI** | Agents, Evals and prompts | Evals and prompts: administrator only |
| **Admin** | Users, Audit log, System health, Settings | Administrator only |

A confidential tender appears only to the people who may see it, on every page. This is checked twice: by the application, and by row level security in the database. `npm run rls:check` shows how many tenders the database gives to each person.

## Who may do what

These are the default rights. An administrator can change them in **Settings**. The server checks every request, so a hidden button is never the only protection.

| Right | Administrator | Tender Coordinator | Portfolio Leader | Executive | Project Manager | Reviewer |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| See tenders that are not confidential | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| See confidential tenders | ✓ | ✓ | ✓ | ✓ | Own only | Own only |
| Add tenders and upload documents | ✓ | ✓ | ✓ | – | – | – |
| Edit details, assign people, manage folders | – | ✓ | – | – | – | – |
| Import the Excel register | – | ✓ | – | – | – | – |
| Decide: Pursue or Decline | – | – | Own portfolio | – | – | – |
| Decide: Go, No-Go or Hold | – | – | – | ✓ | – | – |
| Work on compliance and the proposal | – | ✓ | – | – | ✓ | ✓ |
| Record the submission | – | ✓ | – | – | – | – |
| Record the result | – | ✓ | ✓ | – | – | – |
| Users, settings, audit log, system health, agents, evals | ✓ | – | – | – | – | – |

"Own only" means a tender for which this person is the responsible person.

- **No role can do everything.** The person who runs the system does not make tender decisions, and the person who prepares a tender does not approve it.
- **An administrator can change the rights, also the own rights.** The audit log records every change of the settings. Give this role to few people.
- **A stand-in** gets the right to decide, and to see confidential tenders if the absent person can, only on the chosen days.
- **Outside the app,** whoever has the database password, the server or a backup file can read everything, also confidential tenders. Row level security does not protect against that. Keep this access with the people who run the system.

## Features

### Read and register

- **Intake:** PDF, Word, Excel, email (`.eml`) and ZIP files, or manual entry before the documents arrive. An email with five opportunities creates five records.
- **Email classification:** new tenders, digests, addenda, deadline extensions, correspondence, Go / No-Go messages, outcomes and general email. An addendum updates the existing tender. If it arrives before its tender, it waits and is read again as soon as the tender is registered.
- **Inbox and tender watcher:** reads new email from a Microsoft 365 mailbox through Microsoft Graph, about every 15 seconds. A tender email is registered, matched and assessed by itself, with a Go, Hold or No-Go advice. People still make every decision. Without Azure settings, a clearly labelled simulated mailbox is used. See [Mailbox](docs/MAILBOX.md).
- **Evidence:** every extracted value keeps its source quote. If the quote is not in the document, the value is thrown away.
- **Two closing dates:** when one document states two closing dates, the app uses the earlier one, shows both and asks a person to choose.
- **No lost requirement:** an insurance or qualification that the AI puts only in its list is added to the requirements by code, with its source.
- **Wrong tender check:** a file that names another tender is held back, and no date changes until a person confirms it.
- **Live progress:** each new file shows its real step (received, reading, comparing, ready), the time so far and the usual time.
- **Register:** search, filter, sort, Excel export, and Excel import with conflict handling.

### Decide

- **Assessment:** 11 weighted criteria with reasons. A failed mandatory requirement always gives No-Go, whatever the score.
- **Path to Go:** shows which changes would turn Hold or No-Go into Go, with the new score. It uses the scoring rules, not AI, and changes nothing.
- **Decision brief:** one page for the person who decides, to print or save as PDF.
- **Cost to bid:** estimated hours, cost and share of the contract value beside the decision. People enter the hours; AI does not guess them.
- **Approvals:** six roles with configurable permissions, and one page with every tender that waits for a decision, who decides, and the decision brief. The server checks every request.
- **Overview for the board:** closing dates ahead, open tenders by stage, AI advice, results, and the latest human decisions beside the AI advice. All numbers come from the register. **Present** opens any page in full screen with larger text, and the arrow keys show the overview one part at a time.

### Keep the work moving

- **Today:** a line of coming closing dates, and the path of each tender through the seven stages.
- **Addendum summary:** shows the old and new values, the new requirements and which older ones to check again. One press marks an old requirement as replaced: it leaves the score, the new rule takes its place, and it can be undone. A deliverable or an evaluation weight that changed shows its new value beside the old text. The tender cannot go to review, Go or submission until a person has read it.
- **Calendar:** closing dates and internal deadlines of a month, with a warning when dates of one person clash. A closing date opens in Outlook, and all dates download as an `.ics` file.
- **Reminders:** decisions that wait too long and closing dates, sent to Microsoft Teams or to a simulated channel. See [docs/REMINDERS.md](docs/REMINDERS.md).
- **Cover:** a stand-in decides while a person is away, only on the chosen days. The record shows both names.
- **Documents:** folders with configurable names and paths, versions, automatic retries and safe repeats, in a simulated SharePoint library. The **Folder** tab shows the real folders and files of a tender.
- **Proposal and project handover:** compliance matrix, checklist, internal deadlines and structured packages.

### AI agents

- **Four agents:** the Tender Watcher reads, the Go / No-Go Analyst compares, the Tender Assistant answers, and the Improvement Agent learns from corrections. Each has its own prompt, switch, test and list of work, on the **Agents** page. They work through the job queue and never call each other. People make every decision.
- **Ask AI:** one page for all questions. Choose the Tender Assistant, the Tender Watcher or the Go / No-Go Analyst, and one tender or all of them. The answers show their sources and respect permissions. Ask by typing or by voice, on Home too: the app writes down the question, then answers it in text. Voice needs AI and a microphone.
- **Evals and prompts:** the Improvement Agent learns from corrections in the background. It tests each lesson, and an administrator approves it before an agent uses it. Every version can be used again.

### Security and administration

- **Two locks on confidential tenders:** the application checks who may see a tender, and row level security in PostgreSQL checks it again. It covers the documents, emails, AI records and audit entries of the tender too.
- **System health (administrator only):** the state of every part, held-up tenders with the person who can solve them, errors with their number, sign-in activity, AI quality by week, backups, and a history of problems. The menu shows the number of open problems. Real problems also go to the Microsoft Teams channel when one is connected.
- **Backups:** one press, or every day while the app runs. Each backup is read back to check it, and the newest 14 are kept.
- **Audit log:** append-only, with filters and Excel export.
- **Users and AI budget:** accounts with a first password that must be changed, and a monthly limit that stops the agents before the cost runs away.

### On every page

- **Search or ask:** Command K (or Ctrl K) finds a tender or passes a question to the assistant, from any page.
- **Long lists:** each page is a bar that shows what it holds, such as its closing dates. Red marks a page with a tender that closes within 7 days.
- **Look:** dark and light colours, a menu that can be made narrow, and a page frame that also works on a phone.

## Technology

Next.js 16, React 19, TypeScript, PostgreSQL, Google Gemini, Zod and Vitest.

## Quick start

You need Node.js 20.9 or newer and PostgreSQL 14 or newer. The database user must be allowed to create a role, because row level security uses its own role, `tender_app`.

```bash
npm install
npm run setup          # creates .env.local with a random demo password
createdb tender_desk
npm run db:migrate
npm run db:seed        # creates six demo users
npm run samples        # creates invented tender files in samples/
npm run dev            # http://localhost:3100
```

`npm run setup` assumes a local PostgreSQL that accepts your system user name, as Homebrew does. Otherwise, edit `DATABASE_URL` in `.env.local`.

To use AI, add your key to `GEMINI_API_KEY` in `.env.local` and restart. Without a key, the app reads clearly labelled documents with fixed rules, and every such result says **"Rules, no AI"**.

### Commands

| Command | What it does |
|---|---|
| `npm run build`, then `npm start` | Runs the finished app on port 3100. Repeat both after every change of the code |
| `npm run db:migrate` | Brings the database up to date. Run it after every update. It keeps the data |
| `npm run backup` | Writes one backup and checks it |
| `npm run rls:check` | Shows how many tenders the database gives to each person |
| `npm test` | Runs the automated tests in their own database |

### Settings

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `DEMO_PASSWORD` | Password for all demo users |
| `GEMINI_API_KEY` | Google AI Studio key |
| `GEMINI_MODEL` | Model name. Default: `gemini-3.5-flash` |
| `SHAREPOINT_SIM_DIR` | Folder for the simulated SharePoint library |
| `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `MAIL_ADDRESS` | Microsoft 365 mailbox. Set all four, or none for the simulated mailbox |
| `TEAMS_WEBHOOK_URL`, `APP_URL` | Reminders and problem messages in Microsoft Teams. Empty means the simulated channel |
| `MAIL_CHECK_SECONDS` | Time between two checks. Default: 15 |
| `BACKUP_DIR` | Folder for backups. Default: `tender-buddy-backups` in your home folder |
| `PG_BIN` | Folder with `pg_dump`, only when the app does not find a version that fits the database |

Git ignores `.env.local`. Never commit a key.

### Demo users

| Email | Role | Main rights |
|---|---|---|
| `coordinator@example.test` | Tender Coordinator | Intake, preparation, folders, submission, result |
| `leader@example.test` | Portfolio Leader (Water) | Pursue or Decline, result |
| `executive@example.test` | Executive | Formal Go, No-Go or Hold |
| `pm@example.test` | Project Manager | Compliance work |
| `reviewer@example.test` | Reviewer | Compliance work |
| `admin@example.test` | Administrator | Users, audit log, system health, evals and settings. No approvals by default |

The password for all of them is `DEMO_PASSWORD` in `.env.local`.

## Try it

1. Sign in as the Coordinator and add `samples/01 Water master plan tender.pdf`.
2. Open the tender. Select **Source** beside a value to see the quote and page.
3. Sign in as the Leader and choose **Pursue**.
4. As the Coordinator, choose a responsible person and create the folder. Select **Open folder** to see its content.
5. Send the tender to review.
6. Sign in as the Executive and choose **Go**.

The [demo video](https://youtu.be/co7Tc-QuEWM) and the [demonstration script](docs/DEMO.md) cover all 16 required scenarios.

## How the advice is calculated

1. Gemini gives eight criteria a score from 0 to 100. Code calculates the other three: mandatory requirements, capability gaps and time left.
2. Code calculates the weighted average. Criteria without enough information are left out.
3. By default, 70 or more is Go, 50 to 69.9 is Hold, and less than 50 is No-Go.
4. Fixed rules come last:
   - A mandatory requirement that is not met, or a closing date that has passed, gives No-Go.
   - A mandatory requirement that is not checked or not known limits the advice to Hold.
   - "Not met" needs a plain statement or a limit that is too low. If the company profile is only incomplete, the requirement is "To check".
   - If less than 60% of the total weight could be judged, the advice is Hold.

The weights, thresholds and company profile are starting values. An administrator can change them in **Settings**. The code is `score()` in [`lib/assess.ts`](lib/assess.ts).

## Tests

```bash
createdb tender_desk_test
npm test
npm run typecheck
```

There are 141 automated tests. 16 run the demonstration scenarios through the real API routes. The others cover damaged files, conflicts, rate limits, concurrent changes, access rules, row level security, wrong tenders, the Improvement Agent, users, the AI budget, error logging, problem messages and backups. They use fixed rules or a local stand-in for Gemini, so they need no key.

`npm run accuracy` is a separate test with the real AI service. It reads the synthetic RFP pack, compares the results with the right answers in `scripts/accuracy-truth.ts`, and records the time and the cost. It needs a Gemini key and the pack in `rfp-pack/`, which is not part of this repository. One full run takes about 15 minutes and costs about US$1.80.

| Result with `gemini-3.5-flash`, 30 December 2026 | |
|---|---|
| First full run | 215 of 230 checks |
| Last full run | 244 of 246 checks |
| The two misses | One Hold instead of Go, and one empty project type |
| Reading and assessing one RFP | About 41 seconds and US$0.09 |

The same ten invented documents were used to find problems and to check the fixes, so real tenders may give other results. The check for two closing dates and row level security were added after the last full run.

The tests erase and rebuild `tender_desk_test`. They refuse any database whose name does not end in `_test`.

## Project structure

| Path | Contents |
|---|---|
| `app/` | Pages and API routes |
| `components/` | User interface |
| `lib/agents/` | The four agents: prompts, registry, runs and tests |
| `lib/ai/` | Connection to Gemini, and the fixed rules |
| `lib/intake.ts`, `lib/match.ts` | Reading files, checking quotes, finding duplicates |
| `lib/closing.ts`, `lib/changed.ts` | Second closing dates, and list entries that an addendum changed |
| `lib/assess.ts` | Scoring and advice |
| `lib/workflow.ts` | Stages, permissions and human decisions |
| `lib/mail/` | Microsoft Graph mailbox, simulated mailbox and the tender watcher |
| `lib/sharepoint/`, `lib/sync.ts` | Document library and folder sync |
| `lib/improve/` | Lessons from corrections, tests and prompt versions |
| `lib/path.ts`, `lib/brief.ts` | Path to Go and the decision brief |
| `lib/plan.ts`, `lib/overview.ts` | Approvals, calendar and the numbers for the overview |
| `lib/db.ts`, `lib/auth.ts` | Database access with row level security, sign-in and permissions |
| `lib/users.ts`, `lib/auditlog.ts`, `lib/budget.ts` | Users, audit log and AI budget |
| `lib/system.ts`, `lib/monitor.ts`, `lib/insight.ts` | System health, the check every minute, and held-up tenders |
| `lib/errorlog.ts`, `lib/backup.ts` | Error log and backups |
| `lib/jobs.ts` | Background work and retries |
| `migrations/` | Database schema |
| `tests/`, `samples/` | Automated tests and invented tender files |
| `scripts/accuracy.ts` | Accuracy test with the real AI service |
| `scripts/backup.ts` | Makes one backup and checks it |
| `scripts/rls.ts` | Shows what row level security lets each person see |

## What is simulated

SharePoint, WorkflowMax and the proposal application are **simulated**, and the app says so on screen. Each one has a defined interface, so a real connection can replace it. Sign-in uses email and password; Microsoft Entra ID is not connected yet. The app makes backups on its own computer. A second copy in another place, a data retention rule and outside monitoring are not part of it. [All known limitations](docs/STATUS.md#known-limitations)

## Documentation

| Document | Contents |
|---|---|
| [Full tour video](https://youtu.be/j6S9jD5eIe0) | One tender from the first email to the final result, and every page around it |
| [Demo video](https://youtu.be/co7Tc-QuEWM) | The 16 scenarios on screen, with spoken explanation |
| [Architecture](docs/ARCHITECTURE.md) | System diagram, database diagram, main decisions, failure handling, Microsoft Graph plan |
| [API](docs/API.md) | Routes, actions, errors and handover packages |
| [Demonstration script](docs/DEMO.md) | The 16 scenarios, step by step |
| [Status](docs/STATUS.md) | AI model and cost, completed features, limitations, next steps |

## Deployment

Run `npm run build` and `npm start` on a server with a persistent disk, behind HTTPS. The simulated library uses the local disk and the background worker runs inside the server process, so serverless hosting such as Vercel does not suit this version.

- **Update:** make a backup, then run `npm install`, `npm run db:migrate`, `npm run build` and `npm start`.
- **Monitoring:** let a service ask `/api/health`. It answers 200 when the app and the database work, and 503 when the database does not. The app cannot report its own complete stop.
- **Backups:** a backup file holds every document and account. Copy it to a second, protected place. [How to restore a backup](docs/ARCHITECTURE.md#watching-the-app)
