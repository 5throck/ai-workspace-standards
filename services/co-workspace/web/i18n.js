// co-workspace web UI i18n (다국어 지원).
//
// Conventions (workspace i18n policy — docs/workspace-schema.json `i18n`, skills
// i18n-locale-config / i18n-formatting):
//   - BCP 47 locale ids: "en" is the SOURCE language and the fallback for every key;
//     "ko" is the first shipped translation (Korean). More locales are additive: add a
//     LOCALES entry + a CATALOGS[code] block — `tests/unit/co-workspace-i18n.test.ts`
//     enforces full key parity with en (no missing keys, no stray keys, no empty values).
//   - Flat dot-namespaced keys, grouped by surface: common.*, recency.*, login.*,
//     workspace.*, teams.*, switcher.*, atlas.*, admin.*.
//   - Interpolation is `{name}` (escaped text always passes through textContent/esc();
//     the catalogs carry NO HTML).
//   - Dates/numbers go through Intl with the explicit locale (i18n-formatting skill).
//   - A UI preference only (never privileged content): stored under "gw-locale" in
//     localStorage; design/policy allow browser-language detection as the default.
//
// Pure functions (no DOM) are exported for the unit suite; DOM helpers (applyStaticI18n,
// setDocumentLocale) are called only from browser pages.
// Served at /i18n.js (legacy pages) and /admin/atlas/i18n.js (Atlas bundle).

/** Shipped locales, in picker order. `label` is the language's own name (endonym). */
export const LOCALES = [
  { code: "en", label: "English", dir: "ltr" },
  { code: "ko", label: "한국어", dir: "ltr" },
];

export const SOURCE_LOCALE = "en";
export const LOCALE_STORAGE_KEY = "gw-locale";

/** Full BCP 47 tag written to <html lang> (region implied per i18n-locale-config). */
export const HTML_LANG_TAGS = { en: "en", ko: "ko" };

// ── Catalogs (en = source of truth) ─────────────────────────────────────────

