/**
 * A small driver for an installed Chrome, over the DevTools protocol, for the contract checks
 * that exist only in the web application (approval cards, sharing, stop, reconnect).
 *
 * It sends no User-Agent of its own: the browser's default is used. It drives the page the way a
 * person does (typing and clicking) and never calls LibreChat from inside the page.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

/** An already installed browser, or "" — nothing is ever downloaded. */
export const findBrowser = (env: Record<string, string | undefined> = process.env): string =>
  [env.CHROME_BIN ?? "", ...CANDIDATES].find((p) => p && existsSync(p)) ?? "";

/** A string as a JavaScript literal that is safe to place inside generated page code. */
function literal(value: string): string {
  return JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export class Page {
  constructor(private readonly browser: Browser, private readonly session: string) {}

  send(method: string, params: object = {}): Promise<any> {
    return this.browser.send(method, params, this.session);
  }

  async eval<T = any>(expression: string): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`page script failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value as T;
  }

  async waitFor(expression: string, timeoutMs = 30_000, what = expression): Promise<any> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const v = await this.eval(expression).catch(() => undefined);
      if (v) return v;
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
      await Bun.sleep(250);
    }
  }

  async goto(url: string): Promise<void> {
    await this.send("Page.navigate", { url });
    await this.waitFor(`document.readyState === "complete"`);
  }

  reload = async () => {
    await this.send("Page.reload");
    await Bun.sleep(500);
    await this.waitFor(`document.readyState === "complete"`);
  };

  /** Focus the element and type into it as keyboard input. */
  async type(selector: string, text: string): Promise<void> {
    await this.waitFor(`!!document.querySelector(${literal(selector)})`);
    await this.eval(`(() => { const e = document.querySelector(${literal(selector)}); e.focus(); e.select?.(); return true; })()`);
    await this.send("Input.insertText", { text });
  }

  async enter(): Promise<void> {
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...key });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  }

  /** The expression for the last visible, enabled control whose label or text matches. */
  private control(pattern: string): string {
    return `(() => {
      const re = new RegExp(${literal(pattern)}, "i");
      const label = (e) => (e.getAttribute("aria-label") || e.innerText || "").trim();
      return [...document.querySelectorAll('button, [role="button"], [role="menuitem"], [role="option"], [role="radio"], [role="combobox"], a')]
        .filter((e) => e.offsetParent !== null && !e.disabled && re.test(label(e))).pop();
    })()`;
  }

  /** Activate the control. */
  async click(pattern: string, timeoutMs = 30_000): Promise<void> {
    const find = this.control(pattern);
    await this.waitFor(`!!(${find})`, timeoutMs, `a control ${pattern}`);
    await this.eval(`(${find}).click()`);
  }

  /** Press and release the mouse at the control, for controls that do not react to `click`. */
  async press(pattern: string, timeoutMs = 30_000): Promise<void> {
    const find = this.control(pattern);
    await this.waitFor(`!!(${find})`, timeoutMs, `a control ${pattern}`);
    const { x, y } = await this.eval(`(() => { const e = ${find}; e.scrollIntoView({ block: "center", inline: "center" });
      const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }

  has(pattern: string): Promise<boolean> {
    return this.eval(`new RegExp(${literal(pattern)}, "i").test(document.body.innerText)`);
  }

  text(): Promise<string> {
    return this.eval("document.body.innerText");
  }
}

export class Browser {
  private nextId = 0;
  private readonly pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private readonly listeners = new Set<(method: string, params: any) => void>();

  private constructor(private readonly ws: WebSocket, private readonly stop: () => void) {
    ws.onmessage = (event) => {
      const m = JSON.parse(String(event.data));
      if (m.method) for (const listener of this.listeners) listener(m.method, m.params);
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result);
    };
  }

  static async launch(bin = findBrowser()): Promise<Browser> {
    if (!bin) throw new Error("no installed Chrome or Chromium");
    const profile = mkdtempSync(join(tmpdir(), "cow-contract-browser-"));
    const proc = Bun.spawn(
      [bin, "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1280,900", "--lang=en-US", "--accept-lang=en-US,en", "about:blank"],
      { stdin: "ignore", stdout: "ignore", stderr: "ignore" },
    );
    const stop = () => {
      proc.kill();
      void proc.exited.then(() => rmSync(profile, { recursive: true, force: true }));
    };
    const portFile = join(profile, "DevToolsActivePort");
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await Bun.sleep(100);
    if (!existsSync(portFile)) {
      stop();
      throw new Error("the browser did not start");
    }
    await Bun.sleep(200);
    const [port, path] = readFileSync(portFile, "utf8").split("\n");
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error("cannot connect to the browser"));
    });
    return new Browser(ws, stop);
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = ++this.nextId;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  /** Listen to one protocol event of any page. Returns the function that stops listening. */
  on(method: string, handler: (params: any) => void): () => void {
    const listener = (name: string, params: any) => name === method && handler(params);
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** A page with its own cookies, so that each person is signed in separately. */
  async newPage(): Promise<Page> {
    const { browserContextId } = await this.send("Target.createBrowserContext");
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(this, sessionId);
    await page.send("Page.enable");
    return page;
  }

  close(): void {
    this.ws.close();
    this.stop();
  }
}
