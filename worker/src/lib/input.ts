// What the routes accept from a caller: an unsigned argument, a bounded JSON body. A refusal here is a 400 or a 413
// that names the problem; before it, such input reached a decoder, most of it answering 500.
import type { Context } from "hono";
import { reply } from "./log.ts";

/** The most a POST body may weigh: a 1,644 character transaction plus a Turnstile token of up to 2,048 characters. */
export const BODY_MAX = 8_192;

/** An unsigned 64-bit argument, a JSON number or a decimal string; null for anything else. */
export const u64 = (v: string | number | undefined): bigint | null => {
  if (!/^\d+$/.test(String(v ?? ""))) return null;
  const n = BigInt(String(v));
  return n < 1n << 64n ? n : null;
};

/** The JSON object of a POST, or the Response that refuses it: 413 over the size cap, 400 for anything but an object. */
export async function readJson(c: Context): Promise<Record<string, unknown> | Response> {
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > BODY_MAX) return reply({ refusal: "TooLarge", detail: `the body is over ${BODY_MAX} bytes` }, 413);
  const text = await c.req.text();
  // content-length is absent on a chunked body and is the caller's own word, so the text is measured too
  if (text.length > BODY_MAX) return reply({ refusal: "TooLarge", detail: `the body is over ${BODY_MAX} bytes` }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply({ refusal: "BadRequest", detail: "the body is not JSON" }, 400);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return reply({ refusal: "BadRequest", detail: "the body is not a JSON object" }, 400);
  return body as Record<string, unknown>;
}