export const CATALOGS = {
  en: {
    // common
    "common.signOut": "Sign out",
    "common.cancel": "Cancel",
    "common.delete": "Delete",
    "common.close": "Close",
    "common.theme": "Theme",
    "common.signIn": "Sign in",
    "common.requestFailed": "request failed",
    "common.language": "Language",
    "appearance.title": "Appearance",
    "appearance.theme": "Theme",
    "appearance.themeSystem": "System",
    "appearance.themeLight": "Light",
    "appearance.themeDark": "Dark",
    "appearance.font": "Font",
    "appearance.size": "Text size",
    "appearance.default": "Default",
    "appearance.system": "System sans",
    "appearance.modern": "Modern sans",
    "appearance.readable": "Readable sans",
    "appearance.reset": "Reset font and text size",
    // shared team labels
    "teams.emptyAccount": "No teams yet — create one to start.",
    "teams.noMatches": "No teams match \"{query}\".",
    "teams.failedTeam": "Failed team",
    "teams.newTeam": "New team",
    "teams.shared": "shared",
    "teams.turns": "{count} turns",
    // recency buckets (app-helpers recencyGroupLabel → display)
    "recency.Today": "Today",
    "recency.Yesterday": "Yesterday",
    "recency.Previous 7 days": "Previous 7 days",
    "recency.Older": "Older",

    // login page
    "login.heading": "co-workspace",
    "login.headingAccent": "sign in",
    "login.sub": "Variant agent teams, served over OpenAI/Anthropic/Gemini-compatible APIs.",
    "login.loginId": "Login ID",
    "login.password": "Password",
    "login.signIn": "Sign in",
    "login.google": "Sign in with Google",
    "login.createAccount": "Create an account →",
    "login.signupId": "Login ID",
    "login.signupIdHint": "(a-z, 0-9, hyphen)",
    "login.email": "Email",
    "login.emailHint": "(verification mail; discarded after verification)",
    "login.passwordHint": "(8+ chars)",
    "login.confirmPassword": "Confirm password",
    "login.verifyKey": "Verification key from mail",
    "login.verifyPlaceholder": "paste the key",
    "login.activate": "Activate account",
    "login.signUp": "Sign up",
    "login.backToSignIn": "← Back to sign in",
    "login.hint": "Sign in with your ID to use the web workspace. API access requires a Bearer key issued by your administrator. Your email is used once for verification and then discarded — only a hash is retained.",
    "login.passwordsMismatch": "passwords do not match",
    "login.verifySent": "verification mail generated — enter the key to activate",
    "login.loginFailed": "login failed",
    "login.signupFailed": "signup failed",
    "login.verificationFailed": "verification failed",

    // workspace page (index.html)
    "workspace.brand": "co-workspace",
    "workspace.brandAccent": "teams",
    "workspace.newTeam": "＋ New team",
    "workspace.sessions": "SESSIONS",
    "workspace.groupVariant": "variant ▾",
    "workspace.groupRecency": "recency ▾",
    "workspace.groupingTitle": "Switch between variant and recency grouping",
    "workspace.switcherButton": "⌘K",
    "workspace.switcherButtonTitle": "Switch team (Ctrl+K)",
    "workspace.themeTitle": "Toggle theme",
    "workspace.collapseLeft": "Toggle sidebar",
    "workspace.collapseRight": "Toggle artifacts panel",
    "workspace.artifacts": "▤ Artifacts",
    "workspace.emptyHeading": "What can the team do for you?",
    "workspace.emptySub": "Create a team from a variant, then chat — teams are private to you and reused when you return.",
    "workspace.chip.analyze": "📊 Analyze data",
    "workspace.chip.plan": "📋 Draft a plan",
    "workspace.chip.research": "🔍 Research",
    "workspace.chip.review": "✍️ Review a doc",
    "workspace.chip.analyzePrompt": "Analyze this data and summarize the key findings",
    "workspace.chip.planPrompt": "Draft a project plan with milestones and owners",
    "workspace.chip.researchPrompt": "Research this topic and summarize what you find",
    "workspace.chip.reviewPrompt": "Review this document and suggest improvements",
    "workspace.composerPlaceholder": "Ask the team…",
    "workspace.composerLocked": "Sign in to chat…",
    "workspace.send": "Send",
    "workspace.stop": "■ Stop",
    "workspace.variant": "Variant",
    "workspace.tabFiles": "Files",
    "workspace.tabPreview": "Preview",
    "workspace.tabHistory": "History",
    "workspace.selectSessionHint": "Select or start a session to browse its workspace.",
    "workspace.noFiles": "No files yet.",
    "workspace.noSession": "No session selected.",
    "workspace.clickFile": "Click a file in the Files tab to preview it here.",
    "workspace.fileTooLarge": "File exceeds the 256KB preview cap.",
    "workspace.fileUnavailable": "File not available.",
    "workspace.noTurns": "No turns recorded yet.",
    "workspace.up": "↩ ..",
    "workspace.notSignedIn": "Not signed in",
    "workspace.goSignIn": "Go to sign in →",
    "workspace.accountSettings": "Account settings",
    "workspace.signOutConfirm": "Sign out of co-workspace?",
    "workspace.deleteTitle": "Delete session",
    "workspace.deleteConfirm": "Delete \"{name}\"? Project files will be removed.",
    "workspace.deleteVariant": "Delete variant",
    "workspace.deleteVariantTitle": "Delete all {variant} teams",
    "workspace.deleteVariantModalTitle": "Delete {variant} teams",
    "workspace.deleteVariantModalIntro": "This permanently deletes {count} team(s) of this variant — including all project files and history:",
    "workspace.deleteVariantAck": "I have secured the files I need",
    "workspace.deleteVariantGo": "Delete teams",
    "workspace.deleteVariantRow": "• {name} — {turns} turns",
    "workspace.deleteSharedTitle": "Delete shared team",
    "workspace.deleteSharedBody": "\"{name}\" is owned by the group {group}. Deleting permanently removes its project files and history — every member loses access:",
    "workspace.deleteSharedMembersUnavailable": "(member list unavailable — the group still loses everything)",
    "workspace.deleteSharedAck": "I understand every member loses access",
    "workspace.deleteSharedGo": "Delete shared team",
    "workspace.deleteFailed": "delete failed",
    "workspace.newTeamTitle": "New team",
    "workspace.kindPersonal": "Personal",
    "workspace.kindShared": "Shared",
    "workspace.kindPersonalHint": "just for you",
    "workspace.kindSharedHint": "every group member works in this team",
    "workspace.ownerGroup": "Owner group (all members share this team)",
    "workspace.ownerGroupAria": "Owner group",
    "workspace.noGroups": "(no groups — you are not a member of any group)",
    "workspace.teamNamePlaceholder": "Team name (optional)",
    "workspace.includeBeta": "include beta variants",
    "workspace.noVariants": "No variants available.",
    "workspace.pickGroupFirst": "⚠ pick an owner group first (or switch back to Personal)",
    "workspace.teamCreateFailed": "team creation failed",
    "workspace.members": "{count} members",
    "workspace.failedSession": "Failed session",
    "workspace.newChat": "New chat",
    "workspace.stateStopped": "Stopped",
    "workspace.stateInterrupted": "Interrupted — completion unknown",
    "workspace.stateDisconnected": "Disconnected — message not sent",
    "workspace.stateQueued": "Queued…",
    "workspace.download": "Download",
    "workspace.historyUnavailable": "History could not be loaded — history unavailable.",
    "workspace.sessionEnded": "Your session ended — sign in again.",
    "workspace.sessionExpired": "Your session ended — sign in again.",
    "workspace.streamThinking": "Thinking…",
    "workspace.toolActivity": "⏳ {name}",
    "workspace.groupTurns": "{count} turns",
    "workspace.preparing": "⏳ Preparing the team workspace…",
    "workspace.readyNote": "✔ Team \"{name}\" is ready — send your first message below.",
    "workspace.provisionFailed": "⚠ Team provisioning failed: {error} — delete it and create a new team.",
    "workspace.provisioningFailedError": "⚠ Provisioning failed: {error}. Delete the team and create a new one.",
    "workspace.resumed": "Resumed \"{name}\" ({variant}) — {turns} earlier turns. Continue below.",
    "workspace.projectLine": "project: <b>{name}</b> · {turns} turns",
    "workspace.voiceStatusListening": "Listening…",
    "workspace.voiceStatusThinking": "Thinking…",
    "workspace.voiceStatusSpeaking": "Speaking…",
    "workspace.voiceMicDenied": "Microphone permission denied",
    "workspace.voiceError": "Voice error: {error}",
    "workspace.voiceFullAnswer": "Full answer on screen ↑",
    "workspace.voiceOnTitle": "Voice conversation ON — click to stop",
    "workspace.voiceTitle": "Voice conversation",
    "workspace.voiceLang": "Voice language",
    "workspace.voiceEnabled": "Voice conversation: enabled — shows the voice button in the composer",
    "workspace.voiceDisabled": "Voice conversation: disabled — no voice controls in the composer",
    "workspace.updateAvailable": "↻ New version available — Reload",
    "workspace.accountTitle": "Account — @{id}",
    "workspace.changePassword": "Change password",
    "workspace.setPassword": "Set password",
    "workspace.currentPassword": "Current password",
    "workspace.newPassword": "New password (8+)",
    "workspace.repeatPassword": "Repeat new password",
    "workspace.voiceConversation": "Voice conversation",
    "workspace.changeEmail": "Change email",
    "workspace.newEmailPlaceholder": "New email (a verification key will be sent)",
    "workspace.sendVerification": "Send verification",
    "workspace.verifyKeyPlaceholder": "Verification key from the mail",
    "workspace.confirmEmail": "Confirm email",
    "workspace.sessionsHeading": "Sessions",
    "workspace.signOutOtherSessions": "Sign out other sessions",
    "workspace.signOutEverywhere": "Sign out everywhere",
    "workspace.thisSession": "this session",
    "workspace.otherSession": "other session",
    "workspace.lastActive": "last active {time} UTC",
    "workspace.noSessions": "no sessions",
    "workspace.couldNotLoadSessions": "could not load sessions",
    "workspace.revokeFailed": "revoke failed",
    "workspace.revokeAllFailed": "revoke-all failed",
    "workspace.currentPasswordRequired": "⚠ Current password is required.",
    "workspace.newPasswordMin": "⚠ New password must be at least 8 characters.",
    "workspace.newPasswordsMismatch": "⚠ New passwords do not match.",
    "workspace.passwordChanged": "✔ Password changed. Other sessions were signed out.",
    "workspace.emailUpdated": "✔ Email updated.",
    "workspace.changeFailed": "change failed (HTTP {status})",
    "workspace.verifyRequestFailed": "request failed",
    "workspace.verificationFailed": "verification failed",
    "workspace.forcePasswordDefaultHint": "Your sign-in used a temporary password. Choose a new one to continue.",
    "workspace.forcePasswordAdminHint": "Your admin account has no password yet. Choose one to unlock admin actions.",
    "workspace.setNewPasswordTitle": "Set a new password",
    "workspace.saveAndContinue": "Save and continue",
    "workspace.passwordUpdatedBubble": "✔ password updated — other sessions were signed out",

    // team switcher (team-switcher.js)
    "switcher.placeholder": "Switch team — type to search…",
    "switcher.aria": "Team switcher",
    "switcher.searchAria": "Search teams",
    "switcher.orderPinned": "Order: pinned · recent",
    "switcher.orderRecent": "Order: recent",
    "switcher.orderAriaPinned": "Ordering: pinned first, then recent",
    "switcher.orderAriaRecent": "Ordering: most recent",
    "switcher.hint": "↑↓ move · Enter switch · Ctrl+P pin · Esc close",
    "switcher.showing": "Showing {shown} of {total} teams — type to narrow.",
    "switcher.chipProvisioning": "provisioning",
    "switcher.chipReady": "ready",
    "switcher.chipFailed": "failed",

    // Atlas (admin-only team index + support topology)
    "atlas.navAria": "Atlas navigation",
    "atlas.brand": "co-workspace · Atlas (admin)",
    "atlas.navTeams": "Teams",
    "atlas.navConsole": "Operator console",
    "atlas.navWorkspace": "Workspace",
    "atlas.theme": "◐ Theme",
    "atlas.teamsHeading": "Atlas — teams",
    "atlas.filterPlaceholder": "Filter teams by name or variant",
    "atlas.filterAria": "Filter teams",
    "atlas.teamHeading": "Team: {name}",
    "atlas.teamMeta": "{variant} · {turns} turns · created {date}",
    "atlas.sharedNote": " group-owned team — access follows live group membership.",
    "atlas.provisioningNote": "⏳ Provisioning — this page updates when the workspace is ready.",
    "atlas.failedNote": "⚠ Provisioning failed{hint}. Delete the team and create a new one.",
    "atlas.failedHint": ": {error}",
    "atlas.exploreBtn": "Explore support topology →",
    "atlas.unavailableTitle": "Team not available",
    "atlas.unavailableBody": "The team \"{id}\" is not in your accessible set, or it no longer exists. Return to the team list and pick a team.",
    "atlas.backToTeams": "← Back to Atlas teams",
    "atlas.exploreHeading": "Explore — support topology for {variant}",
    "atlas.exploreMeta": "Read-only projection for team {teamId}. Chat and filing live in their own destinations; nothing here mutates state.",
    "atlas.listView": "List view",
    "atlas.graphView": "2D view",
    "atlas.hubsAria": "Hubs",
    "atlas.assetsAria": "Support assets",
    "atlas.hubPrefix": "hub {hub}",
    "atlas.leaseUntil": "lease until {time}Z",
    "atlas.leaseExpired": "lease expired {time}Z",
    "atlas.chipNotAttested": "not attested",
    "atlas.chipStateUnavailable": "state unavailable",
    "atlas.chipAvailable": "available",
    "atlas.chipDegraded": "degraded",
    "atlas.chipRecovery": "recovery",
    "atlas.chipUnavailable": "unavailable",
    "atlas.chipUnregistered": "unregistered",
    "atlas.chipObserved": "observed",
    "atlas.chipDeclared": "declared",
    "atlas.chipMinimumsDisagree": "minimums disagree",
    "atlas.selectAsset": "Select a support asset to inspect its evidence.",
    "atlas.saveEvidence": "Save evidence (JSON)",
    "atlas.assetRowMeta": "{domain} · hub provides →",
    "atlas.evidenceAria": "Evidence for {asset}",
    "atlas.evidenceHeading": "{asset} — evidence",
    "atlas.ev.idDomain": "Domain (hub)",
    "atlas.ev.direction": "Direction",
    "atlas.ev.category": "Category",
    "atlas.ev.registryMin": "Declared minimum (registry asset entry)",
    "atlas.ev.manifestMin": "Declared minimum (variant manifest domain)",
    "atlas.ev.conflict": "Conflict",
    "atlas.ev.canonical": "Observed canonical copy",
    "atlas.ev.spokeCopy": "Observed spoke copy",
    "atlas.ev.registrySource": "Registry source",
    "atlas.ev.manifestSource": "Manifest source",
    "atlas.ev.directionValue": "hub {domain} provides → spoke consumes",
    "atlas.ev.missing": "missing evidence",
    "atlas.ev.conflictValue": "registry {registry} vs manifest {manifest} — shown separately, never merged",
    "atlas.ev.canonicalPresent": "present (version {version})",
    "atlas.ev.canonicalAbsent": "absent — the registry's canonical copy is gone (conflicting evidence)",
    "atlas.ev.canonicalUnavailable": "unavailable — the observation could not be made",
    "atlas.ev.spokePresent": "present",
    "atlas.ev.spokeNotPresent": "not present — legitimate for a canonical-only consumer",
    "atlas.ev.spokeUnavailable": "unavailable",
    "atlas.ev.registrySourceValue": "{path} (revision {revision}, read {read})",
    "atlas.alertTopologyUnavailable": "⚠ Support topology unavailable: {error}. The asset list below cannot be validated right now.",
    "atlas.alertTopologyFallback": "source could not be read",
    "atlas.alertManifestUnavailable": "Variant manifest unavailable — declared domain minimums show as missing evidence.",
    "atlas.alertNoProviders": "No registered support providers are connected to this team's variant — the workspace registry and the variant manifest both record none.",
    "atlas.alertNoRowsUnavailable": "No support rows can be concluded while the topology source is unavailable.",
    "atlas.alertHubsNoAssets": "Registered hubs exist for the declared domains, but no asset rows name this variant yet.",
    "atlas.loadingSupport": "Loading support topology…",
    "atlas.evidenceSaved": "Evidence saved.",
    "atlas.downloadFailed": "Download failed: {error}",
    "atlas.supportViewFailed": "Support view failed: {error}",
    "atlas.revokedReturn": "Access revoked — returning to the workspace.",
    "atlas.signedOutReturn": "Signed out — returning to the workspace.",
    "atlas.accessChangedReturn": "Access changed — returning to the workspace.",
    "atlas.accessChangedOtherTab": "Access changed in another tab — returning to the workspace.",
    "atlas.adminMode": "admin",
    "atlas.signOut": "Sign out",
    "atlas.errorPrefix": "⚠ {error}",
    "atlas.requestFailed": "request failed",

    // admin console chrome (admin.html + admin.js top-level)
    "admin.navAria": "Admin sections",
    "admin.nav.dashboard": "Dashboard",
    "admin.nav.users": "Users",
    "admin.nav.groups": "Groups",
    "admin.nav.tenants": "Tenants",
    "admin.nav.policies": "Policies",
    "admin.nav.tenantLoop": "Tenant Loop",
    "admin.nav.audit": "Audit Log",
    "admin.nav.system": "System",
    "admin.backToChat": "← Back to chat",
    "admin.themeTitle": "Toggle theme",
    "admin.detailsAria": "Details",
    "admin.loginNotice": "Your session ended — sign in again.",
    "admin.consoleTitle": "co-workspace admin",

    // Atlas users / lens / delegation (stage 3-4 user awareness + delegation projection)
    "atlas.navUsers": "Users",
    "atlas.navDelegation": "Delegation",
    "atlas.usersHeading": "Atlas — users",
    "atlas.usersFilterPlaceholder": "Search by display name (2+ chars)",
    "atlas.usersFilterAria": "Search users",
    "atlas.usersEmpty": "No users are registered.",
    "atlas.usersNoMatch": "No users match the search.",
    "atlas.usersLoadMore": "Load more",
    "atlas.usersShowing": "Showing {shown} user(s)",
    "atlas.usersAsOf": "as of {asOf}",
    "atlas.roleAdmin": "admin",
    "atlas.roleUser": "user",
    "atlas.userDisabled": "disabled",
    "atlas.lensHeading": "Access for {name}",
    "atlas.lensMeta": "role {role} · as of {asOf}",
    "atlas.lensTeamsHeading": "Teams and why",
    "atlas.lensNoTeams": "This user has no team access.",
    "atlas.lensGroupsHeading": "Groups",
    "atlas.lensNoGroups": "No groups.",
    "atlas.lensAdminCapability": "Admin capability: {value}",
    "atlas.lensYes": "yes",
    "atlas.lensNo": "no",
    "atlas.backToUsers": "← Back to Atlas users",
    "atlas.delegationHeading": "Delegation — history projection",
    "atlas.delegationMeta": "Read-only allowlisted metadata from the workspace delegation store. Ticket bodies, evidence, private pointers and free-text fields are never shown; no action is executable here.",
    "atlas.delegationEmpty": "No delegation tickets in the workspace store.",
    "atlas.delegationAsOf": "as of {asOf} · source {source}",
    "atlas.delegationSource": "source",
    "atlas.delegationRef": "reference",
    "atlas.delegationKind": "kind",
    "atlas.delegationStatus": "status",
    "atlas.delegationPriority": "priority",
    "atlas.delegationCreated": "created (coarse)",
    "atlas.delegationSkipped": "skipped {count} unreadable/large file(s)",

    // admin console — work queue, user lens link, error messages
    "admin.workQueue": "Work queue",
    "admin.workQueueEmpty": "Nothing actionable right now.",
    "admin.workQueueProvisioning": "Provisioning failures",
    "admin.workQueueLoop": "Tenant loop export",
    "admin.workQueueSignals": "Recent signals ({minutes} min)",
    "admin.workQueueLoginFailed": "login failures",
    "admin.workQueueAccessDenied": "access denials",
    "admin.workQueueAsOf": "as of {asOf}",
    "admin.whyAccess": "Why does this user have access? →",
    "admin.loopStatus.ok": "fresh",
    "admin.loopStatus.stale": "stale",
    "admin.loopStatus.missing": "missing",
    "admin.loopStatus.unreadable": "unreadable",
    "admin.err.self_lockout": "You cannot suspend, delete or demote your own account",
    "admin.err.last_admin": "This would leave no active admin",
    "admin.err.payload_too_large": "The request is too large",
    "admin.err.invalid_request": "The request is invalid",
    "admin.err.invalid_policy": "The policy is invalid",
    "admin.err.not_found": "Not found",
    "admin.err.conflict": "Name already taken",
    "admin.err.login_taken": "Login ID already taken",
    "admin.err.invalid_login": "Login ID does not match the rule",
    "admin.err.invalid_name": "Name is invalid or looks like a formula",
    "admin.err.invalid_role": "Role must be user or admin",
    "admin.err.unknown_group": "Group is unknown or is a loop group",
    "admin.err.delete_failed": "Tenant data could not be deleted",
  }, 

  ko: {
    // common
    "common.signOut": "로그아웃",
    "common.cancel": "취소",
    "common.delete": "삭제",
    "common.close": "닫기",
    "common.theme": "테마",
    "common.signIn": "로그인",
    "common.requestFailed": "요청 실패",
    "common.language": "언어",
    "appearance.title": "화면 설정",
    "appearance.theme": "테마",
    "appearance.themeSystem": "시스템",
    "appearance.themeLight": "밝게",
    "appearance.themeDark": "어둡게",
    "appearance.font": "글꼴",
    "appearance.size": "글자 크기",
    "appearance.default": "기본",
    "appearance.system": "시스템 고딕",
    "appearance.modern": "모던 고딕",
    "appearance.readable": "읽기 편한 고딕",
    "appearance.reset": "글꼴과 글자 크기 되돌리기",
    // shared team labels
    "teams.emptyAccount": "아직 팀이 없습니다 — 하나 만들어 시작하세요.",
    "teams.noMatches": "\"{query}\"와 일치하는 팀이 없습니다.",
    "teams.failedTeam": "실패한 팀",
    "teams.newTeam": "새 팀",
    "teams.shared": "공유",
    "teams.turns": "{count}턴",
    // recency buckets
    "recency.Today": "오늘",
    "recency.Yesterday": "어제",
    "recency.Previous 7 days": "최근 7일",
    "recency.Older": "이전",

    // login page
    "login.heading": "co-workspace",
    "login.headingAccent": "로그인",
    "login.sub": "변형 에이전트 팀을 OpenAI/Anthropic/Gemini 호환 API로 제공합니다.",
    "login.loginId": "로그인 ID",
    "login.password": "비밀번호",
    "login.signIn": "로그인",
    "login.google": "Google로 로그인",
    "login.createAccount": "계정 만들기 →",
    "login.signupId": "로그인 ID",
    "login.signupIdHint": "(a-z, 0-9, 하이픈)",
    "login.email": "이메일",
    "login.emailHint": "(인증 메일 발송; 인증 후 폐기)",
    "login.passwordHint": "(8자 이상)",
    "login.confirmPassword": "비밀번호 확인",
    "login.verifyKey": "메일의 인증 키",
    "login.verifyPlaceholder": "키 붙여넣기",
    "login.activate": "계정 활성화",
    "login.signUp": "가입",
    "login.backToSignIn": "← 로그인으로 돌아가기",
    "login.hint": "ID로 로그인하여 웹 워크스페이스를 사용하세요. API 접근에는 관리자가 발급한 Bearer 키가 필요합니다. 이메일은 인증에 한 번 쓰인 뒤 폐기되며 해시만 보관됩니다.",
    "login.passwordsMismatch": "비밀번호가 일치하지 않습니다",
    "login.verifySent": "인증 메일이 생성되었습니다 — 키를 입력해 활성화하세요",
    "login.loginFailed": "로그인 실패",
    "login.signupFailed": "가입 실패",
    "login.verificationFailed": "인증 실패",

    // workspace page
    "workspace.brand": "co-workspace",
    "workspace.brandAccent": "팀",
    "workspace.newTeam": "＋ 새 팀",
    "workspace.sessions": "세션",
    "workspace.groupVariant": "변형순 ▾",
    "workspace.groupRecency": "최근순 ▾",
    "workspace.groupingTitle": "변형 그룹과 최근순 그룹 전환",
    "workspace.switcherButton": "⌘K",
    "workspace.switcherButtonTitle": "팀 전환 (Ctrl+K)",
    "workspace.themeTitle": "테마 전환",
    "workspace.collapseLeft": "사이드바 전환",
    "workspace.collapseRight": "아티팩트 패널 전환",
    "workspace.artifacts": "▤ 아티팩트",
    "workspace.emptyHeading": "팀이 무엇을 도와줄까요?",
    "workspace.emptySub": "변형에서 팀을 만들고 대화하세요 — 팀은 나만의 비공개 공간이며 다시 오면 그대로 이어집니다.",
    "workspace.chip.analyze": "📊 데이터 분석",
    "workspace.chip.plan": "📋 계획 초안",
    "workspace.chip.research": "🔍 리서치",
    "workspace.chip.review": "✍️ 문서 검토",
    "workspace.chip.analyzePrompt": "이 데이터를 분석하고 핵심 발견을 요약해 주세요",
    "workspace.chip.planPrompt": "마일스톤과 담당자가 포함된 프로젝트 계획 초안을 작성해 주세요",
    "workspace.chip.researchPrompt": "이 주제를 조사하고 찾은 내용을 요약해 주세요",
    "workspace.chip.reviewPrompt": "이 문서를 검토하고 개선점을 제안해 주세요",
    "workspace.composerPlaceholder": "팀에게 질문하세요…",
    "workspace.composerLocked": "채팅하려면 로그인하세요…",
    "workspace.send": "전송",
    "workspace.stop": "■ 중지",
    "workspace.variant": "변형",
    "workspace.tabFiles": "파일",
    "workspace.tabPreview": "미리보기",
    "workspace.tabHistory": "기록",
    "workspace.selectSessionHint": "워크스페이스를 보려면 세션을 선택하거나 시작하세요.",
    "workspace.noFiles": "아직 파일이 없습니다.",
    "workspace.noSession": "선택된 세션이 없습니다.",
    "workspace.clickFile": "미리보려면 파일 탭에서 파일을 클릭하세요.",
    "workspace.fileTooLarge": "파일이 미리보기 한도(256KB)를 초과합니다.",
    "workspace.fileUnavailable": "파일을 불러올 수 없습니다.",
    "workspace.noTurns": "기록된 턴이 없습니다.",
    "workspace.up": "↩ ..",
    "workspace.notSignedIn": "로그인하지 않음",
    "workspace.goSignIn": "로그인하러 가기 →",
    "workspace.accountSettings": "계정 설정",
    "workspace.signOutConfirm": "co-workspace에서 로그아웃할까요?",
    "workspace.deleteTitle": "세션 삭제",
    "workspace.deleteConfirm": "\"{name}\"을(를) 삭제할까요? 프로젝트 파일이 제거됩니다.",
    "workspace.deleteVariant": "변형 삭제",
    "workspace.deleteVariantTitle": "{variant} 팀 모두 삭제",
    "workspace.deleteVariantModalTitle": "{variant} 팀 삭제",
    "workspace.deleteVariantModalIntro": "이 변형의 팀 {count}개를 영구 삭제합니다 — 프로젝트 파일과 기록이 모두 제거됩니다:",
    "workspace.deleteVariantAck": "필요한 파일은 안전하게 보관했습니다",
    "workspace.deleteVariantGo": "팀 삭제",
    "workspace.deleteVariantRow": "• {name} — {turns}턴",
    "workspace.deleteSharedTitle": "공유 팀 삭제",
    "workspace.deleteSharedBody": "\"{name}\"은(는) 그룹 {group} 소유입니다. 삭제하면 프로젝트 파일과 기록이 영구히 제거되어 모든 멤버가 접근을 잃습니다:",
    "workspace.deleteSharedMembersUnavailable": "(멤버 목록을 불러올 수 없음 — 그래도 그룹 전체가 접근을 잃습니다)",
    "workspace.deleteSharedAck": "모든 멤버가 접근을 잃음을 이해합니다",
    "workspace.deleteSharedGo": "공유 팀 삭제",
    "workspace.deleteFailed": "삭제 실패",
    "workspace.newTeamTitle": "새 팀",
    "workspace.kindPersonal": "개인",
    "workspace.kindShared": "공유",
    "workspace.kindPersonalHint": "나만 사용",
    "workspace.kindSharedHint": "그룹 멤버 모두가 함께 사용",
    "workspace.ownerGroup": "소유 그룹 (모든 멤버가 이 팀을 공유)",
    "workspace.ownerGroupAria": "소유 그룹",
    "workspace.noGroups": "(그룹 없음 — 어떤 그룹에도 속해 있지 않습니다)",
    "workspace.teamNamePlaceholder": "팀 이름 (선택)",
    "workspace.includeBeta": "베타 변형 포함",
    "workspace.noVariants": "사용 가능한 변형이 없습니다.",
    "workspace.pickGroupFirst": "⚠ 먼저 소유 그룹을 선택하세요 (또는 개인으로 되돌리세요)",
    "workspace.teamCreateFailed": "팀 생성 실패",
    "workspace.members": "멤버 {count}명",
    "workspace.failedSession": "실패한 세션",
    "workspace.newChat": "새 대화",
    "workspace.stateStopped": "중지됨",
    "workspace.stateInterrupted": "중단됨 — 완료 여부를 확인할 수 없음",
    "workspace.stateDisconnected": "연결 끊김 — 메시지가 전송되지 않았습니다",
    "workspace.stateQueued": "대기 중…",
    "workspace.download": "다운로드",
    "workspace.historyUnavailable": "기록을 불러올 수 없습니다 — 기록 확인 불가.",
    "workspace.sessionEnded": "세션이 종료되었습니다 — 다시 로그인하세요.",
    "workspace.sessionExpired": "세션이 종료되었습니다 — 다시 로그인하세요.",
    "workspace.streamThinking": "생각 중…",
    "workspace.toolActivity": "⏳ {name}",
    "workspace.groupTurns": "{count}턴",
    "workspace.preparing": "⏳ 팀 워크스페이스를 준비하는 중…",
    "workspace.readyNote": "✔ 팀 \"{name}\" 준비 완료 — 아래에서 첫 메시지를 보내세요.",
    "workspace.provisionFailed": "⚠ 팀 프로비저닝 실패: {error} — 팀을 삭제하고 새로 만드세요.",
    "workspace.provisioningFailedError": "⚠ 프로비저닝 실패: {error}. 팀을 삭제하고 새로 만드세요.",
    "workspace.resumed": "\"{name}\" ({variant}) 재개 — 이전 {turns}턴. 아래에서 계속하세요.",
    "workspace.projectLine": "프로젝트: <b>{name}</b> · {turns}턴",
    "workspace.voiceStatusListening": "듣는 중…",
    "workspace.voiceStatusThinking": "생각 중…",
    "workspace.voiceStatusSpeaking": "말하는 중…",
    "workspace.voiceMicDenied": "마이크 권한이 거부되었습니다",
    "workspace.voiceError": "음성 오류: {error}",
    "workspace.voiceFullAnswer": "전체 답변이 화면에 있습니다 ↑",
    "workspace.voiceOnTitle": "음성 대화 켜짐 — 클릭하여 중지",
    "workspace.voiceTitle": "음성 대화",
    "workspace.voiceLang": "음성 언어",
    "workspace.voiceEnabled": "음성 대화: 사용 — 작성 영역에 음성 버튼 표시",
    "workspace.voiceDisabled": "음성 대화: 사용 안 함 — 작성 영역에 음성 컨트롤 없음",
    "workspace.updateAvailable": "↻ 새 버전이 있습니다 — 새로고침",
    "workspace.accountTitle": "계정 — @{id}",
    "workspace.changePassword": "비밀번호 변경",
    "workspace.setPassword": "비밀번호 설정",
    "workspace.currentPassword": "현재 비밀번호",
    "workspace.newPassword": "새 비밀번호 (8자 이상)",
    "workspace.repeatPassword": "새 비밀번호 확인",
    "workspace.voiceConversation": "음성 대화",
    "workspace.changeEmail": "이메일 변경",
    "workspace.newEmailPlaceholder": "새 이메일 (인증 키가 발송됩니다)",
    "workspace.sendVerification": "인증 보내기",
    "workspace.verifyKeyPlaceholder": "메일로 받은 인증 키",
    "workspace.confirmEmail": "이메일 확인",
    "workspace.sessionsHeading": "세션",
    "workspace.signOutOtherSessions": "다른 세션 로그아웃",
    "workspace.signOutEverywhere": "모든 기기에서 로그아웃",
    "workspace.thisSession": "현재 세션",
    "workspace.otherSession": "다른 세션",
    "workspace.lastActive": "마지막 활동 {time} UTC",
    "workspace.noSessions": "세션 없음",
    "workspace.couldNotLoadSessions": "세션을 불러올 수 없습니다",
    "workspace.revokeFailed": "세션 해지 실패",
    "workspace.revokeAllFailed": "전체 세션 해지 실패",
    "workspace.currentPasswordRequired": "⚠ 현재 비밀번호가 필요합니다.",
    "workspace.newPasswordMin": "⚠ 새 비밀번호는 8자 이상이어야 합니다.",
    "workspace.newPasswordsMismatch": "⚠ 새 비밀번호가 일치하지 않습니다.",
    "workspace.passwordChanged": "✔ 비밀번호가 변경되었습니다. 다른 세션은 로그아웃되었습니다.",
    "workspace.emailUpdated": "✔ 이메일이 변경되었습니다.",
    "workspace.changeFailed": "변경 실패 (HTTP {status})",
    "workspace.verifyRequestFailed": "요청 실패",
    "workspace.verificationFailed": "인증 실패",
    "workspace.forcePasswordDefaultHint": "임시 비밀번호로 로그인했습니다. 계속하려면 새 비밀번호를 설정하세요.",
    "workspace.forcePasswordAdminHint": "관리자 계정에 아직 비밀번호가 없습니다. 관리 기능을 사용하려면 비밀번호를 설정하세요.",
    "workspace.setNewPasswordTitle": "새 비밀번호 설정",
    "workspace.saveAndContinue": "저장하고 계속",
    "workspace.passwordUpdatedBubble": "✔ 비밀번호가 변경되었습니다 — 다른 세션은 로그아웃되었습니다",

    // team switcher
    "switcher.placeholder": "팀 전환 — 입력하여 검색…",
    "switcher.aria": "팀 전환기",
    "switcher.searchAria": "팀 검색",
    "switcher.orderPinned": "정렬: 고정 · 최근",
    "switcher.orderRecent": "정렬: 최근",
    "switcher.orderAriaPinned": "정렬: 고정 먼저, 그 다음 최근",
    "switcher.orderAriaRecent": "정렬: 최근 순",
    "switcher.hint": "↑↓ 이동 · Enter 전환 · Ctrl+P 고정 · Esc 닫기",
    "switcher.showing": "팀 {total}개 중 {shown}개 표시 — 입력하여 좁히세요.",
    "switcher.chipProvisioning": "프로비저닝 중",
    "switcher.chipReady": "준비됨",
    "switcher.chipFailed": "실패",

    // Atlas
    "atlas.navAria": "Atlas 내비게이션",
    "atlas.brand": "co-workspace · Atlas (관리자)",
    "atlas.navTeams": "팀",
    "atlas.navConsole": "운영 콘솔",
    "atlas.navWorkspace": "워크스페이스",
    "atlas.theme": "◐ 테마",
    "atlas.teamsHeading": "Atlas — 팀",
    "atlas.filterPlaceholder": "이름이나 변형으로 팀 필터",
    "atlas.filterAria": "팀 필터",
    "atlas.teamHeading": "팀: {name}",
    "atlas.teamMeta": "{variant} · {turns}턴 · 생성 {date}",
    "atlas.sharedNote": " 그룹 소유 팀 — 접근 권한은 실시간 그룹 멤버십을 따릅니다.",
    "atlas.provisioningNote": "⏳ 프로비저닝 중 — 워크스페이스가 준비되면 이 페이지가 갱신됩니다.",
    "atlas.failedNote": "⚠ 프로비저닝 실패{hint}. 팀을 삭제하고 새로 만드세요.",
    "atlas.failedHint": ": {error}",
    "atlas.exploreBtn": "지원 토폴로지 탐색 →",
    "atlas.unavailableTitle": "팀을 사용할 수 없음",
    "atlas.unavailableBody": "\"{id}\" 팀은 접근 가능한 목록에 없거나 더 이상 존재하지 않습니다. 팀 목록으로 돌아가 팀을 선택하세요.",
    "atlas.backToTeams": "← Atlas 팀 목록으로",
    "atlas.exploreHeading": "탐색 — {variant} 지원 토폴로지",
    "atlas.exploreMeta": "팀 {teamId}의 읽기 전용 프로젝션입니다. 채팅과 접수는 각자의 화면에서 이루어지며, 여기서는 어떤 상태도 변경하지 않습니다.",
    "atlas.listView": "목록 보기",
    "atlas.graphView": "2D 보기",
    "atlas.hubsAria": "허브",
    "atlas.assetsAria": "지원 자산",
    "atlas.hubPrefix": "허브 {hub}",
    "atlas.leaseUntil": "임대 만료 {time}Z",
    "atlas.leaseExpired": "임대 만료됨 {time}Z",
    "atlas.chipNotAttested": "미검증",
    "atlas.chipStateUnavailable": "상태 확인 불가",
    "atlas.chipAvailable": "가용",
    "atlas.chipDegraded": "저하",
    "atlas.chipRecovery": "복구 중",
    "atlas.chipUnavailable": "불가용",
    "atlas.chipUnregistered": "미등록",
    "atlas.chipObserved": "관측됨",
    "atlas.chipDeclared": "선언됨",
    "atlas.chipMinimumsDisagree": "최소 버전 불일치",
    "atlas.selectAsset": "증거를 보려면 지원 자산을 선택하세요.",
    "atlas.saveEvidence": "증거 저장 (JSON)",
    "atlas.assetRowMeta": "{domain} · 허브 제공 →",
    "atlas.evidenceAria": "{asset} 증거",
    "atlas.evidenceHeading": "{asset} — 증거",
    "atlas.ev.idDomain": "도메인 (허브)",
    "atlas.ev.direction": "방향",
    "atlas.ev.category": "카테고리",
    "atlas.ev.registryMin": "선언된 최소 버전 (레지스트리 자산 항목)",
    "atlas.ev.manifestMin": "선언된 최소 버전 (변형 매니페스트 도메인)",
    "atlas.ev.conflict": "충돌",
    "atlas.ev.canonical": "관측된 정본 사본",
    "atlas.ev.spokeCopy": "관측된 스포크 사본",
    "atlas.ev.registrySource": "레지스트리 출처",
    "atlas.ev.manifestSource": "매니페스트 출처",
    "atlas.ev.directionValue": "허브 {domain} 제공 → 스포크 소비",
    "atlas.ev.missing": "증거 없음",
    "atlas.ev.conflictValue": "레지스트리 {registry} vs 매니페스트 {manifest} — 병합하지 않고 별도 표기",
    "atlas.ev.canonicalPresent": "존재 (버전 {version})",
    "atlas.ev.canonicalAbsent": "없음 — 레지스트리의 정본 사본이 사라짐 (상충하는 증거)",
    "atlas.ev.canonicalUnavailable": "확인 불가 — 관측을 수행할 수 없음",
    "atlas.ev.spokePresent": "존재",
    "atlas.ev.spokeNotPresent": "없음 — 정본 전용 소비자에게는 정상",
    "atlas.ev.spokeUnavailable": "확인 불가",
    "atlas.ev.registrySourceValue": "{path} (리비전 {revision}, 읽은 시각 {read})",
    "atlas.alertTopologyUnavailable": "⚠ 지원 토폴로지를 사용할 수 없음: {error}. 아래 자산 목록을 지금은 검증할 수 없습니다.",
    "atlas.alertTopologyFallback": "출처를 읽을 수 없음",
    "atlas.alertManifestUnavailable": "변형 매니페스트를 사용할 수 없음 — 선언된 도메인 최소 버전이 증거 없음으로 표시됩니다.",
    "atlas.alertNoProviders": "이 팀의 변형에 연결된 등록 지원 제공자가 없습니다 — 워크스페이스 레지스트리와 변형 매니페스트 모두 기록이 없습니다.",
    "atlas.alertNoRowsUnavailable": "토폴로지 출처를 사용할 수 없는 동안에는 지원 행을 결론할 수 없습니다.",
    "atlas.alertHubsNoAssets": "선언된 도메인에 등록된 허브는 있지만, 이 변형을 가리키는 자산 행이 아직 없습니다.",
    "atlas.loadingSupport": "지원 토폴로지를 불러오는 중…",
    "atlas.evidenceSaved": "증거를 저장했습니다.",
    "atlas.downloadFailed": "다운로드 실패: {error}",
    "atlas.supportViewFailed": "지원 보기 실패: {error}",
    "atlas.revokedReturn": "접근이 해지되었습니다 — 워크스페이스로 돌아갑니다.",
    "atlas.signedOutReturn": "로그아웃되었습니다 — 워크스페이스로 돌아갑니다.",
    "atlas.accessChangedReturn": "접근 권한이 변경되었습니다 — 워크스페이스로 돌아갑니다.",
    "atlas.accessChangedOtherTab": "다른 탭에서 접근 권한이 변경되었습니다 — 워크스페이스로 돌아갑니다.",
    "atlas.adminMode": "관리자",
    "atlas.signOut": "로그아웃",
    "atlas.errorPrefix": "⚠ {error}",
    "atlas.requestFailed": "요청 실패",

    // admin console chrome
    "admin.navAria": "관리 섹션",
    "admin.nav.dashboard": "대시보드",
    "admin.nav.users": "사용자",
    "admin.nav.groups": "그룹",
    "admin.nav.tenants": "테넌트",
    "admin.nav.policies": "정책",
    "admin.nav.tenantLoop": "테넌트 루프",
    "admin.nav.audit": "감사 로그",
    "admin.nav.system": "시스템",
    "admin.backToChat": "← 채팅으로 돌아가기",
    "admin.themeTitle": "테마 전환",
    "admin.detailsAria": "상세",
    "admin.loginNotice": "세션이 종료되었습니다 — 다시 로그인하세요.",
    "admin.consoleTitle": "co-workspace 관리자",

    // Atlas users / lens / delegation
    "atlas.navUsers": "사용자",
    "atlas.navDelegation": "위임",
    "atlas.usersHeading": "Atlas — 사용자",
    "atlas.usersFilterPlaceholder": "표시 이름으로 검색 (2자 이상)",
    "atlas.usersFilterAria": "사용자 검색",
    "atlas.usersEmpty": "등록된 사용자가 없습니다.",
    "atlas.usersNoMatch": "검색과 일치하는 사용자가 없습니다.",
    "atlas.usersLoadMore": "더 불러오기",
    "atlas.usersShowing": "{shown}명 표시",
    "atlas.usersAsOf": "기준 {asOf}",
    "atlas.roleAdmin": "관리자",
    "atlas.roleUser": "사용자",
    "atlas.userDisabled": "비활성",
    "atlas.lensHeading": "{name}의 접근 권한",
    "atlas.lensMeta": "역할 {role} · 기준 {asOf}",
    "atlas.lensTeamsHeading": "팀과 부여 근거",
    "atlas.lensNoTeams": "이 사용자는 접근 권한이 있는 팀이 없습니다.",
    "atlas.lensGroupsHeading": "그룹",
    "atlas.lensNoGroups": "그룹 없음.",
    "atlas.lensAdminCapability": "관리자 권한: {value}",
    "atlas.lensYes": "예",
    "atlas.lensNo": "아니오",
    "atlas.backToUsers": "← Atlas 사용자 목록으로",
    "atlas.delegationHeading": "위임 — 이력 프로젝션",
    "atlas.delegationMeta": "워크스페이스 위임 저장소의 허용 목록 메타데이터만 읽기 전용으로 보여줍니다. 티켓 본문·증거·비공개 포인터·자유 텍스트 필드는 절대 표시하지 않으며, 여기서 어떤 작업도 실행할 수 없습니다.",
    "atlas.delegationEmpty": "워크스페이스 저장소에 위임 티켓이 없습니다.",
    "atlas.delegationAsOf": "기준 {asOf} · 출처 {source}",
    "atlas.delegationSource": "출처",
    "atlas.delegationRef": "참조",
    "atlas.delegationKind": "종류",
    "atlas.delegationStatus": "상태",
    "atlas.delegationPriority": "우선순위",
    "atlas.delegationCreated": "생성 (일 단위)",
    "atlas.delegationSkipped": "읽을 수 없거나 큰 파일 {count}개 건너뜀",

    // admin console — work queue, user lens link, error messages
    "admin.workQueue": "작업 대기열",
    "admin.workQueueEmpty": "지금 조치할 항목이 없습니다.",
    "admin.workQueueProvisioning": "프로비저닝 실패",
    "admin.workQueueLoop": "테넌트 루프 내보내기",
    "admin.workQueueSignals": "최근 신호 ({minutes}분)",
    "admin.workQueueLoginFailed": "로그인 실패",
    "admin.workQueueAccessDenied": "접근 거부",
    "admin.workQueueAsOf": "기준 {asOf}",
    "admin.whyAccess": "이 사용자가 접근 권한을 가진 이유는? →",
    "admin.loopStatus.ok": "최신",
    "admin.loopStatus.stale": "오래됨",
    "admin.loopStatus.missing": "없음",
    "admin.loopStatus.unreadable": "읽기 불가",
    "admin.err.self_lockout": "본인 계정은 정지·삭제·권한 강등할 수 없습니다",
    "admin.err.last_admin": "활성 관리자가 남지 않게 됩니다",
    "admin.err.payload_too_large": "요청이 너무 큽니다",
    "admin.err.invalid_request": "요청이 올바르지 않습니다",
    "admin.err.invalid_policy": "정책이 올바르지 않습니다",
    "admin.err.not_found": "찾을 수 없습니다",
    "admin.err.conflict": "이미 사용 중인 이름입니다",
    "admin.err.login_taken": "이미 사용 중인 로그인 ID입니다",
    "admin.err.invalid_login": "로그인 ID가 규칙에 맞지 않습니다",
    "admin.err.invalid_name": "이름이 올바르지 않거나 수식처럼 보입니다",
    "admin.err.invalid_role": "역할은 user 또는 admin이어야 합니다",
    "admin.err.unknown_group": "알 수 없는 그룹이거나 루프 그룹입니다",
    "admin.err.delete_failed": "테넌트 데이터를 삭제하지 못했습니다",
  }, 
};

