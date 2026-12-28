// Voice conversation slice (Stage 2): the hands-free loop migrated from the legacy page
// onto the shared pure helpers (voiceTransition / shouldAutoSend / spokenSummary /
// detectVoiceLang from app-helpers.js — the state machine and spoken-summary contracts
// are unchanged and unit-tested there). Browser-native Web Speech API only; half-duplex
// turn-taking; barge-in; the mic never arms by itself on page load (one-button session
// loop); the spoken reply is the <=200-char summary, the full answer stays on screen.

import { el } from "./dom.js";
import { actionIcon } from "./icons.js";
import {
  voiceTransition,
  shouldAutoSend,
  spokenSummary,
  speechRecognitionSupported,
  speechSynthesisSupported,
  detectVoiceLang,
  VOICE_LANGUAGES,
} from "../app-helpers.js";

const TTS_REARM_DEBOUNCE_MS = 250; // TTS audio tails persist past utterance.onend

export function mountVoice(app, container, { setInput, inputEl, submit, hint = null }) {
  const tr = app.tr;
  const w = app.doc.defaultView ?? globalThis;
  const storage = app.storage;
  const supported = speechRecognitionSupported(w) || speechSynthesisSupported(w);

  let voiceEnabled = false;
  try { voiceEnabled = storage.getItem("gw-voice-enabled") === "1"; } catch { /* private mode */ }
  let voiceMode = false;
  let voiceState = "idle";
  let voiceLang = "";
  try { voiceLang = storage.getItem("gw-voice-lang") ?? ""; } catch { /* private mode */ }
  if (!VOICE_LANGUAGES.includes(voiceLang)) voiceLang = detectVoiceLang(w.navigator?.languages ?? [w.navigator?.language ?? "en-US"]);
  if (!VOICE_LANGUAGES.includes(voiceLang)) voiceLang = "ko-KR";
  let recognition = null;
  let recognizing = false;
  let dictateBase = "";
  let rearmTimer = null;
  let pendingReveal = null; // voice-first: full answer held back until the summary is spoken

  const STATUS_KEYS = { idle: "", listening: "workspace.voiceStatusListening", thinking: "workspace.voiceStatusThinking", speaking: "workspace.voiceStatusSpeaking" };
  const statusEl = el("span", { class: "ws-voice-status", "aria-live": "polite" });
  const langSel = el("select", { class: "langSel ws-voice-lang ws-hidden", "aria-label": tr("workspace.voiceLang"), title: tr("workspace.voiceLang") });
  for (const lang of VOICE_LANGUAGES) langSel.append(el("option", { value: lang, text: lang }));
  langSel.value = voiceLang;
  // Action icon (visual-usability design): waveform pictogram + the visible localized
  // label "Voice conversation". The button name stays stable; the active state is
  // exposed with aria-pressed, and the auto-send disclosure is aria-describedby-linked.
  const orbLabel = el("span", { class: "ws-voice-label" });
  const orbBtn = el("button", { class: "ws-btn ws-voice-orb ws-hidden", type: "button", "aria-pressed": "false" });
  orbBtn.append(actionIcon("waveform"), orbLabel);
  if (hint && hint.id) orbBtn.setAttribute("aria-describedby", hint.id);
  container.append(statusEl, langSel, orbBtn);

  function applyVoiceUi() {
    const available = voiceEnabled && supported;
    // Localized copy is re-applied on every paint so a locale switch updates the label,
    // the stable accessible name, the auto-send description and the status text.
    orbLabel.textContent = tr("workspace.voiceConversation");
    orbBtn.setAttribute("aria-label", tr("workspace.voiceConversation")); // stable name
    orbBtn.title = voiceMode ? tr("workspace.voiceOnTitle") : tr("workspace.voiceTitle");
    langSel.setAttribute("aria-label", tr("workspace.voiceLang"));
    langSel.title = tr("workspace.voiceLang");
    if (hint) {
      hint.textContent = tr("workspace.voiceAutoSendHint");
      hint.classList.toggle("ws-hidden", !available);
    }
    statusEl.textContent = STATUS_KEYS[voiceState] ? tr(STATUS_KEYS[voiceState]) : "";
    orbBtn.classList.toggle("ws-hidden", !available);
    langSel.classList.toggle("ws-hidden", !available);
    orbBtn.setAttribute("aria-pressed", voiceMode ? "true" : "false");
    orbBtn.classList.toggle("listening", voiceMode && voiceState === "listening");
    orbBtn.classList.toggle("thinking", voiceMode && voiceState === "thinking");
    orbBtn.classList.toggle("speaking", voiceMode && voiceState === "speaking");
  }

  function dispatchVoice(event) {
    // Conversation mode implies hands-free: transcripts auto-submit while the loop is on.
    voiceState = voiceTransition(voiceState, event, { autoSend: voiceMode, voiceMode });
    applyVoiceUi();
  }

  function stopRecognition() {
    recognizing = false;
    if (recognition) {
      try { recognition.stop(); } catch { /* already stopped */ }
    }
  }

  function startListening() {
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR || !voiceMode) return;
    dispatchVoice("listenStart");
    recognition = new SR();
    recognition.lang = voiceLang;
    recognition.interimResults = true;
    recognition.continuous = false;
    dictateBase = inputEl.value ? `${inputEl.value} ` : "";
    recognition.onresult = (event) => {
      let transcript = "";
      for (const result of event.results) transcript += result[0].transcript;
      const isFinal = event.results[event.results.length - 1]?.isFinal;
      setInput(dictateBase + transcript);
      if (isFinal && transcript.trim()) {
        const shouldSubmit = shouldAutoSend(voiceState, { autoSend: voiceMode });
        dispatchVoice("finalTranscript");
        stopRecognition();
        if (shouldSubmit && app.state.currentTenantId) submit();
        else inputEl.focus();
      }
    };
    recognition.onend = () => {
      recognizing = false;
      // The engine ends after each utterance; keep the loop armed while listening.
      if (voiceMode && voiceState === "listening" && !rearmTimer) {
        rearmTimer = setTimeout(() => {
          rearmTimer = null;
          if (voiceMode && voiceState === "listening") startListening();
        }, 400);
      }
    };
    recognition.onerror = (event) => {
      recognizing = false;
      if (event.error === "no-speech" || event.error === "aborted") return; // benign
      voiceMode = false;
      dispatchVoice("error");
      statusEl.textContent = event.error === "not-allowed" ? tr("workspace.voiceMicDenied") : tr("workspace.voiceError", { error: event.error });
    };
    recognizing = true;
    try { recognition.start(); } catch { /* start() throws if already started — benign race */ }
  }

  function speakReply(text, reveal) {
    pendingReveal = reveal ?? null;
    if (!voiceMode || !w.speechSynthesis || !text) {
      finishSpeech();
      return;
    }
    stopRecognition();
    dispatchVoice("ttsStart");
    w.speechSynthesis.cancel();
    const spoken = spokenSummary(text);
    const Utter = w.SpeechSynthesisUtterance;
    if (!Utter) {
      finishSpeech();
      return;
    }
    const utter = new Utter(spoken);
    utter.lang = voiceLang;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      finishSpeech();
    };
    // Resume + watchdog: Chrome can leave the synth suspended so neither onend nor
    // onerror fires; the watchdog reveals the answer instead of hiding it forever.
    try { w.speechSynthesis.resume?.(); } catch { /* ignore */ }
    const watchdog = setTimeout(() => {
      try { w.speechSynthesis.cancel(); } catch { /* ignore */ }
      finish();
    }, Math.min(90_000, 8_000 + spoken.length * 150));
    utter.onend = () => {
      clearTimeout(watchdog);
      statusEl.textContent = tr("workspace.voiceFullAnswer");
      setTimeout(finish, TTS_REARM_DEBOUNCE_MS);
    };
    utter.onerror = () => {
      clearTimeout(watchdog);
      setTimeout(finish, TTS_REARM_DEBOUNCE_MS);
    };
    w.speechSynthesis.speak(utter);
  }

  // Reveal the full answer exactly once, then re-arm listening when the loop is on.
  function finishSpeech() {
    const reveal = pendingReveal;
    pendingReveal = null;
    reveal?.();
    dispatchVoice("ttsEnd");
    if (voiceMode && voiceState === "listening" && !recognizing) startListening();
  }

  function setVoiceMode(on) {
    if (on === voiceMode) return;
    if (!on) {
      if (w.speechSynthesis) {
        try { w.speechSynthesis.cancel(); } catch { /* ignore */ }
      }
      voiceMode = false;
      stopRecognition();
      // Toggling off while a spoken summary holds the answer back: cancel() may not
      // fire onend — reveal now so the full answer never stays hidden.
      if (pendingReveal) {
        const reveal = pendingReveal;
        pendingReveal = null;
        reveal?.();
      }
      dispatchVoice("modeOff");
      return;
    }
    // Entering while a reply is speaking cancels TTS first (barge-in = exit-while-speaking).
    if (voiceState === "speaking" && w.speechSynthesis) {
      try { w.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    voiceMode = true;
    startListening();
  }

  if (supported) {
    orbBtn.addEventListener("click", () => setVoiceMode(!voiceMode));
    langSel.addEventListener("change", () => {
      voiceLang = langSel.value;
      try { storage.setItem("gw-voice-lang", voiceLang); } catch { /* private mode */ }
      if (voiceMode && voiceState === "listening") {
        stopRecognition();
        startListening();
      }
    });
  }

  const api = {
    supported,
    enabled: () => voiceEnabled,
    setEnabled(on) {
      voiceEnabled = Boolean(on);
      try { storage.setItem("gw-voice-enabled", voiceEnabled ? "1" : "0"); } catch { /* private mode */ }
      if (!voiceEnabled) setVoiceMode(false); // hiding the controls also stops a running loop
      applyVoiceUi();
    },
    language: () => voiceLang,
    setLanguage(code) {
      if (!VOICE_LANGUAGES.includes(code)) return;
      voiceLang = code;
      langSel.value = code;
      try { storage.setItem("gw-voice-lang", voiceLang); } catch { /* private mode */ }
      if (voiceMode && voiceState === "listening") {
        stopRecognition();
        startListening();
      }
    },
    /** Chat hooks: a completed turn speaks the summary then re-arms; anything else
     * (error/stopped/disconnected) stands the loop down rather than staying "thinking". */
    isMode: () => voiceMode,
    /** A turn just left the composer: stop listening (half-duplex), mark thinking. */
    onTurnStarted() {
      if (!voiceMode) return;
      dispatchVoice("sendStart");
      stopRecognition();
      if (w.speechSynthesis) {
        try { w.speechSynthesis.cancel(); } catch { /* ignore */ }
      }
    },
    /** `reveal` is the caller's "paint the full answer now" callback: voice-first holds
     * the detail back until the <=200-char summary is spoken; if voice mode is off the
     * answer is revealed immediately. */
    onTurnDone(answer, reveal) {
      if (!voiceMode) {
        reveal?.();
        return;
      }
      dispatchVoice("turnDone");
      speakReply(answer, reveal);
    },
    onTurnInterrupted() {
      if (voiceState === "thinking" || voiceState === "speaking") dispatchVoice("error");
    },
    stop() {
      setVoiceMode(false);
    },
    refresh() {
      applyVoiceUi();
    },
  };

  applyVoiceUi();
  return api;
}
