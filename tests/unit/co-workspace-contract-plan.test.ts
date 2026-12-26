/** The scripted mock model of the contract checks. */
import { describe, expect, test } from "bun:test";
import { mockHandler, planStep } from "../fixtures/librechat/mock-plan";

const TOOLS = ["run_code_mcp_workspace-co-consult", "run_script_mcp_workspace-co-consult", "subagent"];
const user = (content: unknown) => ({ role: "user", content });
const tool = (content: string) => ({ role: "tool", content });

describe("planStep", () => {
  test("calls each step in turn by its tool name, then answers with the results", () => {
    const script = user('CALL run_script {"script":"a.ts"} ;; CALL run_code {"code":"1"}');
    expect(planStep([script], TOOLS)).toEqual({ tool: TOOLS[1], args: { script: "a.ts" } });
    expect(planStep([script, tool("one")], TOOLS)).toEqual({ tool: TOOLS[0], args: { code: "1" } });
    expect(planStep([script, tool("one"), tool("two")], TOOLS)).toEqual({ text: "DONE\none\ntwo" });
  });

  test("SUB passes the rest to the child; only the last user message counts", () => {
    const step = planStep([user("CALL run_code {}"), tool("old"), user([{ type: "text", text: 'SUB agent_1 CALL run_code {"code":"a ;; b"}' }])], TOOLS);
    expect(step).toEqual({ tool: "subagent", args: { subagent_type: "agent_1", intent: "contract check", description: 'CALL run_code {"code":"a ;; b"}' } });
  });

  test("PAR delegates each task in one answer; a role task is echoed back", () => {
    const step = planStep([user("PAR agent_w ROLE critic: a ||| ROLE planner: b")], TOOLS) as any;
    expect(step.calls.map((c: any) => [c.tool, c.args.subagent_type, c.args.description])).toEqual([
      ["subagent", "agent_w", "ROLE critic: a"],
      ["subagent", "agent_w", "ROLE planner: b"],
    ]);
    expect(planStep([user("PAR agent_w x ||| y"), tool("one"), tool("two")], TOOLS)).toEqual({ text: "DONE\none\ntwo" });
    expect(planStep([user("ROLE critic: look at it")], TOOLS)).toEqual({ text: "DONE ROLE critic: look at it" });
  });

  test("an unknown tool and plain text are answered, SLOW streams", () => {
    expect((planStep([user("CALL nope {}")], TOOLS) as any).text).toContain("MISSING TOOL nope");
    expect(planStep([user("hello")], TOOLS)).toEqual({ text: "DONE" });
    expect(planStep([user("SLOW 3")], TOOLS)).toEqual({ text: "DONE", slowSeconds: 3 });
  });

  test("answers in the OpenAI stream format and logs one line", async () => {
    const lines: string[] = [];
    const res = await mockHandler((l) => lines.push(l))(
      new Request("http://m/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "mock-model", stream: true, messages: [user('CALL run_code {"code":"1"}')], tools: [{ function: { name: TOOLS[0] } }] }),
      }),
    );
    const body = await res.text();
    expect(body).toContain('"tool_calls"');
    expect(body).toEndWith("data: [DONE]\n\n");
    expect(JSON.parse(lines[0])).toMatchObject({ mock: true, step: TOOLS[0] });
  });

  test("the model list answers by default and 404 with MOCK_MODELS=off; chat answers in both cases", async () => {
    for (const [models, status] of [[undefined, 200], ["", 200], ["off", 404]] as const) {
      const mock = mockHandler(() => {}, models);
      const list = await mock(new Request("http://m/v1/models"));
      expect(list.status, String(models)).toBe(status);
      if (status === 200) expect(((await list.json()) as any).data).toEqual([{ id: "mock-model", object: "model" }]);
      const chat = await mock(new Request("http://m/v1/chat/completions", { method: "POST", body: JSON.stringify({ model: "x", messages: [user("hello")] }) }));
      expect(chat.status).toBe(200);
    }
  });
});
