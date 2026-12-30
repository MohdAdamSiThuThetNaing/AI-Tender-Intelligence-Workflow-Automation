# Status

## AI model and cost

The default is `gemini-3.5-flash`. It returns JSON that follows a schema, reads long documents and can read scanned PDFs. `GEMINI_MODEL` changes it. Scoring, deadlines and permissions are normal code and cost nothing.

Estimate per tender, assuming about 35,000 input tokens and 5,000 output tokens for reading and one assessment:

| Model | Price per million tokens (input / output) | Per tender | 200 tenders a month |
|---|---|---|---|
| gemini-3.5-flash (default) | $1.50 / $9.00 | about $0.10 | about $20 |
| gemini-3.5-flash-lite | $0.30 / $2.50 | about $0.02 | about $5 |

Prices were checked on 24 December 2026. The Flash-Lite price comes from Google's pricing page, and the Flash price from several price trackers. The token counts are assumptions and have not been measured. Output includes the model's thinking tokens, so the real cost can be higher. Google uses content sent through the free tier to improve its products, so use only invented or public documents with a free key.

## Completed

- Intake of PDF, Word, Excel, email, ZIP and manual entries, with sources for each value
- Eight message categories plus duplicate detection
- Configurable scoring, company profile, permissions, folder paths and folder names
- All eight workflow stages, with approval history and an append-only audit log
- Simulated SharePoint library with versions, moves, retries and recovery
- Register with search, filter, sort, Excel export and Excel import with conflict handling
- Compliance matrix, checklist, internal deadlines, proposal handover and project handover
- Overview page and presentation mode for the board
- Ask AI: one page to ask three agents about one tender or all of them. It respects permissions and shows its sources
- Asking by voice, up to 60 seconds. The app does not save the recording. Tested with a stand-in AI service
- Inbox: a tender watcher for a Microsoft 365 mailbox (Microsoft Graph) or a simulated mailbox
- Addendum summary, reminders, stand-ins, calendar files and cost to bid
- Four agents with their own prompt, model, switch, test and work list
- Questions to a chosen agent, answered from its own records
- Improvement Agent: lessons from corrections, tested before and after, approved by an administrator, with versions
- A file that names another tender is held back until a person confirms it
- Path to Go: the changes that would turn the advice into Go, calculated without AI
- Decision brief: one A4 page for the person who decides, to print or save as PDF
- Approvals and calendar pages, with a warning about dates that clash
- User management with a first password that must be changed, an audit log page with Excel export, system health, and a monthly AI budget
- System health for administrators: problems and their history, errors, held-up tenders, sign-ins, AI quality by week, and checked backups
- Row level security: the database hides confidential tenders, and everything about them, from people who may not see them
- 141 automated tests, including the 16 demonstration scenarios

## Known limitations

- **Row level security is a second lock, not a wall against everything.** The app signs in to the database with one account and changes to the limited role `tender_app` for each request, so somebody with the database password can still read everything. It decides which tenders are visible. Which actions a role may do is still checked by the application. The tables `jobs` and `improvements` are not covered.
- **The Improvement Agent has been tested only with a stand-in AI service.** One check runs an agent on up to 8 corrections and 2 to 4 fixed examples, twice, so it costs more than reading one tender. With fewer than 4 mistakes, the test uses the same corrections that the lesson was written from.
- **Gemini has been tried only with the invented sample files.** Accuracy on real tenders is not measured yet. The automated tests use a stand-in, not the real service.
- SharePoint, WorkflowMax and the proposal application are simulated. Only the mailbox uses Microsoft Graph.
- **The Microsoft 365 mailbox has been tested only against a local stand-in for Microsoft Graph**, not yet with a real account.
- **Reminders in Microsoft Teams have been tested only against a local stand-in**, not yet with a real channel.
- "Check these again" in an addendum compares wording, numbers and the old text that the addendum names. A replaced requirement counts in the score until a person presses "Replaced by the addendum". The app never removes one by itself.
- An addendum that arrives after a newer one does not change the closing date by itself. A person chooses.
- When one document states two closing dates, the app uses the earlier one, shows both and asks a person. It finds dates written like "24 February 2027", not like "24/02/2027".
- An addendum that arrives before its tender waits under "Needs your help". It is read again by itself when the tender is registered, if its text names the reference number.
- The watcher asks for new email every 15 seconds. Microsoft push notifications are not used, because they need a public web address.
- Sign-in uses email and password. Entra ID is not connected.
- Outlook `.msg` files and old `.doc` and `.xls` files are not supported.
- Scanned documents need a Gemini key.
- Search uses PostgreSQL full-text search, not embeddings, so it can miss passages that use different words.
- Without a key, the rules read only clearly labelled documents, judge 5 of 11 criteria and answer a few fixed questions.
- Resource availability and commercial value are weak scores: the profile does not show who is free, and many tenders do not state a budget.
- A requirement that the company profile does not fully show is "To check", so the advice is Hold and not No-Go. Only a plain statement or a limit that is too low gives "Not met". The advice is only as good as the profile.
- A person can change whether a requirement is met, but not whether it is mandatory.
- The AI cost is an estimate from counted tokens and the prices in System health. Work that already runs is finished, so the cost can end a little above the limit.
- Backups are written to the computer that runs the app. A second copy in another place, and a rule for how long tender data is kept, belong to the place where the app is hosted.
- Excel synchronisation is a manual export and import.
- The app checks itself every minute and can tell a Teams channel, tested only against a local stand-in. If the whole app stops, it cannot send anything. A monitoring service has to ask `/api/health`, and none is connected.
- The worker runs inside the web server, so a server restart pauses it.

## Next steps

1. Measure extraction on 20 to 30 public tenders and compare with a person's reading.
2. Add Entra ID sign-in and a Microsoft Graph provider on a test site.
3. Try the mailbox with a real test account.
4. Add embeddings if the measured search quality needs them.
5. Move the worker to its own process before heavier use.
