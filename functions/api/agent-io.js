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
  if (!env.AGENT_CONTAINER) {
    console.warn("agent-io refused: AGENT_CONTAINER is not set on this Pages deployment");
    return new Response("not found", { status: 404 });
  }
  if (!(await secretOk(request.headers.get("X-Runner-Secret"), env.RUNNER_SECRET))) {
    console.warn("agent-io refused: X-Runner-Secret " + (request.headers.get("X-Runner-Secret") ? "does not match RUNNER_SECRET" : "is missing"));
    return new Response("not found", { status: 404 });
  }
  return agentIo(env, request);
}
