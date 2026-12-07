const routes = { "/health": () => Response.json({ ok: true }) };
export const log = (event: string) => console.log(JSON.stringify({ event, at: Date.now() }));
export default routes;
