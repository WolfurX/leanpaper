// Private gate for the Pages site while the project is unannounced (2026-10-20).
// Every request needs the cookie `lp_gate` = sha256(GATE_KEY); otherwise a password
// form is served with 401. POST /__gate with the key sets the cookie for 90 days.
// Remove this file (and the GATE_KEY Pages secret) to make the site public again.

interface Env {
  GATE_KEY?: string;
}

const COOKIE = "lp_gate";
const MAX_AGE = 90 * 24 * 3600;

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function cookieValue(header: string | null): string {
  if (!header) return "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return "";
}

const page = (wrong: boolean) => `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>lean paper</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#111;color:#eee;font:16px system-ui}
form{display:grid;gap:12px;width:min(320px,calc(100vw - 32px))}input,button{font:inherit;padding:12px;border-radius:8px;border:1px solid #444;background:#1a1a1a;color:#eee}
button{background:#eee;color:#111;border:0}p{margin:0;color:#999}</style>
<form method="post" action="/__gate"><p>${wrong ? "Wrong key." : "Private."}</p>
<input name="key" type="password" autocomplete="current-password" autofocus required>
<button>Enter</button></form>`;

const gatePage = (status: number, wrong = false) =>
  new Response(page(wrong), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const key = ctx.env.GATE_KEY?.trim();
  if (!key) return new Response("gate key unset", { status: 503, headers: { "cache-control": "no-store" } });
  const want = await sha256Hex(key);
  const url = new URL(ctx.request.url);

  if (ctx.request.method === "POST" && url.pathname === "/__gate") {
    const form = await ctx.request.formData();
    const given = String(form.get("key") ?? "");
    if (!sameString(given, key)) return gatePage(401, true);
    return new Response(null, {
      status: 303,
      headers: {
        location: "/",
        "cache-control": "no-store",
        "set-cookie": `${COOKIE}=${want}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`,
      },
    });
  }

  if (sameString(cookieValue(ctx.request.headers.get("cookie")), want)) {
    const res = await ctx.next();
    const out = new Response(res.body, res);
    out.headers.set("x-robots-tag", "noindex, nofollow");
    return out;
  }
  return gatePage(401);
};
