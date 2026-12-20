Bun.serve({
  hostname: "0.0.0.0",
  port: 8791,
  async fetch(request) {
    if (!["localhost:8791", "127.0.0.1:8791"].includes(request.headers.get("host") ?? "")) {
      return new Response("Forbidden", { status: 403 });
    }
    const origin = request.headers.get("origin");
    if (origin && !["http://localhost:8791", "http://127.0.0.1:8791"].includes(origin)) {
      return new Response("Forbidden", { status: 403 });
    }
    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.set("Host", "0.0.0.0:8788");
    if (origin) headers.set("Origin", "http://0.0.0.0:8788");
    try {
      return await fetch(`http://host.docker.internal:8788${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
        redirect: "manual",
      });
    } catch {
      return new Response("Dashboard unavailable", { status: 503 });
    }
  },
});
