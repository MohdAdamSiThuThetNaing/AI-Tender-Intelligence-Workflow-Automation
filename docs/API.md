# API

Every route except `/api/login` and `/api/health` needs the session cookie. Errors look like this:

```json
{ "error": { "code": "conflict", "message": "Text that can be shown to the user." } }
```

Status codes: 400 invalid input, 401 not signed in, 403 role not allowed, 404 not found or not visible, 409 wrong stage or old version, 503 AI not available.

| Method and path | Purpose | Permission |
|---|---|---|
| POST `/api/login`, `/api/logout` | Session | none / signed in |
| GET `/api/health` | Is the database ready? | none |
| POST `/api/intake` | Upload files: form field `files`, optional `tenderId`. Returns 202; reading continues in the background | `tender.create` |
| GET `/api/agents` | State of the four agents and their latest work | Signed in |
| POST `/api/agents/{id}` | `{"action":"switch","enabled"}`, `{"action":"model","model"}` or `{"action":"test"}`. Ids: `watcher`, `analyst`, `assistant`, `improver` | `settings.manage` |
| GET, POST `/api/inbox` | Emails and the state of the mailbox. POST checks the mailbox now | `tender.create` |
| GET, POST `/api/inbox/{id}` | Text and attachments of one email. POST marks it as opened | `tender.create` |
| GET `/api/inbox/summary` | Number of unopened emails and the newest result | Signed in |
| POST `/api/inbox/test` | `{"kind":"tender"\|"digest"\|"addendum"\|"other"}`. Simulated mailbox only | `tender.create` |
| GET `/api/calendar`, `?tender={id}` | Calendar file (`.ics`) of all open tenders, or of one | Signed in |
| GET, POST `/api/reminders` | Reminders and absences. POST checks now | Signed in, POST: `tender.edit` |
| POST `/api/cover` | `{"userId","standInId","from","to"}`. Sets a stand-in | Own absence, or `settings.manage` |
| POST `/api/cover/{id}` | Ends a stand-in now | Own absence, or `settings.manage` |
| POST `/api/intake/{id}` | `{"action":"retry"\|"dismiss"\|"create"\|"confirm"}` or `{"action":"link","tenderId"}` | `tender.create` |
| GET `/api/tenders` | Register. Query: `search`, `stage`, `closing` (days), `sort` | signed in |
| POST `/api/tenders` | Register by hand: `title`, and optional `client`, `reference`, `closing`, `location`, `portfolio`, `scope` | `tender.create` |
| GET `/api/tenders/{id}` | One tender with everything that belongs to it | signed in |
| POST `/api/tenders/{id}/actions` | Every change to a tender, see below | depends on the action |
| GET `/api/tenders/{id}/path` | What would turn the advice into Go. `?with=id,id` calculates only some of the steps. Nothing is saved | signed in |
| GET `/api/tenders/{id}/compliance` | Compliance matrix as Excel | signed in |
| GET `/api/tenders/{id}/folder` | Folders and files of the tender, read from the document library. 503 if the library cannot be reached | signed in |
| GET `/api/documents/{id}` | Download a document | signed in |
| GET `/api/register/export` | Register as Excel | signed in |
| POST `/api/register/import` | Excel file in the form field `file` | `register.sync` |
| POST `/api/assistant` | `{"question","agent"?,"tenderId"?,"history"?}` returns `answer`, `sources`, `provider`, `unsupported` | signed in |
| POST `/api/assistant/voice` | The body is a WAV recording (16 kHz, 16-bit, one channel, up to 60 seconds). Returns `text`. The recording is not saved | signed in |
| POST `/api/assistant/feedback` | `{"question","answer","good","note"?,"agent"?,"tenderId"?}`. A note is needed when `good` is false | signed in |
| GET `/api/improve` | Checks, suggestions, lessons and versions | `settings.manage` |
| POST `/api/improve` | `{"action":"check","agent"}`, `{"action":"approve","id"}`, `{"action":"reject","id","note"}` or `{"action":"use","agent","version"}` | `settings.manage` |
| GET, POST `/api/users` | POST `{"action":"add","email","name","role","portfolio"}`, `"edit"`, `"switch"` with `active`, or `"reset"`. `add` and `reset` return a first password once | `settings.manage` |
| POST `/api/password` | `{"current","next"}`. Until a first password is changed, every other call returns 403 with the code `password` | signed in |
| GET `/api/audit` | Audit log as Excel. Filters: `person`, `action`, `tender`, `from`, `to` | `settings.manage` |
| GET `/api/system?view=` | `status` (default), `held`, `errors`, `signin`, `quality` or `history` | `settings.manage` |
| POST `/api/system` | `{"action":"retry","id"?}`, `{"action":"backup"}` or `{"action":"fixed","id"}` | `settings.manage` |
| GET `/api/system/summary` | The number of open problems | `settings.manage` |
| POST `/api/system/error` | `{"message","path"}`, an error in the browser, at most 20 an hour from one person | signed in |
| GET, PUT `/api/settings` | PUT `{"key","value"}` | `settings.manage` |

## Actions

Send `version` from the tender you last loaded. An old version returns 409.

```json
{ "version": 7, "action": "formal", "decision": "go", "comments": "Strong fit." }
```

| Action | Other fields | Stage |
|---|---|---|
| `pursuit` | `decision`: pursue, decline, more_info; `comments` | pursuit |
| `create_folder` | | administration or later |
| `request_formal` | | administration |
| `formal` | `decision`: go, no_go, hold; `comments` | go_no_go |
| `compliance_review` | | proposal |
| `review_addendum` | `addendumId` | open |
| `replace_requirement` | `addendumId`, `requirementId`, `undo?`. Only a requirement that the addendum lists under "Check these again" | open |
| `reopen_formal` | `comments` | proposal, submission |
| `bid_cost` | `hours`, `value` (a number or null) | open |
| `submit` | `submittedAt`, `method`, `confirmation`, `documentIds` | submission |
| `outcome` | `outcome`: won, lost, withdrawn; `feedback`, `reasons`, `lessons` | awaiting, or any open stage for withdrawn |
| `requirement` | `requirementId`, `status`, `reason`, `response`, `ownerId` | open |
| `edit`, `confirm`, `assign`, `documents_complete`, `reassess`, `resolve_change` | see `lib/workflow.ts` | open |
| `confidential`, `retry_sync`, `send_handover` | see `lib/workflow.ts` | any |

## Handover packages

A formal Go creates `tender-desk/proposal-handover`, version 1: tender, deliverables, evaluation criteria, risks, compliance matrix with sources, required documents, submission instructions, responsibilities, internal deadlines, checklist and document list.

A win creates `tender-desk/project-handover`, version 1: project, contact, deliverables, risks, commitments from the proposal, submission and folder.

A receiving system gets the package together with its id. The id is the idempotency key: if the same id arrives twice, it must be handled once. Both receivers in this version are simulated and return numbers that start with `SIM-`.
