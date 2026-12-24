# Demonstration script

Start with an empty register. Use a different browser profile or a private window for each role. Closing dates in `samples/` count from the day you run `npm run samples`.

To empty the register: `dropdb tender_desk && createdb tender_desk && npm run db:migrate && npm run db:seed`, delete `.data`, and restart the app.

| # | Who | What to do | What to show |
|---|---|---|---|
| 1 | Coordinator | Add file 01 | New tender. Open "Source" beside a value: quote and page |
| 2 | Coordinator | Enter "Coastal Stormwater Asset Management Plan", client "Coastal Council", by hand. Then add file 06 | First "Not stated", then the same record is filled. No second tender |
| 3 | Coordinator | Add file 03 | One email, five tenders |
| 4 | Coordinator | Add file 02 | "Already registered" |
| 5 | Coordinator | Add file 04 | The closing date moves by 10 days. History shows old and new |
| 6 | Coordinator | Add file 05 and open it | No-Go because of the builder licence |
| 7 | Leader | Open the Riverbend tender, Pursue | Stage changes to Preparation |
| 8 | Coordinator | Create folder | Folder path, "In folder" for each document. Show `.data/sharepoint` in Finder |
| 9, 10 | Coordinator, then Executive | Choose a responsible person and send to review. The Coordinator sees no Go button. Run the request below. Then the Executive chooses Go | 403 for the Coordinator, then the recorded decision |
| 11 | Coordinator | Open Requirements and Proposal handover | Matrix, checklist, internal deadlines, download |
| 12 | Coordinator | Set each mandatory requirement to Met with a response, confirm the review, record the submission | Stage "Awaiting result" |
| 13 | Coordinator | Record Won, send to WorkflowMax (simulated) | Project handover, folder in Archive/Won |
| 14 | All | Take the stormwater tender through the same steps, add file 09, then record Lost | The email alone changes nothing. Reasons and lessons are required |
| 15 | Admin, Coordinator | Settings: simulate an outage. Create the depot tender's folder (after the Leader chose Pursue). End the outage. Try again | Error message, then "Up to date" with nothing missing |
| 16 | Executive | Ask "Which tenders are closing within the next seven days?" and "Show all tenders we lost and the reasons why." | Answers with sources |

For scenario 10, open the browser console as the Coordinator on the tender page:

```js
const id = location.pathname.split('/').pop();
const { tender } = await (await fetch(`/api/tenders/${id}`)).json();
const r = await fetch(`/api/tenders/${id}/actions`, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ version: tender.version, action: 'formal', decision: 'go', comments: 'test' }) });
console.log(r.status, await r.json()); // 403
```