// ── Pure resolution ─────────────────────────────────────────────────────────

/** Map any BCP 47 input ("ko-KR", "en_US") to a shipped locale code, or null. */
export function normalizeLocale(input) {
  if (typeof input !== "string") return null;
  const primary = input.trim().toLowerCase().replace(/_/g, "-").split("-")[0];
  for (const { code } of LOCALES) {
    if (code.toLowerCase() === primary) return code;
  }
  return null;
}

/** Pick the display locale: a stored supported choice wins; else the first supported
 * browser language; else the source locale. */
export function detectLocale(browserLangs, stored) {
  const fromStored = normalizeLocale(stored);
  if (fromStored) return fromStored;
  const list = Array.isArray(browserLangs) ? browserLangs : [browserLangs];
  for (const raw of list) {
    const code = normalizeLocale(raw);
    if (code) return code;
  }
  return SOURCE_LOCALE;
}

/** Replace `{name}` placeholders. Unknown placeholders stay literal (no silent data
 * loss); a null/undefined vars map passes the template through unchanged. */
export function interpolate(template, vars) {
  if (!vars) return template;
  return String(template).replace(/\{(\w+)\}/g, (m, name) =>
    vars[name] === undefined || vars[name] === null ? m : String(vars[name]),
  );
}

/** Translate `key` for `locale`: locale catalog → source (en) catalog → the key itself.
 * Missing translations degrade to English (source), never to a blank. */
