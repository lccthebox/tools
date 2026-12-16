"use strict";
const crypto = require("node:crypto");
const { isIP } = require("node:net");
const { clientAddress, json } = require("./security");

const POLICIES = Object.freeze({ login: { limit: 5, seconds: 900 }, messages: { limit: 30, seconds: 60 } });
const PROJECT_HOST = "oualwikibctxvlscpuyn.supabase.co";

function configuration() {
  try {
    const url = new URL(process.env.SUPABASE_URL || "");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const secret = process.env.TALKFLOW_SESSION_SECRET;
    const environment = process.env.VERCEL_ENV || "development";
    if (url.protocol !== "https:" || url.hostname !== PROJECT_HOST || url.port || url.username || url.password || url.search || url.hash || url.pathname !== "/" || !key || !secret) return null;
    if (!["production", "preview", "development"].includes(environment) || (process.env.VERCEL === "1" && !process.env.VERCEL_ENV)) return null;
    return { url: url.origin, key, secret, environment };
  } catch { return null; }
}

function canonicalAddress(request) {
  const address = clientAddress(request);
  const version = isIP(address);
  if (!version) return null;
  try { return version === 6 ? new URL(`http://[${address}]/`).hostname.slice(1, -1) : address; }
  catch { return null; }
}

function unavailable(response) {
  json(response, 503, { error: { type: "rate_limit_unavailable", message: "안전한 요청 확인을 마치지 못했습니다. 잠시 후 다시 시도해 주세요." } }, { "retry-after": "2" });
  return false;
}

function validDecision(value, scope, environment, policy) {
  return value && typeof value === "object" && !Array.isArray(value)
    && typeof value.allowed === "boolean" && Number.isSafeInteger(value.retry_after)
    && value.scope === scope && value.environment === environment
    && value.limit === policy.limit && value.window_seconds === policy.seconds
    && (value.allowed ? value.retry_after === 0 : value.retry_after >= 1 && value.retry_after <= policy.seconds);
}

// A local cache may only repeat an authoritative DB denial. It never grants quota.
function createSensitiveLimiter({ fetchImpl = (...args) => fetch(...args), readConfiguration = configuration, clock = () => performance.now(), timeoutMs = 2000 } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2000) throw new RangeError("Invalid limiter timeout");
  const denials = new Map();
  return async function reserveSensitiveAttempt(request, response, scope) {
    const policy = POLICIES[scope];
    const config = readConfiguration();
    if (!Object.hasOwn(POLICIES, scope) || !policy || !config) return unavailable(response);
    const address = canonicalAddress(request);
    if (!address) return unavailable(response);
    const bucket = crypto.createHmac("sha256", config.secret).update(`talkflow-rate-v1\0${config.environment}\0${scope}\0${address}`).digest("hex");
    const cacheKey = `${scope}:${config.environment}:${bucket}`;
    const currentTime = clock();
    const deniedUntil = denials.get(cacheKey);
    if (deniedUntil !== undefined && deniedUntil > currentTime) {
      json(response, 429, { error: { type: "rate_limited", message: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요." } }, { "retry-after": String(Math.max(1, Math.ceil((deniedUntil - currentTime) / 1000))) });
      return false;
    }
    denials.delete(cacheKey);
    const controller = new AbortController();
    let timer;
    try {
      const decision = await Promise.race([
        (async () => {
          const reply = await fetchImpl(`${config.url}/rest/v1/rpc/reserve_talkflow_sensitive_rate_limit`, {
            method: "POST", headers: { apikey: config.key, authorization: `Bearer ${config.key}`, "content-type": "application/json" },
            body: JSON.stringify({ p_scope: scope, p_environment: config.environment, p_bucket_hash: bucket }), signal: controller.signal,
          });
          if (!reply.ok) throw new Error("rate_limit_rpc_failed");
          return reply.json();
        })(),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("rate_limit_timeout")); }, timeoutMs); }),
      ]);
      if (!validDecision(decision, scope, config.environment, policy)) return unavailable(response);
      if (decision.allowed) return true;
      for (const [key, expires] of denials) if (expires <= currentTime) denials.delete(key);
      if (denials.size >= 1024) denials.delete(denials.keys().next().value);
      // Include time spent awaiting the RPC conservatively; never start a second local window.
      denials.set(cacheKey, currentTime + decision.retry_after * 1000);
      json(response, 429, { error: { type: "rate_limited", message: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요." } }, { "retry-after": String(decision.retry_after) });
      return false;
    } catch { return unavailable(response); }
    finally { clearTimeout(timer); }
  };
}

module.exports = { createSensitiveLimiter, reserveSensitiveAttempt: createSensitiveLimiter() };
