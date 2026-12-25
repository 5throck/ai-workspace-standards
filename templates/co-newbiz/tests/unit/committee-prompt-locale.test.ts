// Committee prompts on the session locale (ADR-0230 / design
// 2026-12-16-llm-output-locale §4.3 Q4, §5, §6.3, §11.1): every committee.*
// registry entry is localePolicy=request, renders the language directive for
// the session outputLocale (ko vs en — the topic language never overrides),
// and records detail.outputLocale + detail.template on the run-ledger agent.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  PROMPTS,
  TEMPLATES,
  FRAGMENTS,
  type PromptKey,
  type TemplateKey,
} from "../../app/web-next/lib/prompts.generated.ts";
import { renderPrompt, renderFragment } from "../../app/web-next/lib/prompts.ts";
import {
  buildTurnPrompt,
  buildVotePrompt,
  buildConsensusPrompt,
  deterministicTurnCaller,
} from "../../app/web-next/lib/committee-turns.ts";

const COMMITTEE_PROMPTS: PromptKey[] = [
  "committee.position",
  "committee.agenda",
  "committee.minutes",
  "committee.turn",
  "committee.consensus",
  "committee.minutes_turns",
];
const COMMITTEE_TEMPLATES: TemplateKey[] = [
  "committee.position.prompt",
  "committee.agenda.prompt",
  "committee.minutes.prompt",
  "committee.minutes_turns.prompt",
  "committee.turn.prompt",
  "committee.turn.vote",
  "committee.consensus.prompt",
];

