import { agentIo } from "./_agentio.js";

async function digest(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))));
}

async function secretOk(given, expected) {
  if (typeof expected !== "string" || !expected.trim()) return false;
  var a = await digest(typeof given === "string" ? given.trim() : "");
  var b = await digest(expected.trim());
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function onRequest(context) {
  var request = context.request;
  var env = context.env;
  if (request.method !== "POST") return new Response("not found", { status: 404 });
  if (!env.AGENT_CONTAINER || !(await secretOk(request.headers.get("X-Runner-Secret"), env.RUNNER_SECRET))) {
    return new Response("not found", { status: 404 });
  }
  return agentIo(env, request);
}
