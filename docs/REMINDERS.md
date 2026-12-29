# Reminders, cover and calendar

## Reminders

The app looks once a minute. It reminds:

| When | Who |
|---|---|
| 24 and 48 hours without a Pursue or Go / No-Go decision | The people who may decide, or their stand-in |
| 3 days and 1 day before the closing date | The responsible person |
| An addendum that nobody has read | People who may edit tenders |

An administrator changes the times or turns reminders off under **Settings**. Each reminder is sent once. If the wait ends first, it is not sent. A tender on Hold, or one that waits for more information, gets no decision reminder.

## Send to Microsoft Teams

Without a setting, reminders go to a **simulated channel** and nothing leaves the app.

1. In Teams, open **Workflows** and create a workflow that posts to a channel when a webhook request is received. Use a test channel first.
2. Copy its address into `.env.local` as `TEAMS_WEBHOOK_URL`. The address is a secret: anyone who has it can post to the channel.
3. Set `APP_URL` to the address where people open the app, and start the app again.

The message shows the tender code, title, what to do and the names. The title of a confidential tender is replaced by "Confidential tender". If Teams cannot be reached, the app tries six times and then shows **Not sent**. The names are plain text, so Teams does not alert each person.

This has been tested only against a local stand-in, not with a real Teams channel.

## Cover while a person is away

Under **Reminders**, a person who decides chooses a stand-in and the days. An administrator can do it for others. The stand-in gets only the right to decide, and to see confidential tenders if the absent person can. The right ends after the last day or with **End now**. It cannot be passed on. Every decision stores both names.

## Calendar

**Add to calendar** on a tender offers:

- **Outlook, work or school** or **Outlook.com, personal**: opens the closing date in Outlook on the web. Press **Save** there. The app gets no access to the calendar.
- **Download a file (.ics)**: all dates of the tender, for Outlook, Google or Apple Calendar.

**Add dates to calendar** on the Tenders page downloads the dates of all open tenders.

Entries are copies, not live links: when a date changes, change the entry or add it again.
