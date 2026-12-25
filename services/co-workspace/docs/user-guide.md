# co-workspace user guide

**Language**: **English** · [한국어](user-guide_ko.md)

> A guide for people who use the co-workspace web app to talk with an AI team. You do not
> need to install anything or read code. If you administer the server, the
> [operator runbook](operator-runbook.md) is for you instead.

---

## 1. What this site is

co-workspace gives you a private workspace where a team of AI specialists works on your
task. Each workspace is called a **team**. A team is built from a **variant** - a preset
group of specialists with their own skills and instructions, for example a design team, a
consulting team, or a research team.

You choose a variant when you create a team. From then on you chat with that team the way
you would chat with a colleague. The team can read and write files in its own workspace,
and you can open those files from the side panel.

Your teams are private to you. Other users do not see them unless an administrator creates
a **shared team** and adds you to its group.

---

## 2. Signing in

### 2.1 Create an account

1. Open the site. If you are not signed in, it sends you to the sign-in page.
2. Choose **Sign up**.
3. Enter a **login ID** (lowercase letters, digits, hyphens), your **email address**, and a
   **password**.
4. Submit. The account is created but not active yet.
5. You need a **verification key**. The server writes the verification mail to its outbox
   instead of sending email, so ask your administrator to read it to you, or to send you
   the key. Enter the key on the verification screen.
6. Sign in with your login ID and password.

Your email address is used only to verify the account and to detect duplicates. While the
verification is pending, the server keeps the address in a short-lived pending record so it
can produce the verification mail. After verification it keeps only a scrambled
fingerprint; your account then has no readable email address, and administrators cannot
look one up from your account.

### 2.2 Sign in

Enter your login ID and password. If your administrator gave you a **temporary password**,
signing in with it takes you straight to a password-change screen; choose a new password
before you continue.

If your server has Google sign-in enabled, a **Continue with Google** button appears. Use a
Google account whose email address is verified. If you already have a normal account with
the same address, Google sign-in links to it; if that account is not verified yet, finish
the normal sign-up first and then link Google from your account settings.

### 2.3 Staying signed in

A session lasts up to 24 hours, and it ends after 4 hours without activity. When it ends,
the site asks you to sign in again. Your work is not lost - it belongs to the team, not to
the browser tab.

### 2.4 Signing out

Open the account menu and choose **Sign out**. The account menu also offers **Sign out
other devices** and **Sign out everywhere** if you think someone else has your session.

---

## 3. Your teams

### 3.1 Create a team

1. Choose **+ New team** in the sidebar.
2. Pick a **variant** from the catalog. The list shows a short description of each team
   type. Beta variants are marked and only appear if the server offers them.
3. Optionally give the team a **name**. Without one, the server assigns an id.
4. Confirm. The team is created and starts **provisioning**.

Provisioning prepares the team's workspace. It takes a short while, usually under a minute.
While it runs, the chat shows progress stages. You can leave the page and come back; the
team keeps preparing.

### 3.2 Chat with a team

1. Select the team in the sidebar.
2. Type in the composer and press Enter. Shift+Enter starts a new line.
3. The answer streams in as the team works. You can stop a long turn with the **Cancel**
   control.
4. The right-hand panel shows the team's files, a preview, and recent turn history.

A team can only answer after it exists. Creating a team is always an explicit step - the
site never creates one for you in the background.

### 3.3 Find a team

The sidebar groups your teams by variant by default, most recent first inside each group.
Use the toggle at the SESSIONS header to group by recency instead. The grouping you choose
is remembered in your browser.

### 3.4 Delete a team

Open the team menu and choose delete. The site asks you to confirm and warns you that the
team's files, history, and workspace are removed permanently. Read the confirmation: there
is no undo and no trash.

If you delete a whole variant group, the confirmation lists every team in it and asks you
to confirm that you have saved anything you need.

### 3.5 Shared teams

If an administrator adds you to a group that owns a shared team, that team appears in your
sidebar. Everyone in the group can use it, and the history shows who said what. Your
personal teams stay private. Leaving the group removes your access to the shared team.

---

## 4. Account settings

Open the account panel with the pencil icon.

- **Change password**: enter your current password, then the new one. Your other sessions
  are signed out.
- **Change email**: enter the new address. A verification mail is written to the server
  outbox; give the key to your administrator or ask them to relay it. Until it is verified,
  the old address stays in effect. The pending request expires after 24 hours.
- **Display name**: only an administrator can change it. Ask them.

---

## 5. Voice conversation (optional)

If your browser supports it (current Chrome or Edge), the account panel shows a **Voice
conversation** switch. Turning it on adds an orb button to the composer.

