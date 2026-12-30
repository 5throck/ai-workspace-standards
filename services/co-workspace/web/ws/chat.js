// Chat slice (Stage 2): history replay before enabling context actions, native SSE
// dispatch with incremental frame parsing, and a Stop that uses ONLY the server-issued
// run ID (`POST /tenants/:id/runs/:runId/cancel`) — the modular UI never guesses the
// active run and never falls back to tenant-wide cancellation. States shown are driven
// by real signals (dispatch headers, stream frames, cancel response, fetch errors).

import { gatewayHeaders } from "./request.js";
import { el, esc } from "./dom.js";
import { actionIcon } from "./icons.js";
import { createFrameSplitter, parseSseFrame, turnTransition } from "./sse-frames.js";
import { formatTurnActivity, replayTurns } from "../app-helpers.js";
import { mountVoice } from "./voice.js";

export function mountChat(app, container, pnameEl) {
  const tr = app.tr;
  let logEl, activityEl, inputEl, sendBtn, stopBtn, formEl;
  let dispatchSeq = 0;
  // View generation: bumped on EVERY team selection (including the empty selection).
  // Async flows capture it at entry; after any await, a stale completion — a team switch,
  // A-B-A included — must never mutate the current team's composer, busy state, activity
  // chip, attachments, draft or status line. Turn ownership is identity
  // (`activeTurn === turn`), not tenant equality, so returning to team A does not
  // re-own team A's detached turn.
  let viewGen = 0;
  // True while THIS view's history replay is in flight: part of the blocked state —
  // composer closed, attach closed, uploads refused (review fix).
  let historyLoading = false;
  let activeTurn = null; // { tenantId, runId, state, controller, bubble }
  let attachmentTurnId = newAttachmentTurnId();
  let pendingAttachments = []; // { id, turnId, name, size, uploading }
  // Per-view upload count: derived from the view-scoped staged list. A team switch
  // replaces pendingAttachments, so in-flight uploads for a DEPARTED team stop blocking
  // the current view's composer the moment the view moves on (their completions still
  // run to the server; they just no longer own this view).
  const uploadsPending = () => pendingAttachments.some((p) => p.uploading);
  const MAX_ATTACHMENT_FILES = 5;
  const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

  container.textContent = "";
  logEl = el("div", { class: "ws-log", role: "log", "aria-live": "polite", "aria-label": "Conversation" });
  activityEl = el("div", { class: "ws-activity ws-hidden", role: "status" });
  inputEl = el("textarea", { rows: "1", "aria-label": tr("workspace.composerPlaceholder") });
  sendBtn = el("button", { class: "ws-send", type: "submit", text: tr("workspace.send") });
  stopBtn = el("button", { class: "ws-stop ws-hidden", type: "button", text: tr("workspace.stop") });
  const fileInput = el("input", { type: "file", multiple: true, class: "ws-hidden", "aria-hidden": "true", tabindex: "-1" });
  // Action icon (visual-usability design): paperclip pictogram (decorative, aria-hidden);
  // the button's localized accessible name comes from paintChrome (workspace.attach).
  const attachBtn = el("button", { class: "ws-btn icon ws-attach", type: "button" });
  attachBtn.append(actionIcon("paperclip"));
  const attachList = el("div", { class: "ws-attachments ws-hidden" });
  // Slice 2 audience hint: visible only while the open team has question retention on.
  const questionsHint = el("div", { class: "ws-questions-hint ws-hidden" });
  formEl = el("form", { class: "ws-composer" });
  const box = el("div", { class: "ws-composer-box" });
  const voiceSlot = el("span", { class: "ws-voice-slot" });
  // Voice-conversation disclosure: localized text explaining that voice conversation
  // automatically sends recognized speech — visible before activation and associated
  // with the voice button through aria-describedby.
  const voiceHint = el("div", { id: "ws-voice-autosend-hint", class: "ws-voice-hint ws-hidden" });
  const tools = el("div", { class: "ws-composer-tools" });
  tools.append(attachBtn, fileInput, el("span", { class: "grow" }), voiceSlot, stopBtn, sendBtn);
  box.append(attachList, questionsHint, inputEl, tools, voiceHint);
  formEl.append(box);
  container.append(logEl, activityEl, formEl);

  function newAttachmentTurnId() {
    return "turn-" + crypto.randomUUID();
  }

  function paintChrome() {
    inputEl.setAttribute("aria-label", tr("workspace.composerPlaceholder"));
    inputEl.placeholder = tr("workspace.composerPlaceholder");
    sendBtn.textContent = tr("workspace.send");
    stopBtn.textContent = tr("workspace.stop");
    attachBtn.title = tr("workspace.attachHint");
    attachBtn.setAttribute("aria-label", tr("workspace.attach"));
    renderAttachments();
    paintQuestionsHint();
    app.voice?.refresh?.(); // localized voice label/status/hint follow the locale
    if (activeTurn) paintActivity(activeTurn.bubble);
  }

  function paintQuestionsHint() {
    const on = currentTeam?.questionsOn === true;
    questionsHint.classList.toggle("ws-hidden", !on);
    if (!on) return;
    // Current governance: a shared team's owner principal is the synthetic group:<id>,
    // so a password-set admin is the authorized retention approver — say so in the UI.
    questionsHint.textContent = currentTeam.teamKind === "shared"
      ? tr("workspace.questionsAudienceShared")
      : tr("workspace.questionsAudience");
  }

  function renderAttachments() {
    // Keyboard focus preservation (file-workflow acceptance): removing a chip must not
    // throw focus to the body — the neighbor chip (or the attach button) takes over.
    const prev = document.activeElement;
    const prevChips = attachList.querySelectorAll(".ws-attach-chip");
    const focusIdx = attachList.contains(prev) ? [...prevChips].indexOf(prev.closest(".ws-attach-chip")) : -1;
    attachList.textContent = "";
    attachList.classList.toggle("ws-hidden", pendingAttachments.length === 0);
    for (const item of pendingAttachments) {
      const chip = el("span", { class: "ws-attach-chip" });
      if (item.uploading) chip.setAttribute("aria-busy", "true");
      chip.append(el("span", { class: "ws-attach-name", text: item.name }));
      // File-workflow design states — Waiting / Uploading / Ready / Failed as TEXT
      // (meaning survives without color); the indeterminate indicator is decorative.
      const stateText =
        item.uploading ? tr("workspace.attachmentStateUploading")
        : item.waiting ? tr("workspace.attachmentStateWaiting")
        : item.error ? tr("workspace.attachmentStateFailed")
        : item.id ? tr("workspace.attachmentStateReady")
        : tr("workspace.attachmentStateWaiting");
      chip.append(el("span", { class: `ws-attach-state${item.uploading ? " busy" : ""}`, text: stateText }));
      if (item.error) chip.append(el("span", { class: "ws-attach-error", text: item.error }));
      if (item.error && item.file) {
        const retry = el("button", { type: "button", class: "ws-attach-retry", text: "↻", "aria-label": tr("workspace.attachmentRetry", { name: item.name }), title: tr("workspace.attachmentRetry", { name: item.name }) });
        retry.addEventListener("click", () => void retryAttachment(item));
        chip.append(retry);
      }
      if (!item.uploading && !item.waiting) {
        const rm = el("button", { type: "button", class: "ws-attach-remove", text: "×" });
        rm.title = tr("workspace.attachmentRemove", { name: item.name });
        rm.setAttribute("aria-label", rm.title);
        rm.addEventListener("click", () => void removeAttachment(item));
        chip.append(rm);
      }
      attachList.append(chip);
    }
    if (pendingAttachments.length > 0) {
      // Ready count lives in the live status region: state changes announce without
      // repeating byte counts (file-workflow acceptance).
      const ready = pendingAttachments.filter((p) => p.id).length;
      attachList.append(el("span", { class: "ws-attach-count", role: "status", text: tr("workspace.attachReadyCount", { ready, total: pendingAttachments.length }) }));
    }
    if (focusIdx >= 0) {
      const chipEls = attachList.querySelectorAll(".ws-attach-chip");
      const target = chipEls[Math.min(focusIdx, chipEls.length - 1)];
      if (target) (target.querySelector("button") ?? target).focus?.();
      else attachBtn.focus();
    }
  }

  function refreshBusy() {
    // History loading is part of the blocked state (review fix): any recomputation —
    // including a same-view upload settling — keeps the composer closed while the
    // history replay is unresolved, and attach stays closed so no upload can start
    // against a log that is about to be wiped. The DRAFT stays editable during staging
    // (file-workflow design): only SEND is closed by pending uploads / unresolved
    // failures.
    const blocked = Boolean(activeTurn) || uploadsPending() || historyLoading;
    sendBtn.disabled = blocked || unresolvedFailures();
    inputEl.disabled = blocked;
    attachBtn.disabled = Boolean(activeTurn) || historyLoading;
  }

  const unresolvedFailures = () => pendingAttachments.some((p) => p.error);

  async function uploadFiles(files) {
    const team = currentTeam;
    const gen = viewGen; // the tenant/turn ids below are snapshotted; a later switch
    // detaches the in-flight uploads — their completions must not paint this view.
    if (!team?.tenantId || activeTurn || historyLoading || files.length === 0) return;
    // Immutable batch id: EVERY file of this pick stages under the SAME turn id. A team
    // switch mid-batch rotates attachmentTurnId for the NEW view, but this batch's
    // remaining uploads (and each file's removal) keep the id they were staged with.
    const batchTurnId = attachmentTurnId;
    if (pendingAttachments.length + files.length > MAX_ATTACHMENT_FILES) {
      app.say(tr("workspace.attachmentTooMany"));
      return;
    }
    const batch = [];
    for (const file of files) {
      // Per-iteration ownership (review fix): the uploads are sequential, so a team
      // switch between two files would otherwise push the NEXT file into the NEW team's
      // staged list and upload it to the OLD tenant under the old batch id. Re-check the
      // generation before each iteration; remaining picks are dropped (the server's
      // staging TTL reaps a half-uploaded batch).
      if (gen !== viewGen) break;
      if (file.size > MAX_ATTACHMENT_BYTES) {
        // Oversize: a FAILED row with localized size guidance — visible, removable, or
        // re-selectable (file-workflow design). The draft and other uploads are intact.
        pendingAttachments.push({ id: null, turnId: batchTurnId, name: file.name || "file", size: file.size, uploading: false, waiting: false, error: tr("workspace.attachmentTooLarge", { name: file.name || "file" }), file: null });
        renderAttachments();
        continue;
      }
      // The selected File object stays in browser memory for THIS upload attempt only
      // (retry needs it); it is released on settlement, removal, or view teardown.
      const item = { id: null, turnId: batchTurnId, name: file.name || "file", size: file.size, uploading: false, waiting: true, error: "", file };
      pendingAttachments.push(item);
      batch.push(item);
    }
    refreshBusy();
    renderAttachments();
    for (const item of batch) {
      if (gen !== viewGen) break;
      item.waiting = false;
      item.uploading = true;
      renderAttachments();
      await uploadItem(item, gen);
    }
  }

  /** One staging attempt for a single attachment row. Failures keep the row VISIBLE
   * (Failed state + guidance + retry); nothing is painted on the global status line —
   * a stale attempt marks only its own (already detached) row. Ready is set ONLY after
   * the server returns the staged id. */
  async function uploadItem(item, gen) {
    const tenantId = currentTeam?.tenantId;
    if (!tenantId || !item.file) {
      item.uploading = false;
      return;
    }
    refreshBusy();
    renderAttachments();
    try {
      const res = await app.fetchRaw(
        `/tenants/${encodeURIComponent(tenantId)}/attachments?turnId=${encodeURIComponent(item.turnId)}&name=${encodeURIComponent(item.name)}`,
        {
          method: "POST",
          headers: gatewayHeaders({ "content-type": "application/octet-stream" }),
          body: item.file,
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          // Guard the OLD 401 (review fix): a departed team's upload discovering
          // revocation-as-401 must not sign the CURRENT session out — the live view's
          // own requests handle genuine expiry.
          if (gen === viewGen) {
            app.handleAuthError(Object.assign(new Error("auth"), { authExpired: true, status: 401 }));
            pendingAttachments = pendingAttachments.filter((p) => p !== item);
            renderAttachments();
          }
          return;
        }
        item.uploading = false;
        item.error = String(data.error ?? `HTTP ${res.status}`);
      } else {
        item.id = data.id;
        item.name = data.name ?? item.name;
        item.size = data.size ?? item.size;
        item.uploading = false;
        item.error = "";
        item.file = null; // settled — release the retained File object
      }
    } catch (err) {
      // Connection failure (or unavailable staging): localized row guidance.
      item.uploading = false;
      item.error = err?.message ?? tr("common.requestFailed");
    } finally {
      // A stale attempt's teardown must not recompute the CURRENT view's busy state:
      // it would re-enable the composer mid-history-load or in the parked empty state.
      if (gen === viewGen) {
        refreshBusy();
        renderAttachments();
      }
    }
  }

  /** Explicit retry (file-workflow design): re-stages the retained File object. */
  async function retryAttachment(item) {
    if (!item.file || item.uploading || item.waiting) return;
    const gen = viewGen;
    item.error = "";
    item.uploading = true;
    renderAttachments();
    await uploadItem(item, gen);
  }

  async function removeAttachment(item) {
    const team = currentTeam;
    pendingAttachments = pendingAttachments.filter((p) => p !== item);
    // Removing an unresolved failure RE-ARMS Send (file-workflow design: the explicit
    // removal decision resolves the gate).
    refreshBusy();
    renderAttachments();
    if (team?.tenantId && item.id) {
      try {
        await app.fetchRaw(
          `/tenants/${encodeURIComponent(team.tenantId)}/attachments/${encodeURIComponent(item.id)}?turnId=${encodeURIComponent(item.turnId ?? attachmentTurnId)}`,
          { method: "DELETE", headers: gatewayHeaders() },
        );
      } catch {
        /* best effort; the server expires unused uploads */
      }
    }
  }

  attachBtn.addEventListener("click", () => {
    if (currentTeam && !activeTurn) fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = "";
    void uploadFiles(files);
  });
  app.onRerender(() => {
    paintChrome();
    paintPname();
  });

  function sayText(message) {
    logEl.textContent = "";
    logEl.append(el("div", { class: "ws-empty" }, el("b", { text: message })));
  }

  function paintActivity(bubble) {
    if (!bubble || bubble.dataset.turn !== "active") {
      activityEl.classList.add("ws-hidden");
      return;
    }
    const started = Number(bubble.dataset.startedAt || Date.now());
    activityEl.textContent = "⏳ " + formatTurnActivity((Date.now() - started) / 1000, bubble.dataset.tool || "");
    activityEl.classList.remove("ws-hidden");
  }
  let activityTimer = null;
  let activityOwner = null; // the turn that armed the current timer slot
  function armActivity(turn) {
    stopActivitySlot();
    activityOwner = turn;
    activityTimer = setInterval(() => paintActivity(turn.bubble), 250);
  }
  function stopActivitySlot() {
    clearInterval(activityTimer);
    activityTimer = null;
    activityOwner = null;
    activityEl.classList.add("ws-hidden");
  }
  // Clear the slot only when it still belongs to `turn`: a stale turn's completion must
  // not kill a newer turn's timer or hide its busy chip.
  function clearActivity(turn) {
    if (activityOwner !== turn) return;
    stopActivitySlot();
  }

  function displayName(team) {
    return team.name || (team.status === "failed" ? tr("teams.failedTeam") : tr("workspace.newTeam"));
  }
  let currentTeam = null;
  function paintPname() {
    if (!currentTeam) {
      pnameEl.textContent = "";
      return;
    }
    // Own template on innerHTML — the name is escaped (catalog key workspace.projectLine).
    pnameEl.innerHTML = tr("workspace.projectLine", { name: esc(displayName(currentTeam)), turns: currentTeam.sessions ?? 0 });
  }

  function paintBody(bubble, text) {
    bubble.classList.remove("pending");
    appendState(bubble, "");
    // text lives in a dedicated span before the state span
    let body = bubble.querySelector(".body");
    if (!body) {
      body = el("span", { class: "body" });
      bubble.prepend(body);
    }
    body.textContent = text;
    logEl.scrollTop = logEl.scrollHeight;
  }

  function addBubble(role, text = "") {
    const node = el("div", { class: `ws-msg ${role}`, text });
    logEl.append(node);
    logEl.scrollTop = logEl.scrollHeight;
    return node;
  }

  function appendState(bubble, label) {
    let state = bubble.querySelector(".state");
    if (!label) {
      state?.remove();
      return;
    }
    if (!state) {
      state = el("span", { class: "state" });
      bubble.append(state);
    }
    state.textContent = label;
  }

  // Copy for completed answers (usability design delivery order 2): binds the finished
  // text at completion time — never module state. Success is announced ACCESSIBLY
  // (review fix 3): the fixed live status region speaks it and the button's accessible
  // name updates; failure is announced too, never silent.
  function addCopyAnswer(bubble, text) {
    const btn = el("button", { type: "button", class: "ws-btn ws-copy-answer", text: tr("workspace.copyAnswer") });
    btn.setAttribute("aria-label", tr("workspace.copyAnswer"));
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = tr("workspace.copied");
        btn.setAttribute("aria-label", tr("workspace.copied"));
        app.say(tr("workspace.copied"));
        window.setTimeout(() => {
          btn.textContent = tr("workspace.copyAnswer");
          btn.setAttribute("aria-label", tr("workspace.copyAnswer"));
        }, 1500);
      } catch {
        app.say(tr("common.requestFailed"));
      }
    });
    bubble.append(btn);
  }

  function setBusy(busy) {
    stopBtn.classList.toggle("ws-hidden", !busy || !activeTurn?.runId);
    sendBtn.disabled = busy || uploadsPending() || unresolvedFailures() || historyLoading;
    inputEl.disabled = busy || historyLoading;
    attachBtn.disabled = busy || historyLoading;
  }

  // ── team selection: replay history BEFORE enabling context-sensitive actions ──
  async function teamSelected(team) {
    // Same selection is IDEMPOTENT (review fix) for a genuine same-TEAM replay only:
    // re-clicking the open team must not bump the view generation — in-flight uploads
    // and the live turn of THIS view keep their ownership, so their completions still
    // refresh the UI, and the running stream is not detached. A null selection NEVER
    // idempotent-skips (fresh-account boot fix): the composer must park and the select
    // hint must paint every time the empty state arrives. History replay stays
    // superseded-guarded for genuine switches only.
    if (team && currentTeam && team.tenantId === currentTeam.tenantId) return;
    const gen = ++viewGen;
    if (team?.tenantId !== currentTeam?.tenantId) {
      pendingAttachments = [];
      attachmentTurnId = newAttachmentTurnId();
      renderAttachments();
    }
    currentTeam = team;
    paintQuestionsHint();
    // Switching away — or to the empty selection — detaches the local stream (the server
    // keeps the turn running). Voice stands down here, at the switch, never from a stale
    // completion.
    if (activeTurn) {
      const stale = activeTurn;
      activeTurn = null;
      // Browser reconnect: a departed view's recovery polling stops and can never paint
      // the next team's view (callbacks also re-check view generation + activeTurn).
      try { stale.recoveryAbort?.(); } catch { /* not recovering */ }
      stale.recoveryAbort = null;
      try { stale.controller?.abort("team-switch"); } catch { /* already done */ }
      clearActivity(stale);
      setBusy(false);
      app.voice?.onTurnInterrupted?.();
    }
    paintPname();
    logEl.textContent = "";
    if (!team) {
      // Empty selection: park the view — transcript cleared above, composer disabled.
      historyLoading = false;
      sayText(tr("workspace.selectSessionHint"));
      sendBtn.disabled = true;
      inputEl.disabled = true;
      attachBtn.disabled = true;
      return;
    }
    const empty = el("div", { class: "ws-empty" }, el("b", { text: tr("workspace.emptyHeading") }));
    const seq = ++dispatchSeq;
    const info = el("div", { class: "ws-note", text: "…" });
    logEl.append(empty, info);
    // Pending history is part of the blocked state (review fix): refreshBusy — not a
    // hand-painted disable — holds the composer AND attach closed, so no upload can be
    // staged against a log that is about to be wiped, and no recomputation (e.g. a
    // same-view upload settling) can re-enable anything mid-load.
    historyLoading = true;
    refreshBusy();
    try {
      const { turns } = await app.api(`/tenants/${encodeURIComponent(team.tenantId)}/history`);
      if (seq !== dispatchSeq || gen !== viewGen || app.state.currentTenantId !== team.tenantId) return; // superseded
      logEl.textContent = "";
      const recent = replayTurns(turns);
      if (recent.length === 0) {
        const box = el("div", { class: "ws-empty" }, el("b", { text: tr("workspace.emptyHeading") }), el("div", { class: "ws-note", text: tr("workspace.emptySub") }));
        const chips = el("div", { class: "ws-chiprow" });
        for (const [key, promptKey] of [["workspace.chip.analyze", "workspace.chip.analyzePrompt"], ["workspace.chip.plan", "workspace.chip.planPrompt"], ["workspace.chip.research", "workspace.chip.researchPrompt"], ["workspace.chip.review", "workspace.chip.reviewPrompt"]]) {
          chips.append(el("button", { class: "ws-chip", type: "button", text: tr(key), onclick: () => pickChip(tr(promptKey)) }));
        }
        box.append(chips);
        logEl.append(box);
      } else {
        for (const turn of recent) {
          if (turn.finalText) addBubble("assistant", `[#${turn.seq}${turn.actingPrincipal ? ` · ${turn.actingPrincipal}` : ""}] ${turn.finalText}`);
        }
      }
      if (team.status === "provisioning") {
        addBubble("assistant", tr("workspace.preparing"));
      } else if (team.status === "failed") {
        logEl.append(el("div", { class: "ws-alert err", text: tr("workspace.provisioningFailedError", { error: team.error ?? "unknown" }) }));
      }
    } catch (err) {
      // Superseded-before-auth (review fix): a stale history's 401 (e.g. revocation of a
      // departed team surfacing as 401) must never fire the global sign-out — ownership
      // is checked first, and only the CURRENT view's failure acts.
      if (seq !== dispatchSeq || gen !== viewGen) return;
      if (app.handleAuthError(err)) return;
      logEl.textContent = "";
      logEl.append(el("div", { class: "ws-alert err", text: tr("workspace.historyUnavailable") }));
    } finally {
      if (seq === dispatchSeq && gen === viewGen) {
        // History settled: the blocked state recomputes from live inputs — the composer
        // stays disabled while this view's uploads are still in flight.
        historyLoading = false;
        refreshBusy();
        // Never steal focus from an open modal (e.g. the home conversation search dialog
        // opened while this team's history was still loading).
        if (!document.activeElement?.closest?.(".ws-modal-wrap")) inputEl.focus();
      }
    }
  }

  function pickChip(prompt) {
    if (!currentTeam) {
      app.hooks.openNewTeam?.(prompt);
      return;
    }
    inputEl.value = prompt;
    inputEl.focus();
  }

  app.hooks.presetComposer = (prompt) => {
    inputEl.value = prompt;
    inputEl.focus();
  };
  // History-search results hand focus back to the existing composer ("continue in the
  // existing composer") — the conversation and any live turn are untouched.
  app.hooks.focusComposer = () => {
    if (!inputEl.disabled) inputEl.focus();
  };
  app.hooks.teamSelected = (team) => void teamSelected(team);
  // Team data refreshed (turns count / status changed): update the header only — the
  // conversation log and its turn states stay intact.
  app.hooks.teamsRefreshed = (team) => {
    if (team && currentTeam && team.tenantId === currentTeam.tenantId) {
      currentTeam = team;
      paintPname();
      paintQuestionsHint(); // settings dialog changed the team's question-retention opt-in
    }
  };

  // ── dispatch ──────────────────────────────────────────────────────────────
  async function send(message) {
    const team = currentTeam;
    if (!team || !team.tenantId || activeTurn) return;
    // Send requires: a draft, every upload settled AND no unresolved failure (an
    // explicit removal/retry decision) — the submitted turn then carries exactly the
    // attachments shown as ready.
    if (!message.trim() || uploadsPending() || unresolvedFailures()) return;
    const gen = viewGen; // ownership snapshot — a later switch makes every continuation stale
    const tenantId = team.tenantId; // fixed at dispatch — team switch detaches the view
    const attachmentIds = pendingAttachments.filter((a) => a.id).map((a) => a.id);
    const payload = {
      message,
      ...(attachmentIds.length > 0 ? { turnId: attachmentTurnId, attachmentIds } : {}),
    };
    const startedAt = Date.now();
    // Voice-first presentation: while the conversation loop is on, the full answer is
    // held back until the <=200-char summary has been spoken, then revealed on screen.
    const voiceFirst = app.voice?.isMode?.() === true;
    if (voiceFirst) app.voice.onTurnStarted?.();
    inputEl.value = "";
    addBubble("user", message);
    const bubble = addBubble("assistant", "");
    bubble.dataset.turn = "active";
    bubble.dataset.startedAt = String(startedAt);
    bubble.classList.add("pending");
    const controller = new AbortController();
    const turn = { tenantId, runId: null, state: "idle", controller, bubble, message, stopRequested: false, recoveryAbort: null, recoveryEligible: false, cancelSettled: null, stopPendingExit: null };
    activeTurn = turn;
    // A fresh turn always arms an ENABLED Stop (review fix): a stale cancel's finally no
    // longer restores the shared button, so the new turn must initialize it itself.
    stopBtn.disabled = false;
    setBusy(true);
    armActivity(turn);
    let fullText = "";
    let terminal = false;
    const transition = (event) => {
      turn.state = turnTransition(turn.state, event);
      if (turn.state === "stopped") appendState(bubble, tr("workspace.stateStopped"));
      else if (turn.state === "disconnected") appendState(bubble, tr("workspace.stateDisconnected"));
      else if (turn.state === "error") appendState(bubble, tr("workspace.stateInterrupted"));
    };
    // ── Browser reconnect (design 2026-12-28): eligible native browser runs only ─────
    // Started ONLY when the eligible response provided a run id and the response ended
    // without a definitive terminal outcome because of transport loss. Displays
    // "Reconnecting…", keeps the partial output, keeps the exact-run Stop reachable, and
    // polls the read-only recovery endpoint within a bounded budget (plus a prompt retry
    // on the online event). It NEVER submits a prompt, reattaches a file, or restarts a
    // runtime; after Stop or ambiguity it uses the existing explicit recovery path.
    let recoveryDeferred = false;
    const finishRecoveredTurn = (stateName, label, sayText) => {
      if (turn.recoveryAbort) { turn.recoveryAbort(); turn.recoveryAbort = null; }
      turn.state = stateName;
      bubble.dataset.turnState = stateName;
      if (label) appendState(bubble, label);
      bubble.classList.remove("pending");
      bubble.dataset.turn = "done";
      clearActivity(turn);
      setBusy(false);
      if (activeTurn === turn) {
        activeTurn = null;
        // Explicit recovery: restore the original prompt only when the composer is
        // empty (preserve any edits the user started while reconnecting).
        if (!inputEl.value) inputEl.value = message;
      }
      if (sayText) app.say(sayText);
      app.voice?.onTurnInterrupted?.();
    };
    const explicitRecoveryOutcome = () => {
      const label = tr("workspace.stateDisconnected");
      finishRecoveredTurn("disconnected", label, label);
    };
    const beginTurnRecovery = () => {
      recoveryDeferred = true;
      bubble.dataset.turnState = "streaming";
      // Voice-first holds text back while streaming: transport loss stands voice down
      // and reveals the buffered partial snapshot so the visible text is preserved.
      if (voiceFirst && fullText) paintBody(bubble, fullText);
      appendState(bubble, tr("workspace.stateReconnecting"));
      app.say(tr("workspace.stateReconnecting"));
      app.voice?.onTurnInterrupted?.(); // stand voice down on transport loss (never auto-submits)
      const runId = turn.runId;
      const budgetMs = 40_000; // bounded recovery budget (server grace 30s + margin)
      const pollMs = 1200;
      const started = Date.now();
      let finished = false;
      let inFlight = false;
      let timer = null;
      let deadlineTimer = null;
      const pollAbort = new AbortController();
      const owns = () => activeTurn === turn && gen === viewGen && app.state.currentTenantId === tenantId && !turn.stopRequested;
      const stopPolling = () => {
        finished = true;
        if (timer) { clearTimeout(timer); timer = null; }
        if (deadlineTimer) { clearTimeout(deadlineTimer); deadlineTimer = null; }
        window.removeEventListener("online", onOnline);
        try { pollAbort.abort(); } catch { /* already aborted */ }
      };
      turn.recoveryAbort = stopPolling;
      const onOnline = () => { if (!finished && !inFlight && owns()) void poll(); };
      window.addEventListener("online", onOnline);
      const schedule = (ms) => { if (!finished) timer = setTimeout(() => { timer = null; void poll(); }, ms); };
      // Independent recovery deadline: fires even when a status request never settles
      // (budget checks between awaits alone cannot end a hung fetch). It aborts the
      // in-flight request and, only while the original turn still owns the view, takes
      // the explicit recovery path; stale/deadline-late responses are dropped by `finished`.
      const onDeadline = () => {
        deadlineTimer = null;
        if (finished) return;
        if (!owns()) { stopPolling(); return; } // Stop/team switch/new view — never paint
        stopPolling();
        explicitRecoveryOutcome();
      };
      deadlineTimer = setTimeout(onDeadline, budgetMs);
      const reconcile = (body) => {
        const saved = body.answer;
        const savedClip = body.truncated === true || Array.from(saved).length >= 4000;
        let snapshot;
        let note = null;
        if (!fullText) snapshot = saved; // result-only answer: nothing streamed before loss
        else if (saved === fullText) snapshot = fullText;
        else if (saved.length > fullText.length && saved.startsWith(fullText)) snapshot = saved;
        else if (fullText.length > saved.length && fullText.startsWith(saved)) {
          snapshot = fullText; // keep the longer displayed partial; identify the incompleteness
          note = tr("workspace.recoveredKeptPartial");
        } else {
          // Non-prefix divergence: never choose between conflicting texts. Snapshot the
          // visible partial (revealing any buffered voice text) and take explicit recovery.
          if (fullText) paintBody(bubble, fullText);
          explicitRecoveryOutcome();
          return;
        }
        if (savedClip && snapshot === saved && !note) note = tr("workspace.recoveredClipped");
        stopPolling();
        turn.recoveryAbort = null;
        fullText = snapshot;
        paintBody(bubble, snapshot); // snapshot replace — the same text is never appended twice
        bubble.dataset.turnState = "complete";
        turn.state = "complete";
        if (note) appendState(bubble, note);
        addCopyAnswer(bubble, snapshot); // Copy stays available for the displayed result
        bubble.classList.remove("pending");
        bubble.dataset.turn = "done";
        clearActivity(turn);
        setBusy(false);
        // Verified completion (server-confirmed completed run) still owning the selected
        // team view: lets Files show its neutral generation status and refresh once.
        if (activeTurn === turn && gen === viewGen && app.state.currentTenantId === tenantId) {
          app.hooks.turnCompleted?.(tenantId);
        }
        if (activeTurn === turn) activeTurn = null;
        app.say(note ?? tr("workspace.stateRecovered"));
        // Voice: display recovery never speaks the answer or triggers a new submission.
      };
      const poll = async () => {
        if (finished || inFlight) return;
        if (Date.now() - started > budgetMs) { explicitRecoveryOutcome(); return; }
        if (!owns()) { stopPolling(); return; } // new view generation or explicit Stop — never paint
        inFlight = true;
        let body = null;
        let err = null;
        try {
          body = await app.api(`/tenants/${encodeURIComponent(tenantId)}/runs/${encodeURIComponent(runId)}/recovery`, { signal: pollAbort.signal });
        } catch (e) {
          err = e;
        } finally {
          inFlight = false;
        }
        if (finished) return;
        if (!owns()) { stopPolling(); return; } // Stop/detach during the read: suppress recovered text
        if (err) {
          if (err.status === 401) { stopPolling(); turn.recoveryAbort = null; app.handleAuthError(err); return; }
          if (err.status === 403 || err.status === 404 || err.status === 409) { explicitRecoveryOutcome(); return; }
          schedule(pollMs); // transient network failure: keep polling within the budget
          return;
        }
        if (body === null || typeof body !== "object") {
          // A GET without a valid session is redirected to the sign-in page by the gateway
          // gate (non-JSON body) — treat it as session loss with the existing auth handling.
          stopPolling();
          turn.recoveryAbort = null;
          app.handleAuthError(Object.assign(new Error("auth"), { authExpired: true, status: 401 }));
          return;
        }
        if (body.runId !== runId) { schedule(pollMs); return; } // never trust a mismatched response
        if (body.state === "queued" || body.state === "running") { schedule(pollMs); return; }
        if (body.state === "completed") {
          if (typeof body.answer === "string" && body.answer.length > 0) reconcile(body);
          else explicitRecoveryOutcome(); // unavailable (missing row / purged / unknown exit)
          return;
        }
        if (body.state === "failed" || body.state === "cancelled") { explicitRecoveryOutcome(); return; }
        schedule(pollMs);
      };
      void poll();
    };
    transition("dispatchStarted");
    bubble.dataset.turnState = turn.state;
    try {
      const res = await app.fetchRaw(`/tenants/${encodeURIComponent(tenantId)}/chat`, {
        method: "POST",
        headers: gatewayHeaders({ "content-type": "application/json", "x-co-workspace-capabilities": "browser-reconnect" }),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (activeTurn !== turn || gen !== viewGen) {
        // A team switch took the view while the dispatch was in flight: drop the
        // response BEFORE any side effect — including the auth redirect a stale 401
        // (revocation of the departed team) would otherwise trigger (review fix).
        try { await res.body?.cancel(); } catch { /* already aborted */ }
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 401) {
          app.handleAuthError(Object.assign(new Error("auth"), { authExpired: true }));
          return;
        }
        if (res.status === 404) void app.loadTeams();
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      turn.runId = res.headers.get("x-run-id");
      // Recovery is available only when the eligible response advertises it with a run id.
      turn.recoveryEligible = res.headers.get("x-co-workspace-reconnect") === "1" && Boolean(turn.runId);
      if (attachmentIds.length > 0) {
        pendingAttachments = [];
        attachmentTurnId = newAttachmentTurnId();
        renderAttachments();
      }
      transition("dispatchAcknowledged");
      bubble.dataset.turnState = turn.state;
      // Stop is enabled only with a real run ID (never guess the active run).
      stopBtn.classList.toggle("ws-hidden", !turn.runId);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const splitter = createFrameSplitter();
      const handle = (frame) => {
        // Stale SSE callback guard: after a team switch the controller is aborted, but
        // frames already decoded in the microtask queue still arrive here. A stale frame
        // paints nothing — in particular it never re-shows the global activity chip for
        // a departed team's tool event.
        if (activeTurn !== turn) return; // identity ownership — paint nothing when stale
        const evt = parseSseFrame(frame);
        if (evt.kind === "provisioning") {
          appendState(bubble, "⏳ " + evt.note);
          return;
        }
        if (evt.kind === "tool") {
          bubble.dataset.tool = tr("workspace.toolActivity", { name: evt.name });
          paintActivity(bubble);
          return;
        }
        if (evt.kind !== "data") return;
        const p = evt.payload;
        if (p.type === "text" && typeof p.text === "string") {
          // A stopped/cancelled turn keeps its bytes already delivered.
          if (turn.state === "stopped") return;
          fullText += p.text;
          if (!voiceFirst) paintBody(bubble, fullText);
          transition("textDelta");
          bubble.dataset.turnState = turn.state;
        } else if (p.type === "error") {
          terminal = true;
          transition("streamError");
          bubble.dataset.turnState = turn.state;
          // A late stream error landing after an authoritative Stop must not overwrite
          // the Stopped outcome: the transition above already refused to leave "stopped"
          // (only queued/streaming can become error) — paint the error only when it
          // actually landed there (same guard pattern as the failedExit branch).
          if (turn.state === "error") {
            appendState(bubble, `⚠ ${p.error ?? tr("common.requestFailed")}`);
          }
        } else if (p.type === "done") {
          terminal = true;
          // Terminal-frame fallback: a result-only runtime sends no text deltas — use
          // the terminal finalText exactly when nothing streamed (the answer shows
          // once). A turn WITH deltas keeps its streamed text — never append or
          // overwrite with finalText (duplicate guard). A turn the user already
          // STOPPED never receives new bytes from the terminal envelope (review fix):
          // the fallback cannot append after an explicit Stop.
          if (turn.state !== "stopped" && !fullText && typeof p.finalText === "string" && p.finalText) {
            fullText = p.finalText;
            if (!voiceFirst) paintBody(bubble, fullText);
          }
          if (p.exitCode === null || p.exitCode === undefined || typeof p.exitCode !== "number") {
            // Null/missing/malformed exitCode is an UNKNOWN outcome (review fix) —
            // never Number(null)===0 "success": the outcome-unknown interrupted
            // recovery applies (voice stand-down, prompt restore), exactly like an
            // unterminated stream. The delivered bytes above stay on screen.
            transition("disconnected");
            bubble.dataset.turnState = turn.state;
          } else if (p.exitCode !== 0) {
            // Unsuccessful exit: reflect it and preserve the partial output already
            // painted — never claim "complete" for a non-zero exit. A turn the user
            // already cancelled keeps its Stopped label (failedExit cannot fire there).
            // A nonzero exit landing while THIS turn's Stop is still UNSETTLED is kept
            // label-free for now: it may be the kill (SIGTERM) or an independent runtime
            // failure (the cancel could still fail) — neither Stopped nor Failed is
            // authoritative yet. The settled cancel response (or a settled failure)
            // paints the truthful label; Stopped is rendered only for authoritative
            // cancellation and normal completion is untouched.
            if (turn.cancelSettled === "cancelled") transition("cancelled");
            else if (turn.stopRequested && !turn.cancelSettled) turn.stopPendingExit = p.exitCode; // hold
            else transition("failedExit");
            bubble.dataset.turnState = turn.state;
            if (turn.state === "error") {
              appendState(bubble, tr("workspace.stateFailedExit", { code: String(p.exitCode) }));
            }
          } else {
            transition("done");
            bubble.dataset.turnState = turn.state;
          }
        }
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        for (const frame of splitter.push(chunk)) handle(frame);
      }
      const rest = splitter.push("\n\n"); // flush a trailing frame at EOF
      for (const frame of rest) handle(frame);
      if (!terminal && turn.state !== "stopped") {
        if (turn.recoveryEligible && activeTurn === turn && gen === viewGen) {
          beginTurnRecovery(); // eligible run: transport loss → bounded server-side recovery
        } else {
          // Stream ended without a terminal frame: outcome unknown, never claim complete.
          transition("disconnected");
          bubble.dataset.turnState = turn.state;
        }
      }
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        // Team navigation or user abort: completion unknown until reconciled.
        if (!terminal && turn.state !== "stopped") {
          transition("disconnected");
          bubble.dataset.turnState = turn.state;
        }
      } else if (err && err.authExpired) {
        /* handled above — navigating to login */
      } else if (turn.recoveryEligible && !terminal && turn.state !== "stopped" && activeTurn === turn && gen === viewGen) {
        // Transport loss on an ELIGIBLE native browser run: keep the original run's
        // recovery window open (Reconnecting… + bounded polling; never auto-resend).
        beginTurnRecovery();
      } else {
        transition("streamError");
        bubble.dataset.turnState = turn.state;
        appendState(bubble, `⚠ ${err?.message ?? tr("common.requestFailed")}`);
      }
    } finally {
      // A deferred recovery turn is finalized by the recovery loop (or explicit Stop) —
      // the shared chrome (Stop/busy) must stay live for it while reconnecting.
      if (!recoveryDeferred) {
      // Ownership split: only the turn that still owns the view may tear down the
      // SHARED chrome (activity slot, busy state, voice loop, teams refresh). A stale
      // completion after a team switch detaches silently — the switch already parked
      // the composer, timer and voice loop; a newer turn's state is untouchable.
      if (activeTurn === turn) {
        clearActivity(turn);
        setBusy(false);
        // Voice loop signals from real turn outcomes: a completed turn speaks the summary
        // (voice-first reveals the full text when speech ends; otherwise reveals at once),
        // any other terminal state stands the loop down.
        if (turn.state === "complete") {
          if (fullText) addCopyAnswer(bubble, fullText);
          // Verified completion (terminal done frame with exitCode 0) that still owns the
          // selected team view: notify Files (neutral status + one current-dir refresh).
          if (gen === viewGen && app.state.currentTenantId === tenantId) {
            app.hooks.turnCompleted?.(tenantId);
          }
          app.voice?.onTurnDone?.(fullText, () => paintBody(bubble, fullText));
        } else {
          // Voice-first holds text back while streaming — an interruption must still
          // reveal whatever buffered partial output arrived (an interrupted run can have
          // acted before the disconnect, so what arrived must be shown, review fix 1).
          // paintBody clears the state span, so the outcome label is re-applied after.
          if (voiceFirst && fullText) {
            const outcomeLabel = bubble.querySelector(".state")?.textContent ?? "";
            paintBody(bubble, fullText);
            if (outcomeLabel) appendState(bubble, outcomeLabel);
          }
          app.voice?.onTurnInterrupted?.();
          // Explicit recovery: restore the original prompt into the composer for review.
          // Sending stays a deliberate act — nothing is auto-resubmitted. The uploads the
          // service already consumed at dispatch are gone; re-sending requires selecting
          // files again.
          if (!inputEl.value) inputEl.value = message;
        }
        if (currentTeam?.tenantId === tenantId) void app.loadTeams();
      }
      // The turn's own bubble is always finalized (a detached bubble paints nothing).
      bubble.classList.remove("pending");
      bubble.dataset.turn = "done";
      if (activeTurn === turn) activeTurn = null;
      }
    }
  }

  // ── Stop: run-scoped cancel only ──────────────────────────────────────────
  stopBtn.addEventListener("click", async () => {
    const turn = activeTurn;
    if (!turn || !turn.runId) return; // no run id = no targeted stop (never fall back)
    const gen = viewGen;
    stopBtn.disabled = true;
    turn.stopRequested = true;
    const wasRecovering = typeof turn.recoveryAbort === "function";
    if (wasRecovering) turn.recoveryAbort(); // stop polling on explicit Stop; recovered text is suppressed
    // End a recovery window this Stop suppressed — one already open at click time
    // (wasRecovering) or one the killed stream opened afterwards (a queued/streaming
    // cancellation can close the SSE WITHOUT a terminal frame before the delayed ack:
    // on an eligible run that EOF defers the turn into recovery instead of finalizing
    // it). Truthful label: Stopped ONLY for authoritative cancellation; otherwise the
    // held nonzero exit (Failed) or the outcome-unknown disconnected state. Always:
    // partial kept, prompt restored on non-stopped outcomes, controls released — never
    // a hung busy state, never a stale view mutation (the generation/bubble/owner guards
    // at the call sites apply).
    const finalizeSuppressedRecovery = (authoritativeSettled) => {
      if (typeof turn.recoveryAbort === "function") turn.recoveryAbort();
      turn.recoveryAbort = null;
      if (authoritativeSettled) {
        turn.state = "stopped";
        turn.bubble.dataset.turnState = "stopped";
        appendState(turn.bubble, tr("workspace.stateStopped"));
        app.say(tr("workspace.stateStopped"));
      } else if (turn.stopPendingExit !== null) {
        turn.state = "error";
        turn.bubble.dataset.turnState = "error";
        appendState(turn.bubble, tr("workspace.stateFailedExit", { code: String(turn.stopPendingExit) }));
      } else {
        turn.state = "disconnected";
        turn.bubble.dataset.turnState = "disconnected";
        appendState(turn.bubble, tr("workspace.stateDisconnected"));
        if (!inputEl.value) inputEl.value = turn.message ?? "";
      }
      turn.bubble.classList.remove("pending");
      turn.bubble.dataset.turn = "done";
      clearActivity(turn);
      setBusy(false);
      activeTurn = null;
      app.voice?.onTurnInterrupted?.();
    };
    try {
      // The cancel itself is sent regardless of a later switch: the user asked for the
      // server-side run to stop. Only the post-await paint is ownership-guarded — a
      // stale cancel must not write into a view the user has left.
      const body = await app.api(`/tenants/${encodeURIComponent(turn.tenantId)}/runs/${encodeURIComponent(turn.runId)}/cancel`, { method: "POST" });
      // AUTHORITATIVE acknowledgement ONLY: the payload must carry THIS run's id AND the
      // settled "cancelled" state. Missing/malformed/mismatched/non-cancelled payloads are
      // never defaulted to cancellation — they settle the held terminal exit truthfully
      // (Failed), release the controls, and never paint or announce Stopped.
      const authoritative = typeof body?.runId === "string" && body.runId === turn.runId && body?.state === "cancelled";
      const settledState = typeof body?.state === "string" ? body.state : "invalid";
      turn.cancelSettled = authoritative ? "cancelled" : settledState === "failed" ? "failed" : settledState === "completed" ? "completed" : "invalid";
      if (gen === viewGen && turn.bubble.isConnected) {
        if (authoritative) {
          // Authoritative cancellation lands "Stopped" on THIS run's bubble — even when
          // the killed runtime's terminal frame raced the ack, or the stream closed
          // WITHOUT a terminal frame before the ack (EOF-before-ack queued cancellation:
          // its disconnected transition / recovery deferral must not swallow the exact
          // matching cancelled proof). Reconcile this bubble to the authoritative
          // outcome; the view generation above still blocks a team-switched stale ack.
          turn.state = turnTransition(turn.state, "cancelled");
          if (turn.state !== "stopped") turn.state = "stopped"; // authoritative reconciliation
          turn.bubble.dataset.turnState = turn.state;
          appendState(turn.bubble, tr("workspace.stateStopped"));
        } else if (turn.stopPendingExit !== null) {
          // Non-authoritative settlement (already failed / completed on its own, or a
          // malformed / missing / mismatched payload): settle the held nonzero exit
          // truthfully — never Stopped.
          turn.state = turnTransition(turn.state, "failedExit");
          if (turn.state !== "error") turn.state = "error"; // reconcile the held exit truthfully
          turn.bubble.dataset.turnState = turn.state;
          appendState(turn.bubble, tr("workspace.stateFailedExit", { code: String(turn.stopPendingExit) }));
        }
        // A non-held "completed" settlement is the genuine-completion winner: the real
        // answer stays, no Stopped overwrite, controls released by the handler's finally.
        // A suppressed recovery window — opened at click time or afterwards — is
        // finalized (or reconciled) here as well.
        if (activeTurn === turn && (wasRecovering || typeof turn.recoveryAbort === "function")) {
          finalizeSuppressedRecovery(authoritative);
        }
      }
    } catch (err) {
      turn.cancelSettled = "failed";
      // Guard the OLD 401 (review fix): a departed turn's cancel discovering
      // revocation-as-401 must not sign the current session out.
      if (gen === viewGen && app.handleAuthError(err)) return;
      if (gen === viewGen) app.say(`⚠ ${err.message ?? tr("common.requestFailed")}`);
      // A held nonzero exit settles truthfully when the cancel FAILED/timed out
      // (rejected, offline…) — the outcome is the runtime's own failure, never Stopped —
      // even when a silent stream closure already moved the turn to disconnected.
      if (gen === viewGen && turn.stopPendingExit !== null && turn.bubble.isConnected) {
        turn.state = turnTransition(turn.state, "failedExit");
        if (turn.state !== "error") turn.state = "error"; // reconcile the held exit truthfully
        turn.bubble.dataset.turnState = turn.state;
        appendState(turn.bubble, tr("workspace.stateFailedExit", { code: String(turn.stopPendingExit) }));
      }
      // Stop failed while a suppressed recovery window is still open (pre-click recovery
      // or a recovery the killed stream opened afterwards): end it explicitly — partial
      // kept, prompt restored on the non-stopped outcome, controls released.
      if (gen === viewGen && activeTurn === turn && (wasRecovering || typeof turn.recoveryAbort === "function")) {
        finalizeSuppressedRecovery(false);
      }
    } finally {
      // Only the turn that was cancelled restores the shared Stop button (review fix):
      // a stale cancel must not clear the CURRENT turn's cancel-in-flight indicator.
      // A fresh turn re-initializes the button itself when it arms.
      if (activeTurn === turn) stopBtn.disabled = false;
    }
  });

  formEl.addEventListener("submit", (e) => {
    e.preventDefault();
    if (sendBtn.disabled) return;
    void send(inputEl.value);
  });
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!sendBtn.disabled) formEl.requestSubmit();
    }
  });

  // Voice conversation slice: same composer tools + shared per-browser preferences
  // (gw-voice-enabled / gw-voice-lang), handed to the account modal via app.voice.
  app.voice = mountVoice(app, voiceSlot, {
    setInput: (value) => {
      inputEl.value = value;
    },
    inputEl,
    submit: () => {
      formEl.requestSubmit?.();
    },
    hint: voiceHint,
  });

  paintChrome();
  sayText(tr("workspace.selectSessionHint"));
}
