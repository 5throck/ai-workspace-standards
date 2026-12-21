// Chat slice (Stage 2): history replay before enabling context actions, native SSE
// dispatch with incremental frame parsing, and a Stop that uses ONLY the server-issued
// run ID (`POST /tenants/:id/runs/:runId/cancel`) — the modular UI never guesses the
// active run and never falls back to tenant-wide cancellation. States shown are driven
// by real signals (dispatch headers, stream frames, cancel response, fetch errors).

import { gatewayHeaders } from "./request.js";
import { el, esc } from "./dom.js";
import { createFrameSplitter, parseSseFrame, turnTransition } from "./sse-frames.js";
import { formatTurnActivity } from "../app-helpers.js";
import { mountVoice } from "./voice.js";

export function mountChat(app, container, pnameEl) {
  const tr = app.tr;
  let logEl, activityEl, inputEl, sendBtn, stopBtn, formEl;
  let dispatchSeq = 0;
  let activeTurn = null; // { tenantId, runId, state, controller, bubble }
  let attachmentTurnId = newAttachmentTurnId();
  let pendingAttachments = []; // { id, name, size, uploading }
  let uploadingCount = 0;
  const MAX_ATTACHMENT_FILES = 5;
  const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

  container.textContent = "";
  logEl = el("div", { class: "ws-log", role: "log", "aria-live": "polite", "aria-label": "Conversation" });
  activityEl = el("div", { class: "ws-activity ws-hidden", role: "status" });
  inputEl = el("textarea", { rows: "1", "aria-label": tr("workspace.composerPlaceholder") });
  sendBtn = el("button", { class: "ws-send", type: "submit", text: tr("workspace.send") });
  stopBtn = el("button", { class: "ws-stop ws-hidden", type: "button", text: tr("workspace.stop") });
  const fileInput = el("input", { type: "file", multiple: true, class: "ws-hidden", "aria-hidden": "true", tabindex: "-1" });
  const attachBtn = el("button", { class: "ws-btn icon ws-attach", type: "button", text: "📎" });
  const attachList = el("div", { class: "ws-attachments ws-hidden" });
  formEl = el("form", { class: "ws-composer" });
  const box = el("div", { class: "ws-composer-box" });
  const voiceSlot = el("span", { class: "ws-voice-slot" });
  const tools = el("div", { class: "ws-composer-tools" });
  tools.append(attachBtn, fileInput, el("span", { class: "grow" }), voiceSlot, stopBtn, sendBtn);
  box.append(attachList, inputEl, tools);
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
    if (activeTurn) paintActivity(activeTurn.bubble);
  }

  function renderAttachments() {
    attachList.textContent = "";
    attachList.classList.toggle("ws-hidden", pendingAttachments.length === 0);
    for (const item of pendingAttachments) {
      const chip = el("span", { class: "ws-attach-chip" });
      chip.append(el("span", { class: "ws-attach-name", text: item.name }));
      if (item.uploading) {
        chip.append(el("span", { class: "ws-attach-state", text: "…" }));
      } else {
        const rm = el("button", { type: "button", class: "ws-attach-remove", text: "×" });
        rm.title = tr("workspace.attachmentRemove", { name: item.name });
        rm.setAttribute("aria-label", rm.title);
        rm.addEventListener("click", () => void removeAttachment(item));
        chip.append(rm);
        if (item.error) chip.append(el("span", { class: "ws-attach-state err", text: item.error }));
      }
      attachList.append(chip);
    }
  }

  function refreshBusy() {
    const blocked = Boolean(activeTurn) || uploadingCount > 0;
    sendBtn.disabled = blocked;
    inputEl.disabled = blocked;
    attachBtn.disabled = Boolean(activeTurn);
  }

  async function uploadFiles(files) {
    const team = currentTeam;
    if (!team?.tenantId || activeTurn || files.length === 0) return;
    if (pendingAttachments.length + files.length > MAX_ATTACHMENT_FILES) {
      app.say(tr("workspace.attachmentTooMany"));
      return;
    }
    for (const file of files) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        app.say(tr("workspace.attachmentTooLarge", { name: file.name || "file" }));
        continue;
      }
      const item = { id: null, name: file.name || "file", size: file.size, uploading: true, error: "" };
      pendingAttachments.push(item);
      uploadingCount++;
      refreshBusy();
      renderAttachments();
      try {
        const res = await app.fetchRaw(
          `/tenants/${encodeURIComponent(team.tenantId)}/attachments?turnId=${encodeURIComponent(attachmentTurnId)}&name=${encodeURIComponent(file.name || "file")}`,
          {
            method: "POST",
            headers: gatewayHeaders({ "content-type": "application/octet-stream" }),
            body: file,
          },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (res.status === 401) {
            app.handleAuthError(Object.assign(new Error("auth"), { authExpired: true, status: 401 }));
            pendingAttachments = pendingAttachments.filter((p) => p !== item);
            return;
          }
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        item.id = data.id;
        item.name = data.name ?? item.name;
        item.size = data.size ?? item.size;
        item.uploading = false;
      } catch (err) {
        pendingAttachments = pendingAttachments.filter((p) => p !== item);
        app.say(tr("workspace.attachmentUploadFailed", { error: err?.message ?? tr("common.requestFailed") }));
      } finally {
        uploadingCount--;
        refreshBusy();
        renderAttachments();
      }
    }
  }

  async function removeAttachment(item) {
    const team = currentTeam;
    pendingAttachments = pendingAttachments.filter((p) => p !== item);
    renderAttachments();
    if (team?.tenantId && item.id) {
      try {
        await app.fetchRaw(
          `/tenants/${encodeURIComponent(team.tenantId)}/attachments/${encodeURIComponent(item.id)}?turnId=${encodeURIComponent(attachmentTurnId)}`,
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
  function armActivity(bubble) {
    clearInterval(activityTimer);
    activityTimer = setInterval(() => paintActivity(bubble), 250);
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

  function setBusy(busy) {
    stopBtn.classList.toggle("ws-hidden", !busy || !activeTurn?.runId);
    sendBtn.disabled = busy || uploadingCount > 0;
    inputEl.disabled = busy || uploadingCount > 0;
    attachBtn.disabled = busy;
  }

  // ── team selection: replay history BEFORE enabling context-sensitive actions ──
  async function teamSelected(team) {
    if (team?.tenantId !== currentTeam?.tenantId) {
      pendingAttachments = [];
      attachmentTurnId = newAttachmentTurnId();
      renderAttachments();
    }
    currentTeam = team;
    if (!team) {
      paintPname();
      sayText(tr("workspace.selectSessionHint"));
      return;
    }
    // Switching away detaches the local stream (server keeps the turn running).
    if (activeTurn) {
      try { activeTurn.controller?.abort("team-switch"); } catch { /* already done */ }
      activeTurn = null;
      setBusy(false);
    }
    paintPname();
    logEl.textContent = "";
    const empty = el("div", { class: "ws-empty" }, el("b", { text: tr("workspace.emptyHeading") }));
    const seq = ++dispatchSeq;
    const info = el("div", { class: "ws-note", text: "…" });
    logEl.append(empty, info);
    sendBtn.disabled = true;
    inputEl.disabled = true;
    try {
      const { turns } = await app.api(`/tenants/${encodeURIComponent(team.tenantId)}/history`);
      if (seq !== dispatchSeq || app.state.currentTenantId !== team.tenantId) return; // superseded
      logEl.textContent = "";
      const recent = (turns ?? []).slice(-10).reverse();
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
      if (app.handleAuthError(err)) return;
      if (seq === dispatchSeq) {
        logEl.textContent = "";
        logEl.append(el("div", { class: "ws-alert err", text: tr("workspace.historyUnavailable") }));
      }
    } finally {
      if (seq === dispatchSeq) {
        sendBtn.disabled = false;
        inputEl.disabled = false;
        inputEl.focus();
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
  app.hooks.teamSelected = (team) => void teamSelected(team);
  // Team data refreshed (turns count / status changed): update the header only — the
  // conversation log and its turn states stay intact.
  app.hooks.teamsRefreshed = (team) => {
    if (team && currentTeam && team.tenantId === currentTeam.tenantId) {
      currentTeam = team;
      paintPname();
    }
  };

  // ── dispatch ──────────────────────────────────────────────────────────────
  async function send(message) {
    const team = currentTeam;
    if (!team || !team.tenantId || activeTurn) return;
    if (!message.trim() || uploadingCount > 0) return;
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
    const turn = { tenantId, runId: null, state: "idle", controller, bubble };
    activeTurn = turn;
    setBusy(true);
    armActivity(bubble);
    let fullText = "";
    let terminal = false;
    const transition = (event) => {
      turn.state = turnTransition(turn.state, event);
      if (turn.state === "stopped") appendState(bubble, tr("workspace.stateStopped"));
      else if (turn.state === "disconnected") appendState(bubble, tr("workspace.stateDisconnected"));
      else if (turn.state === "error") appendState(bubble, tr("workspace.stateInterrupted"));
    };
    transition("dispatchStarted");
    bubble.dataset.turnState = turn.state;
    try {
      const res = await app.fetchRaw(`/tenants/${encodeURIComponent(tenantId)}/chat`, {
        method: "POST",
        headers: gatewayHeaders({ "content-type": "application/json" }),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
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
          appendState(bubble, `⚠ ${p.error ?? tr("common.requestFailed")}`);
        } else if (p.type === "done") {
          terminal = true;
          transition("done");
          bubble.dataset.turnState = turn.state;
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
        // Stream ended without a terminal frame: outcome unknown, never claim complete.
        transition("disconnected");
        bubble.dataset.turnState = turn.state;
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
      } else {
        transition("streamError");
        bubble.dataset.turnState = turn.state;
        appendState(bubble, `⚠ ${err?.message ?? tr("common.requestFailed")}`);
      }
    } finally {
      clearInterval(activityTimer);
      activityEl.classList.add("ws-hidden");
      bubble.classList.remove("pending");
      bubble.dataset.turn = "done";
      if (activeTurn === turn) activeTurn = null;
      setBusy(false);
      // Voice loop signals from real turn outcomes: a completed turn speaks the summary
      // (voice-first reveals the full text when speech ends; otherwise reveals at once),
      // any other terminal state stands the loop down.
      if (turn.state === "complete") {
        app.voice?.onTurnDone?.(fullText, () => paintBody(bubble, fullText));
      } else {
        app.voice?.onTurnInterrupted?.();
      }
      if (currentTeam?.tenantId === tenantId) void app.loadTeams();
    }
  }

  // ── Stop: run-scoped cancel only ──────────────────────────────────────────
  stopBtn.addEventListener("click", async () => {
    const turn = activeTurn;
    if (!turn || !turn.runId) return; // no run id = no targeted stop (never fall back)
    stopBtn.disabled = true;
    try {
      await app.api(`/tenants/${encodeURIComponent(turn.tenantId)}/runs/${encodeURIComponent(turn.runId)}/cancel`, { method: "POST" });
      turn.state = turnTransition(turn.state, "cancelled");
      turn.bubble.dataset.turnState = turn.state;
      appendState(turn.bubble, tr("workspace.stateStopped"));
    } catch (err) {
      if (app.handleAuthError(err)) return;
      app.say(`⚠ ${err.message ?? tr("common.requestFailed")}`);
    } finally {
      stopBtn.disabled = false;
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
  });

  paintChrome();
  sayText(tr("workspace.selectSessionHint"));
}