export function translate(locale, key, vars) {
  const code = normalizeLocale(locale) ?? SOURCE_LOCALE;
  const template = CATALOGS[code]?.[key] ?? CATALOGS[SOURCE_LOCALE][key] ?? key;
  return interpolate(template, vars);
}

/** Bind a translator for one locale: `const t = makeT(locale); t("login.signIn")`. */
export function makeT(locale) {
  const code = normalizeLocale(locale) ?? SOURCE_LOCALE;
  return (key, vars) => translate(code, key, vars);
}

/** Recency bucket display label via the catalog (helpers return English bucket keys). */
export function localizeRecency(t, bucket) {
  return t(`recency.${bucket}`);
}

/** Locale-aware number formatting (i18n-formatting: explicit Intl locale, never
 * hand-rolled grouping). */
export function formatNumber(locale, value) {
  return new Intl.NumberFormat(normalizeLocale(locale) ?? SOURCE_LOCALE).format(value);
}

/** Locale-aware date/time formatting. `opts` are Intl.DateTimeFormat options; defaults
 * to a short date. */
export function formatDateTime(locale, value, opts = { dateStyle: "medium" }) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(normalizeLocale(locale) ?? SOURCE_LOCALE, opts).format(d);
}

/** Locale-aware string collation (i18n-locale-config: always pass an explicit locale). */
export function collatorFor(locale) {
  return new Intl.Collator(normalizeLocale(locale) ?? SOURCE_LOCALE);
}