Press the orb to start a hands-free loop: the microphone listens, your speech is sent as a
message, the team's answer is shown in full, a short spoken summary is read aloud, and the
microphone listens again. Press the orb again to stop.

The browser asks for microphone permission the first time. If you deny it, the site says so
instead of failing silently. Page loads never turn the microphone on by themselves.

---

## 6. For administrators

Administrators see a gear icon that opens the admin console, with these pages:

- **Dashboard**: counts of users and teams, teams by status and by variant, users by state,
  and a per-user ranking of teams and disk use.
- **Users**: search, rename, reset a password (one-time password, valid 15 minutes, shown
  once with a Copy button), suspend or reactivate, change role, import/export, and delete.
  Deleting a user asks what to do with that person's teams: archive them (files stay) or
  delete them.
- **Tenants**: filter and bulk-archive, restore, or delete teams.
- **Groups**: create groups and manage membership (each group also has policy and tenant
  loop tabs).
- **Policies**: named limits, assigned to groups.
- **Tenant Loop**: the controlled template-upgrade section for enrolled teams. It previews
  the change first and asks for confirmation.
- **Audit Log**: the recent security-relevant actions with actor and target.
- **System**: the current turn runtime, provider and masked key, a form to change them, and
  the mail outbox (latest 20 verification mails).

Administrators cannot read a user's email address or password.

---

## 7. Troubleshooting

| Problem | What to do |
|---|---|
| "invalid ID or password (or account not yet verified)" | check the login ID, or finish verification with the key from your administrator |
| Sign-in answers "too many attempts" | wait a few minutes; the server limits repeated attempts per address and per account |
| A team stays on "provisioning" for a long time | ask your administrator to check the server. If the server restarted mid-way, the team is marked failed; create it again |
| The page looks stale after an update | reload the page. An open tab notices a redeploy and offers a reload |
| Google sign-in fails with a state error | start again from the sign-in page; the attempt expired after 10 minutes or cookies are blocked |
| Google says the email is not verified | use a Google account with a verified address |
| Microphone does not work | allow microphone permission for the site, and check that the browser supports the Web Speech API |
| You cannot find a team | check the variant grouping toggle; a team in a collapsed group is hidden |

---

## 8. Your data in plain words

- Your account keeps your login ID, display name, a scrambled email fingerprint, and a
  password hash. The raw email exists only while a verification is pending or inside the
  server's verification-mail outbox.
- Your teams' files and conversation summaries stay on the server until you or an
  administrator delete the team.
- Administrators can see your teams, rename you, reset your password, and delete your
  account. They cannot read your account's email address (only a pending verification mail
  shows it) and cannot read your password.
- Deleting a team is permanent for the live data. Copies in server backups can outlive the
  deletion until those backups expire.

The technical version, including retention and the deletion path, is in
[`data-handling.md`](data-handling.md).

---

## 9. Using the API instead of the web app

The server also speaks the OpenAI, Anthropic, and Gemini API shapes, so tools such as Open
WebUI can connect to it. That is a developer feature; setup is documented in the service
[README](../README.md#api-wires-openai--anthropic--gemini). Ask your administrator for an
API key if you need one.

---

## 10. co-workspace on LibreChat (stage 1, not deployed)

A second version of the site, built on LibreChat, is being prepared. It is not in service yet. It
behaves differently from the pages above in these ways.

### 10.1 Stop

- **Stop generating** ends the answer. If the team is running a script or code at that moment, it
  is ended too, within about a second.
- Stop does not undo anything. Files that were written before you pressed it stay.
- Stop does not end a background job. A job is work that the team starts and then answers
  "job ... started". Ask the team to cancel the job.

### 10.2 Approval questions

The team asks before it runs a script or code. Choose **Approve** or **Reject**, then confirm with
the button below the choices. If the question stays on screen after you confirm, reload the page
and choose again. Nothing runs until the question is gone.

### 10.3 Files

- A file that you attach to the chat does not reach the team's workspace. Ask the team for an
  upload page instead. It takes up to 5 files of at most 10 MiB each, and a file with the same
  name is replaced.
- To get a file back, ask the team for a download link.
- Upload and download links work for 10 minutes. Anyone who has a link can use it during that
  time, so do not pass it on.
- Each person has a storage limit for each team. It covers both the size of the files and their
  number. When it is reached, the team says so: you cannot add files, and a script that would make
  the workspace larger is ended. Ask the team to delete files you no longer need. Files of a conversation that you delete stay until an operator removes them.

### 10.4 Branches, forks and copies

Editing or regenerating a message keeps the same files. A forked or duplicated conversation
starts with an empty folder. Ask the team to keep a file in `shared/` if you need it in other
conversations.
