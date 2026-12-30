# Architecture

```mermaid
flowchart LR
  B[Browser] --> P[Next.js pages]
  B --> A[API routes]
  A --> W[Workflow rules<br/>role, stage, version]
  A --> I[Intake queue]
  W --> DB[(PostgreSQL)]
  I --> DB
  J[Background worker] --> DB
  J --> R[File readers<br/>PDF, Word, Excel, email, ZIP]
  J --> AI{{AI provider}}
  AI --> G[Gemini]
  AI --> F[Fixed rules, no key]
  J --> M{{Mailbox provider}}
  M --> MG[Microsoft Graph]
  M --> MS[Simulated mailbox]
  J --> S{{SharePoint provider}}
  S --> SIM[Simulated library]
  S -.later.-> GR[Microsoft Graph]
  J --> H{{Handover adapter}}
  H --> SR[Simulated receivers]
  H -.later.-> WM[WorkflowMax, Proposal app]
```

One Next.js application serves the pages, the API and the worker. PostgreSQL holds all data, including the original files and the job queue. That keeps the setup small, and a change and the work that follows from it are saved in the same transaction.

## The four agents

| Agent | Starts | AI step | What the code checks |
|---|---|---|---|
| Tender Watcher | `intake` job | `lib/agents/watcher/prompt.ts` | `lib/intake.ts`: every quote, duplicates, conflicts |
| Go / No-Go Analyst | `assess` job | `lib/agents/analyst/prompt.ts` | `lib/assess.ts`: requirements, score, advice |
| Improvement Agent | three new corrections, or a person | `lib/agents/improver/prompt.ts` | `lib/improve`: tests before and after, and what a lesson may say |
| Tender Assistant | a question | `lib/agents/assistant/prompt.ts` | `lib/assistant.ts`: what this person may see, sources |

A person can put a question to the Watcher or the Analyst too. That agent then answers from its own records (`ownRecords()` in `lib/assistant.ts`), with its own model and switch, and only about tenders the person may see.

The Improvement Agent collects corrections: changed details, wrong requirement judgements and answers marked wrong. It writes short lessons, runs the agent with and without them on those corrections and on fixed examples, and drops a lesson that breaks a case or does not help. An administrator approves it. An approved lesson is a new version, placed before the built-in prompt, and an older version can be used again. A correction can contain text from outside, so code also refuses lessons that name a tender, contain an address or fix a result. This agent works beside the job queue, so reading a tender never waits for it.

An agent never calls another agent, except that the Improvement Agent runs the others as a test, without saving their results. The Watcher saves a tender and queues an `assess` job, which starts the Analyst. A paused agent leaves its jobs in the queue. `track()` in `lib/agents/run.ts` records each run with its time, model, tokens and error. No agent can decide or change a stage, except that the first assessment opens the Pursuit decision.

## Workflow

```mermaid
stateDiagram-v2
  [*] --> identified
  identified --> pursuit: assessment done
  pursuit --> pursuit: More information
  pursuit --> administration: Pursue
  pursuit --> declined: Decline
  administration --> go_no_go: sent to review
  go_no_go --> go_no_go: Hold
  go_no_go --> proposal: Go
  go_no_go --> declined: No-Go
  proposal --> submission: compliance review done
  proposal --> go_no_go: sent back after an addendum
  submission --> go_no_go: sent back after an addendum
  submission --> proposal: addendum adds a mandatory requirement
  submission --> awaiting: submission recorded
  awaiting --> won
  awaiting --> lost
  note right of awaiting: Withdrawn is possible from every open stage
```

`lib/workflow.ts` is the only code that moves a tender. For each action it checks the role, the stage and the record version inside one transaction. While an addendum has not been read, it refuses the review, a Go, the compliance review and the submission.

