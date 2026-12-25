---
id: 95-training-getting-started
lang: en
counterpart: 95-training-getting-started
doc_type: tutorial
stage: training
tracks: [greenfield, brownfield]
personas: [P1, P2, P3, P4, P5]
route: /admin/training
verified_on: '2026-12-21'
verified_build: dev-7748
source_verified_on: '2026-12-21'
translated_from_build: dev-7748
translated_from_hash: b081216e4609f5e3bc05566e5045cbee91a741835ea01e07833cd57dc5d2e48c
scenario: bf-s1-s12
capture_ids: []
review_status: reviewed
---
# Training: getting started in the dedicated training environment

**Purpose:** Learn the order in which an administrator applies a training scenario on the dedicated training instance and learners sign in with issued accounts to begin the exercises.

**Who and when:** Instructors (administrators) and learners. Read this during preparation before the first class.

**Prerequisites:** Dedicated training profile (`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`), a separate training database, and a separate port (recommended `7750`). Scenarios cannot be applied on a normal development or operating instance.

> [!NOTE]
> Training scenarios in this guide are applied only on the dedicated training instance. Deal names and numbers on screen depend on the run sequence of the actual apply.

## Why this stage

Training runs on a dedicated instance separated from real operating data. Applying a scenario creates dedicated accounts, committee sessions, gate records, and secondary deals for exception paths in one transaction. Applied rows are tracked by the ownership ledger so they can be removed, and they are excluded from gate-integrity KPIs.

A showcase scenario creates one shared deal read by the whole class. A practice checkpoint creates one independent deal copy and account set per learner. Only one active run is allowed per scenario at a time.

## Steps

### 1. Check the training instance and documents

1. Sign in as an administrator and open `/admin/training`.
2. Confirm that the profile badge at the top reads `Training profile`. On `Standard profile` the apply buttons are disabled.
3. Read environment setup and the isolation checklist in [training setup](/wiki/training/en/setup), facilitation guidance in [guidelines](/wiki/training/en/guidelines), and the track companions in [Brown Field scenario](/wiki/training/en/scenarios/brownfield) and [Green Field scenario](/wiki/training/en/scenarios/greenfield).

### 2. Review scenario cards and preview the plan

1. Pick a scenario card: `bf-s1-s12`, `gf-s1-s12`, or a practice checkpoint `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`.
2. Choose the apply locale (`ko`, `en`, `ja`) and the number of practice learners (`1` to `20`). Showcase fixes learners to `1`.
3. Select **Preview plan** to inspect accounts to create or reset, collisions, the next run sequence, and row counts from the previous run.

### 3. Apply the scenario and collect one-time credentials

1. Type the exact scenario id, enter the current administrator password, and apply.
2. The one-time credentials dialog opens once. Passwords are never stored; copy them or download the CSV from the dialog.
3. Learner and instructor accounts must change their password at first sign-in. The training admin account is for admin-console exercises only and cannot enter business screens.

### 4. Learner sign-in and password change

1. Sign in with the issued `User ID` and `Temporary password`.
2. Enter the new password twice on the `Change password` screen.
3. The preferred locale is set to the locale requested at apply time. It can also be changed with the language switcher in the upper right.

### 5. Open the scenario deals

Applied deals open directly through token links. When the scenario is not applied in this environment, the link stays plain text with a note.

- Brown Field showcase: [S1-S12 Brown Field showcase deal](training-token:{bfOpp}), [Brown Field project](training-token:{bfProj}), [primary target](training-token:{bfTarget}), [target company](training-token:{bfCompany})
- Green Field showcase: [S1-S12 Green Field showcase deal](training-token:{gfOpp}), [Green Field project](training-token:{gfProj})

### 6. Clean up after class

1. Select **Remove** on `/admin/training`: mutable rows are deleted while immutable history such as gate decisions, audits, and ledger rows is retained.
2. Select **Reset** before the next class to re-apply the same scenario with a new run sequence and fresh credentials.
3. The pre-operation backup is recorded on the run. For a full restore, follow [backup and restore](../../runbooks/backup-restore.md).

## Check the result

| Change you see on screen | Where you see it |
|---|---|
| Active run and run sequence | Scenario card and run history on `/admin/training` |
| New accounts and forced password change | Training account badge on `/admin/users` and the sign-in screen |
| Applied gates and committee records | Deal overview, gate screens, committee history. They carry the `Seeded` badge |
| Secondary deals for exception paths | The ten exception items in [98-training-exceptions](98-training-exceptions.md) |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Scenarios can be applied on a normal development server | Apply is supported only on the dedicated training profile and database |
| One-time passwords can be viewed again | They disappear when the dialog closes. Use password reset or scenario Reset |
| The training admin account can open business screens | The admin account is for the admin console only. Use learner accounts for business screens |
| Remove deletes every row | Immutable gate records and access history remain and are excluded from KPIs |

## Check yourself

On `/admin/training`, state the run sequence, learner count, and apply locale of the active run, and confirm that the [S1-S12 Brown Field showcase deal](training-token:{bfOpp}) link opens the real deal.

## Key takeaways

- Training applies only on the dedicated training instance.
- Showcase creates a shared deal; practice creates independent deal copies per learner.
- Credentials are shown once and passwords must be changed at first sign-in.
- Removal retains immutable history and excludes it from KPIs.

Previous: [91-walkthrough-checklist-brownfield](91-walkthrough-checklist-brownfield.md) | Next: [96-training-practice-brownfield](96-training-practice-brownfield.md)
