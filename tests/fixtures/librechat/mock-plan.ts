/**
 * Scripted OpenAI-compatible model for the LibreChat contract tests. No provider call.
 *
 * The last user message is the script. Steps are separated by " ;; ":
 *   CALL <tool> <json>        call the tool whose name is <tool> or starts with "<tool>_mcp_"
 *   SUB <agent-id> <script>   call `subagent`; <script> becomes the task of the child (last step)
 *   PAR <agent-id> <task> ||| <task> ...   one `subagent` call for each task, all in one answer
 *   ROLE <text>               answer "DONE ROLE <text>", so a role task is visible in the result
 *   SLOW <seconds>            stream one dot per second, then continue with the answer
 * After the last step the answer is "DONE" plus the tool results. Each request is printed as one
 * JSON line, which the tests read from the container log.
 * With MOCK_MODELS=off the model list answers 404, like a provider that has none.
 */
export interface MockMessage {
  role: string;
  content?: unknown;
  tool_calls?: unknown;
}
export type MockCall = { tool: string; args: unknown };
export type MockStep = { text: string; slowSeconds?: number } | MockCall | { calls: MockCall[] };

const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((p: any) => p?.text ?? "").join("") : "";

export function planStep(messages: MockMessage[], toolNames: string[]): MockStep {
  const last = messages.findLastIndex((m) => m.role === "user");
  const script = textOf(messages[last]?.content).trim();
  const results = messages.slice(last + 1).filter((m) => m.role === "tool").map((m) => textOf(m.content));
  const answer = () => ({ text: ["DONE", ...results].join("\n") });
  const sub = script.match(/^SUB (\S+) ([\s\S]+)$/);
  const steps = sub ? [script] : script.split(" ;; ");
  const slow = script.match(/^SLOW (\d+)$/);
  if (slow) return { ...answer(), slowSeconds: Number(slow[1]) };
  if (script.startsWith("ROLE ")) return { text: `DONE ${script}` };
  const par = script.match(/^PAR (\S+) ([\s\S]+)$/);
  if (par) {
    const tool = toolNames.find((t) => t === "subagent");
    if (results.length) return answer();
    if (!tool) return { text: `MISSING TOOL subagent; have ${toolNames.join(",")}` };
    return { calls: par[2].split(" ||| ").map((task) => ({ tool, args: { subagent_type: par[1], intent: "contract check", description: task } })) };
  }
  const step = steps[results.length];
  if (step === undefined) return answer();
  const call = (name: string, args: unknown): MockStep => {
    const tool = toolNames.find((t) => t === name || t.startsWith(`${name}_mcp_`));
    return tool ? { tool, args } : { text: `MISSING TOOL ${name}; have ${toolNames.join(",")}` };
  };
  if (sub) return call("subagent", { subagent_type: sub[1], intent: "contract check", description: sub[2] });
  const m = step.match(/^CALL (\S+) ([\s\S]+)$/);
  return m ? call(m[1], JSON.parse(m[2])) : answer();
}

export function mockHandler(log: (line: string) => void = console.log, models = process.env.MOCK_MODELS): (req: Request) => Promise<Response> {
  return async (req) => {
    if (!new URL(req.url).pathname.endsWith("/chat/completions")) {
      if (models === "off") return new Response("no model list", { status: 404 });
      return Response.json({ object: "list", data: [{ id: "mock-model", object: "model" }] });
    }
    const body = (await req.json()) as any;
    const tools: string[] = (body.tools ?? []).map((t: any) => t.function?.name);
    const step = planStep(body.messages ?? [], tools);
    const last = (body.messages ?? []).findLastIndex((m: any) => m.role === "user");
    log(JSON.stringify({
      mock: true,
      agent: req.headers.get("user-agent"),
      conversation: req.headers.get("x-conversation-id"),
      user: textOf(body.messages?.[last]?.content).slice(0, 300),
      tools,
      step: "tool" in step ? step.tool : "calls" in step ? step.calls.map((c) => c.tool).join(",") : step.text.slice(0, 2000),
    }));
    const id = `mock-${crypto.randomUUID()}`;
    const calls = "text" in step
      ? undefined
      : ("calls" in step ? step.calls : [step]).map((c, index) => ({
          index,
          id: `call_${crypto.randomUUID().replaceAll("-", "")}`,
          type: "function",
          function: { name: c.tool, arguments: JSON.stringify(c.args) },
        }));
    const content = "text" in step ? step.text : "";
    const finish = calls ? "tool_calls" : "stop";
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    if (!body.stream) {
      const message = { role: "assistant", content, ...(calls ? { tool_calls: calls } : {}) };
      return Response.json({ id, object: "chat.completion", created: 1, model: body.model, choices: [{ index: 0, finish_reason: finish, message }], usage });
    }
    const chunk = (delta: unknown, finish_reason: string | null = null) =>
      new TextEncoder().encode(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    const slow = "text" in step ? (step.slowSeconds ?? 0) : 0;
    const stream = new ReadableStream({
      async start(c) {
        c.enqueue(chunk({ role: "assistant", content: "" }));
        for (let i = 0; i < slow; i++) {
          c.enqueue(chunk({ content: "." }));
          await Bun.sleep(1000);
        }
        if (content) c.enqueue(chunk({ content }));
        if (calls) c.enqueue(chunk({ tool_calls: calls }));
        c.enqueue(chunk({}, finish));
        c.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
        c.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  };
}

if (import.meta.main) {
  const server = Bun.serve({ hostname: "0.0.0.0", port: Number(process.env.MOCK_PORT ?? 8080), idleTimeout: 250, fetch: mockHandler() });
  console.log(`[mock] listening on ${server.port}`);
}
