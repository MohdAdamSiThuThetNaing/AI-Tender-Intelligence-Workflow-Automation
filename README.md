# AI Tender Intelligent Workflow Automation

A web application that takes a tender from the first email to the final result. It reads tender documents, checks them against a company profile, advises **Go, Hold or No-Go**, and guides the team through approval, proposal preparation, submission and outcome.

**AI reads and advises. Code checks and calculates. People decide.**

All companies, people and tenders in this repository are invented.

## Demo video

[![Watch the demo video](https://img.youtube.com/vi/aXHemD9HDuY/hqdefault.jpg)](https://youtu.be/aXHemD9HDuY)

[Watch the demo on YouTube](https://youtu.be/aXHemD9HDuY). It shows the 16 demonstration scenarios. The screen recording is automated and the voice is computer-generated.

## Who does what

| | Work |
|---|---|
| **AI (Google Gemini)** | Reads documents, classifies emails, extracts details, judges eight scoring criteria, answers questions, reads scanned PDFs |
| **Code** | Checks every AI quote against the document, finds duplicates, calculates the score, applies the rules, controls access, keeps folders and history up to date |
| **People** | Confirm details, choose Pursue or Decline, make the formal Go / No-Go decision, submit the tender, record the result |

## Workflow

```mermaid
flowchart LR
  A[Identified] --> B[Pursuit decision]
  B -->|Pursue| C[Preparation]
  B -->|Decline| X[Declined]
  C --> D[Go / No-Go]
  D -->|Go| E[Proposal]
  D -->|No-Go| X
  E --> F[Submission]
  F --> G[Awaiting result]
  G --> H[Won]
  G --> I[Lost]
```

A tender can also be withdrawn from any open stage.

## Features

- **Intake:** PDF, Word, Excel, email (`.eml`) and ZIP files, or manual entry before the documents arrive. An email with five opportunities creates five records.
- **Evidence:** every extracted value keeps its source quote. If the quote is not in the document, the value is thrown away.
- **Email classification:** new tenders, digests, addenda, deadline extensions, correspondence, Go / No-Go messages, outcomes and general email. An addendum updates the existing tender.
- **Assessment:** 11 weighted criteria with reasons. A failed mandatory requirement always gives No-Go, whatever the score.
- **Approvals:** six roles, configurable permissions, decision comments and an append-only audit log. The server checks every request.
- **Documents:** folders with configurable names and paths, versions, automatic retries and safe repeats, in a simulated SharePoint library. The **Folder** tab shows the real folders and files of a tender.
- **Register:** search, filter, sort, Excel export, and Excel import with conflict handling.
- **Proposal and project handover:** compliance matrix, checklist, internal deadlines and structured packages.
- **Assistant:** answers questions about one tender or the whole register, shows its sources and respects permissions.

## Technology

Next.js 16, React 19, TypeScript, PostgreSQL, Google Gemini, Zod and Vitest.

## Quick start

You need Node.js 20.9 or newer and PostgreSQL 14 or newer.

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

### Settings

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `DEMO_PASSWORD` | Password for all demo users |
| `GEMINI_API_KEY` | Google AI Studio key |
| `GEMINI_MODEL` | Model name. Default: `gemini-3.5-flash` |
| `SHAREPOINT_SIM_DIR` | Folder for the simulated SharePoint library |

Git ignores `.env.local`. Never commit a key.

### Demo users

| Email | Role | Main rights |
|---|---|---|
| `coordinator@example.test` | Tender Coordinator | Intake, preparation, folders, submission, result |
| `leader@example.test` | Portfolio Leader (Water) | Pursue or Decline, result |
| `executive@example.test` | Executive | Formal Go, No-Go or Hold |
| `pm@example.test` | Project Manager | Compliance work |
| `reviewer@example.test` | Reviewer | Compliance work |
| `admin@example.test` | Administrator | Settings. No approvals by default |

The password for all of them is `DEMO_PASSWORD` in `.env.local`.

## Try it

1. Sign in as the Coordinator and add `samples/01 Water master plan tender.pdf`.
2. Open the tender. Select **Source** beside a value to see the quote and page.
3. Sign in as the Leader and choose **Pursue**.
4. As the Coordinator, choose a responsible person and create the folder. Select **Open folder** to see its content.
5. Send the tender to review.
6. Sign in as the Executive and choose **Go**.

The [demo video](https://youtu.be/aXHemD9HDuY) and the [demonstration script](docs/DEMO.md) cover all 16 required scenarios.

## How the advice is calculated

1. Gemini gives eight criteria a score from 0 to 100. Code calculates the other three: mandatory requirements, capability gaps and time left.
2. Code calculates the weighted average. Criteria without enough information are left out.
3. By default, 70 or more is Go, 50 to 69.9 is Hold, and less than 50 is No-Go.
4. Fixed rules come last:
   - A mandatory requirement that is not met, or a closing date that has passed, gives No-Go.
   - A mandatory requirement that is not checked or not known limits the advice to Hold.
   - If less than 60% of the total weight could be judged, the advice is Hold.

The weights, thresholds and company profile are starting values. An administrator can change them in **Settings**. The code is `score()` in [`lib/assess.ts`](lib/assess.ts).

## Tests

```bash
createdb tender_desk_test
npm test
npm run typecheck
```

There are 42 automated tests. 16 run the demonstration scenarios through the real API routes. The others cover damaged files, conflicts, rate limits, concurrent changes and access rules. They use fixed rules or a local stand-in for Gemini, so they need no key.

The tests erase and rebuild `tender_desk_test`. They refuse any database whose name does not end in `_test`.

## Project structure

| Path | Contents |
|---|---|
| `app/` | Pages and API routes |
| `components/` | User interface |
| `lib/ai/` | Gemini and the fixed rules |
| `lib/intake.ts`, `lib/match.ts` | Reading files, checking quotes, finding duplicates |
| `lib/assess.ts` | Scoring and advice |
| `lib/workflow.ts` | Stages, permissions and human decisions |
| `lib/sharepoint/`, `lib/sync.ts` | Document library and folder sync |
| `lib/jobs.ts` | Background work and retries |
| `migrations/` | Database schema |
| `tests/`, `samples/` | Automated tests and invented tender files |

## What is simulated

SharePoint, WorkflowMax and the proposal application are **simulated**, and the app says so on screen. Each one has a defined interface, so a real connection can replace it. Sign-in uses email and password; Microsoft Entra ID is not connected yet. [All known limitations](docs/STATUS.md#known-limitations)

## Documentation

| Document | Contents |
|---|---|
| [Demo video](https://youtu.be/aXHemD9HDuY) | The 16 scenarios on screen, with spoken explanation |
| [Architecture](docs/ARCHITECTURE.md) | System diagram, database diagram, main decisions, failure handling, Microsoft Graph plan |
| [API](docs/API.md) | Routes, actions, errors and handover packages |
| [Demonstration script](docs/DEMO.md) | The 16 scenarios, step by step |
| [Status](docs/STATUS.md) | AI model and cost, completed features, limitations, next steps |

## Deployment

Run `npm run build` and `npm start` on a server with a persistent disk, behind HTTPS. The simulated library uses the local disk and the background worker runs inside the server process, so serverless hosting such as Vercel does not suit this version.