## Database

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ decisions : makes
  tenders ||--o{ documents : has
  documents ||--o{ chunks : "is searched by"
  documents ||--o{ intakes : "arrives as"
  tenders ||--o{ requirements : has
  tenders ||--o{ assessments : has
  tenders ||--o{ decisions : has
  tenders ||--o{ changes : has
  tenders ||--o{ packages : has
  tenders ||--o| submissions : has
  tenders ||--o| outcomes : has
  tenders ||--o{ audit_log : has
  tenders { uuid id PK
    text code UK
    text stage
    jsonb evidence
    int version }
  requirements { uuid id PK
    bool mandatory
    text status
    text quote }
  changes { uuid id PK
    text field
    text origin
    text status }
  jobs { bigint id PK
    text type
    text status
    int attempts }
  settings { text key PK
    jsonb value }
```

The full definition is in `migrations/0001_init.sql`.

### Row level security

`migrations/0009_row_level_security.sql` holds the rule for who may see a tender. `lib/db.ts` runs every query of a signed-in person inside a transaction as the role `tender_app`, with `app.user_id` and `app.see_confidential` set only for that transaction. `lib/api.ts` and `lib/session.ts` name the person. Without a person the role sees nothing.

- Background work, sign-in, the search for duplicates and totals run with `asSystem` or `allRows`, because they need all tenders.
- A new table with tender data needs a policy in its migration and its name in `PROTECTED` in `lib/system.ts`. A test fails if a table with a `tender_id` is missing there.
- `npm run db:migrate` gives `tender_app` the right to use new tables. The database user must be allowed to create roles the first time.

### Watching the app

`lib/monitor.ts` runs every minute. It takes the list from `readChecks()` in `lib/system.ts`, writes the start and end of each problem to `problems`, and tells the channel about real problems. `lib/errorlog.ts` counts errors in `app_errors` and removes addresses, keys and ids first. `lib/insight.ts` finds held-up tenders. The tables `problems`, `app_errors`, `sign_ins` and `backups` have row level security without a policy, so no person can read them directly.

Errors are kept for 30 days, sign-ins for 90 days and ended problems for 180 days.

**Restore a backup** into a new, empty database, never over the one in use:

```bash
createdb tender_desk_restored
pg_restore --no-owner --dbname=tender_desk_restored ~/tender-buddy-backups/<file>.dump
```

Then set `DATABASE_URL` to that database and restart the app. The role `tender_app` must exist first. `npm run db:migrate` on any database of the same server creates it.

## Main decisions

**No invented information.** The AI must give an exact quote for every value. `check()` in `lib/intake.ts` searches for that quote in the document. If it is not there, the value is thrown away and the audit log says so. This does not depend on the AI behaving well.

**Scoring in plain code.** The AI judges single criteria. `score()` in `lib/assess.ts` calculates the weighted average and applies the limits:

1. A mandatory requirement that is not met gives No-Go, whatever the score. The server also refuses a formal Go.
2. A mandatory requirement that is not checked limits the advice to Hold.
3. If less than 60% of the total weight could be judged, the advice is Hold.

**Duplicates.** Same reference number and client, the same file, or the same title and client: the file joins the existing tender. Similar but not certain: a person chooses. Different reference numbers are always different tenders.

**Addenda.** An addendum replaces the closing date and records the old value, the new value and the quote. Any other document only fills empty fields. If it disagrees with a stored value, a person chooses.

**Database or Excel?** The database is always authoritative for stage, decisions, scores and dates. Those columns are ignored on import. Title, reference, client, location and portfolio may be edited in Excel. Each exported row carries the record version. If the version still matches, the Excel edit is accepted. If not, both sides may have changed, so it becomes a conflict for a person. An empty cell never deletes a value.

**Folders.** `syncTender()` in `lib/sync.ts` compares the library with the database and does only what is missing. It can stop at any point and run again. The folder name is fixed when the folder is created, so renaming a tender never makes a second folder. Nothing in the library is deleted or replaced; older content is kept as a version.

**Access.** `visibility()` in `lib/auth.ts` is the one rule for who sees a tender. Lists, downloads, exports and the assistant all use it. The assistant collects only permitted facts before anything goes to the AI.

## When something fails

| Problem | What happens |
|---|---|
| Damaged, empty, locked or unsupported file | Nothing is created. The inbox explains the problem |
| Gemini rate limit or outage | Retries with growing pauses, then "Failed" with a Try again button. The file is kept |
| Wrong AI output format | Checked against a schema. One more try, then it counts as a failure |
| SharePoint outage or interrupted upload | The tender shows the problem. Up to 4 attempts, then a manual retry. Files are written under a temporary name first |
| Two people change one tender | The second person gets a message and the latest version |
| Repeated or skipped workflow step | Refused |
| Server stops during a job | Another run takes the job after 10 minutes |

## Connecting Microsoft Graph

Write a class with the methods of `SharePointProvider` in `lib/sharepoint/types.ts` and return it from `lib/sharepoint/index.ts`.

| Method | Microsoft Graph |
|---|---|
| `sites` | `GET /sites?search=`, `GET /sites/{id}/drives` |
| `list`, `exists` | `GET /drives/{id}/root:/{path}:/children`, `GET /drives/{id}/root:/{path}` |
| `ensureFolder` | `POST /drives/{id}/items/{parent}/children` with `conflictBehavior: fail`. A 409 means it exists |
| `upload` | `PUT .../content` for small files, `createUploadSession` for large files. SharePoint keeps the versions |
| `download` | `GET .../content` |
| `move` | `PATCH /drives/{id}/items/{id}` with a new `parentReference` |

Prefer the permission `Sites.Selected`, which limits the app to chosen sites. Entra ID sign-in would replace `login()` in `lib/auth.ts`; roles and sessions stay the same. Email is already connected: see [Mailbox](MAILBOX.md).