describe("committee registry v3 locale policy", () => {
  test("all committee.* prompts are request-locale, Hangul-free system/template/fragments, no allowlist entry", () => {
    const raw = JSON.parse(readFileSync("app/web-next/prompts/prompts.json", "utf8")) as {
      transitionalAllowlist?: Array<{ key: string }>;
      prompts: Array<Record<string, unknown>>;
    };
    expect(raw.transitionalAllowlist).toBeUndefined();
    for (const key of COMMITTEE_PROMPTS) {
      const entry = PROMPTS[key];
      expect(entry.localePolicy).toBe("request");
      expect(entry.system).not.toMatch(/[\uAC00-\uD7A3]/);
    }
    for (const key of COMMITTEE_TEMPLATES) {
      const entry = TEMPLATES[key];
      expect(entry.kind).toBe("user_template");
      expect(entry.template).not.toMatch(/[\uAC00-\uD7A3]/);
    }
    for (const key of Object.keys(FRAGMENTS).filter((k) => k.startsWith("committee."))) {
      expect((FRAGMENTS as Record<string, { text: string }>)[key].text).not.toMatch(/[\uAC00-\uD7A3]/);
    }
  });

  test("renderPrompt resolves the language directive from outputLocale (ko/en) and records ledger detail", () => {
    const ko = renderPrompt("committee.turn.prompt", { outputLocale: "ko", agentKey: "legal-counsel" });
    const en = renderPrompt("committee.turn.prompt", { outputLocale: "en", agentKey: "legal-counsel" });
    const koSys = ko.messages.find((m) => m.role === "system")!.content;
    const enSys = en.messages.find((m) => m.role === "system")!.content;
    expect(koSys).toContain("Korean");
    expect(koSys).not.toContain("Write every narrative value in English");
    expect(enSys).toContain("Write every narrative value in English");
    expect(enSys).not.toContain("Write every narrative value in Korean");
    expect(ko.agent.detail?.outputLocale).toBe("ko");
    expect(en.agent.detail?.outputLocale).toBe("en");
    expect(en.agent.detail?.template).toBe("committee.turn.prompt");
    expect(ko.templateHash).toBe(en.templateHash); // hash over registry source, locale-stable
  });

  test("every committee template renders for both locales with detail.outputLocale and template metadata", () => {
    const perKey: Partial<Record<TemplateKey, Record<string, string | number | boolean>>> = {
      "committee.position.prompt": {
        memberName: "Legal seat",
        topic: "t",
        agendaBlock: "## Agenda issues\n- I1: x",
        ownBlock: "## My previous position (round 1)\nx",
        peersBlock: "## Other members' prior-round positions\nx",
        peers: "risk-officer",
        hasAgenda: true,
        hasOwn: true,
        hasPeers: true,
        responsive: true,
        round: 2,
        namedCount: 1,
      },
      "committee.agenda.prompt": {
        topic: "t",
        material: "m",
        opening: false,
        withPositions: true,
        hasRoster: true,
        roster: "- seat",
      },
      "committee.minutes.prompt": { topic: "t", agenda: "- I1: x", positions: "p" },
      "committee.minutes_turns.prompt": { topic: "t", transcript: "t" },
      "committee.turn.prompt": {
        seatName: "Legal seat",
        topic: "t",
        agenda: "- 1. x",
        transcript: "t",
        roster: "- seat",
        canPropose: true,
        canAsk: true,
        canAnswer: true,
        canRebut: true,
        canConcede: true,
        canAmend: true,
        canPass: true,
        canAccept: true,
        canReserve: true,
        challenge: false,
        guest: false,
        hasAnswering: false,
        answeringLabel: "",
        answeringSeq: 0,
      },
      "committee.turn.vote": {
        seatName: "Legal seat",
        topic: "t",
        agenda: "- 1. x",
        transcript: "t",
        roster: "- seat",
        proposal: "p",
      },
      "committee.consensus.prompt": { chairName: "Chair", topic: "t", agenda: "- 1. x", transcript: "t" },
    };
    for (const key of COMMITTEE_TEMPLATES) {
      for (const locale of ["ko", "en"] as const) {
        const r = renderPrompt(key, { outputLocale: locale, agentKey: "legal-counsel", params: perKey[key]! });
        expect(r.agent.detail?.outputLocale).toBe(locale);
        expect(r.agent.detail?.template).toBe(key);
        expect(r.messages.some((m) => m.role === "user" && m.content.length > 0)).toBe(true);
      }
    }
  });

  test("fragments are English and render on both locales; deterministic turn caller works in en", async () => {
    for (const key of Object.keys(FRAGMENTS).filter((k) => k.startsWith("committee."))) {
      expect(renderFragment(key as never, { outputLocale: "en" }).length).toBeGreaterThan(0);
    }
    const prompt = buildTurnPrompt({
      seat: "legal-counsel",
      topic: "t",
      agenda: [{ id: "I1", title: "안건" }],
      issueIndex: 1,
      live: [],
      allowed: ["propose"],
      seats: ["legal-counsel"],
      outputLocale: "en",
    });
    expect(prompt).toContain("You are 'Legal seat'");
    const consensus = buildConsensusPrompt({
      chair: "process-governance-manager",
      topic: "t",
      agenda: [{ id: "I1", title: "안건" }],
      issueIndex: 1,
      live: [],
      outputLocale: "en",
    });
    expect(consensus).toContain("You are Chair");
    const vote = buildVotePrompt({
      seat: "legal-counsel",
      topic: "t",
      agenda: [{ id: "I1", title: "안건" }],
      issueIndex: 1,
      live: [],
      proposal: "p",
      seats: ["legal-counsel"],
      outputLocale: "en",
    });
    expect(vote).toContain("one-line reason");
    // Deterministic caller stores ProseRef codes (rendered in the session locale by callers).
    const raw = await deterministicTurnCaller()({
      kind: "vote",
      agentKey: "legal-counsel",
      prompt: "#1",
      allowedMoves: ["accept", "reserve"],
      issueIndex: 1,
      issueId: "I1",
      seatTurnNo: 0,
      outputLocale: "en",
    });
    const parsed = JSON.parse(raw) as { utterance: string };
    expect(parsed.utterance).toContain("payload.committee.turns.deterministic");
  });
});
