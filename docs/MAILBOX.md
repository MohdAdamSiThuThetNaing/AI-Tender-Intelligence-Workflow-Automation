# Mailbox and tender watcher

## What happens with a new email

1. The watcher asks Microsoft Graph for new email about every 15 seconds.
2. It saves the whole email with its attachments, and starts the normal intake.
3. The email is classified. A tender is registered. An addendum updates its tender. Other email creates nothing.
4. The tender is assessed: Go, Hold or No-Go, with a score and reasons.
5. The page and a message in the app show the result. **The advice never decides.** The Portfolio Leader and the Executive still do.

The watcher only reads. It cannot send, change or delete email. It reads only the Inbox folder, and only email that arrives after the first connection.

## Without Azure

Leave the four settings empty. The Inbox page then says **Simulated mailbox** and has buttons for test emails. An `.eml` file copied into `.data/mailbox` also counts as a new email.

## Connect Microsoft 365

A Microsoft 365 administrator does steps 1 to 3. Use a test mailbox first, and later a shared mailbox that receives only tenders.

1. In the Microsoft Entra admin center, open **App registrations**, choose **New registration**, and note the **Application (client) ID** and **Directory (tenant) ID**.
2. Under **Certificates & secrets**, create a client secret. Copy its **Value**. It is shown only once.
3. Allow the app to read **one** mailbox. In Exchange Online PowerShell:

   ```powershell
   Connect-ExchangeOnline
   # Object ID: from Enterprise applications, not from App registrations
   New-ServicePrincipal -AppId <client-id> -ObjectId <enterprise-app-object-id> -DisplayName "Tender watcher"
   New-ManagementScope -Name "Tender mailbox" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'tenders@company.com'"
   New-ManagementRoleAssignment -App <client-id> -Role "Application Mail.Read" -CustomResourceScope "Tender mailbox"
   Test-ServicePrincipalAuthorization -Identity <client-id> -Resource tenders@company.com
   ```

   Do **not** also grant `Mail.Read` under **API permissions** in Entra. That would open every mailbox of the company to the app. See [Microsoft's guide](https://learn.microsoft.com/exchange/permissions-exo/application-rbac).
4. Put the values in `.env.local` and restart the app:

   ```
   AZURE_TENANT_ID=
   AZURE_CLIENT_ID=
   AZURE_CLIENT_SECRET=
   MAIL_ADDRESS=tenders@company.com
   ```

5. Open **Inbox**. It shows **Watching** and the address. Send an email to it from another account.

New Exchange permissions can take some time to work. Until then the page shows an access message, and the watcher keeps trying.

## Before real email is connected

- The text of every email in the Inbox folder goes to the AI provider. Get approval for the Gemini account and its data terms first. Do not use a free key for company email.
- Emails are kept in the database, including those that are not tenders.
- Never commit `.env.local`, and never send the client secret by email or chat.

## When something fails

| Problem | Result |
|---|---|
| Microsoft is busy or offline | The watcher waits and tries again. No email is skipped |
| An email cannot be fetched after 6 checks | It is listed as **Not fetched**, and later emails continue |
| Permission is missing or the secret has expired | The Inbox page shows the reason |
| The same email appears twice | It is read once |
| Only some settings are filled in | The page names the missing ones. The app does not fall back to the simulation |