/** Stored choice (non-privileged UI preference) — "" when unset/unavailable. */
export function readLocale(storage) {
  try {
    return storage.getItem(LOCALE_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function writeLocale(storage, locale) {
  try {
    storage.setItem(LOCALE_STORAGE_KEY, normalizeLocale(locale) ?? SOURCE_LOCALE);
  } catch {
    /* private mode — the in-memory choice still applies for this page */
  }
}

/** Resolve the page locale from storage + browser preferences. */
export function resolvePageLocale(storage, browserLangs) {
  return detectLocale(browserLangs, readLocale(storage));
}

// ── DOM helpers (browser only) ───────────────────────────────────────────────

/** Translate static HTML: elements carrying data-i18n (text), data-i18n-placeholder,
 * data-i18n-title and data-i18n-aria-label. Text only — catalogs carry no HTML. */
export function applyStaticI18n(root, locale) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  const t = makeT(locale);
  for (const el of root.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.getAttribute("data-i18n"));
  }
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) {
    el.setAttribute("placeholder", t(el.getAttribute("data-i18n-placeholder")));
  }
  for (const el of root.querySelectorAll("[data-i18n-title]")) {
    el.setAttribute("title", t(el.getAttribute("data-i18n-title")));
  }
  for (const el of root.querySelectorAll("[data-i18n-aria-label]")) {
    el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria-label")));
  }
}

/** Set <html lang> and dir from the locale (BCP 47 tag; direction from LOCALES). */
export function setDocumentLocale(doc, locale) {
  const code = normalizeLocale(locale) ?? SOURCE_LOCALE;
  const meta = LOCALES.find((l) => l.code === code) ?? LOCALES[0];
  if (doc?.documentElement) {
    doc.documentElement.lang = HTML_LANG_TAGS[code] ?? code;
    doc.documentElement.dir = meta.dir;
  }
}

/** Populate a <select> with the shipped locales and sync its value. The caller wires
 * `change` → its locale switch. */
export function fillLanguageSelect(select, locale, doc) {
  if (!select) return;
  select.textContent = "";
  for (const l of LOCALES) {
    const opt = doc.createElement("option");
    opt.value = l.code;
    opt.textContent = l.label;
    select.appendChild(opt);
  }
  select.value = normalizeLocale(locale) ?? SOURCE_LOCALE;
}
