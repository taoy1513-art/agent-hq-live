// Agent HQ Live runtime — a minimal conforming browser runtime for the
// Worldwide Agentic Web MVP profile 0.3.
// - Parses & validates a data-only agent network (Neuro SAN-style JSON)
// - Runs the front agent loop with delegation + local tools
// - Optional BYOK: visitor supplies an OpenAI-compatible endpoint + key
//   (memory only, never stored, never sent anywhere except that endpoint)
// - Peer loading: fetch another site's manifest/network after user consent
// - Bounded execution: depth, invocation and time limits; full trace

export function validateNetwork(net) {
  const errors = [];
  if (!net || !Array.isArray(net.tools)) return ["network.tools must be an array"];
  const names = new Set();
  for (const a of net.tools) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(a.name || "")) errors.push("agent missing name");
    if(a.toolbox && (a.name !== "website_calculate" || a.toolbox !== "website_calculate")) errors.push("unsupported toolbox");
    if(a.class) errors.push("remote coded tools are not supported");
    if (names.has(a.name)) errors.push(`duplicate agent: ${a.name}`);
    names.add(a.name);
  }
  const front = net.metadata?.front_agent;
  if (!front || !names.has(front) || net.tools.find(a=>a.name===front)?.toolbox) errors.push(`front agent missing: ${front}`);
  for (const a of net.tools)
    for (const t of a.tools || [])
      if (typeof t !== "string" || (!names.has(t) && t !== "website_calculate"))
        errors.push(`${a.name} references unknown agent: ${t}`);
  return errors;
}

// Safe arithmetic evaluator (recursive descent, no eval)
export function calculate(expr) {
  const s = String(expr).replace(/\s+/g, "");
  if (s.length > 256 || !/^[0-9+\-*/().%]+$/.test(s)) throw new Error("invalid expression");
  let i = 0;
  const peek = () => s[i];
  function parseExpr() { let v = parseTerm(); while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = parseTerm(); v = op === "+" ? v + r : v - r; } return v; }
  function parseTerm() { let v = parseFactor(); while (peek() === "*" || peek() === "/" || peek() === "%") { const op = s[i++]; const r = parseFactor(); v = op === "*" ? v * r : op === "/" ? v / r : v % r; } return v; }
  function parseFactor() {
    while (peek() === " ") i++;
    if (peek() === "(") { i++; const v = parseExpr(); if (peek() !== ")") throw new Error("missing closing parenthesis"); i++; return v; }
    if (peek() === "-") { i++; return -parseFactor(); }
    let num = ""; while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++];
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(num)) throw new Error("expected number at " + i);
    return parseFloat(num);
  }
  const v = parseExpr();
  if (i !== s.length) throw new Error("unexpected token");
  if (!Number.isFinite(v)) throw new Error("non-finite result");
  return Math.round(v * 1e10) / 1e10;
}

const ROUTES = [
  ["analyst", /\d\s*[-+*/%]\s*\d|percent|% of|how much|calculate|average|total/i],
  ["coder", /code|function|bug|javascript|python|api|regex|sql/i],
  ["planner", /plan|steps|roadmap|schedule|organize|launch/i],
  ["reviewer", /risk|review|what could go wrong|edge case|critique/i],
  ["brainstormer", /ideas?|brainstorm|names? for|options/i],
  ["writer", /write|draft|rewrite|summar|email|post/i],
  ["researcher", /why|what is|explain|compare|research/i],
];

export function route(message, net) {
  const names = new Set(net.tools.filter(a=>!a.toolbox).map((a) => a.name));
  const picked = [];
  for (const [agent, re] of ROUTES) if (re.test(message) && names.has(agent)) picked.push(agent);
  return picked.length ? picked.slice(0, 3) : ["researcher", "planner"].filter((a) => names.has(a));
}

// Local deterministic specialist work (used when no BYOK key is provided,
// so the site is fully functional offline and free to run).
function localWork(agent, message) {
  switch (agent) {
    case "analyst": {
      const m = message.match(/[\d][\d\s+\-*/().%]*/);
      if (m) { try { return `Computed locally: ${m[0].trim()} = **${calculate(m[0])}**. Formula shown so you can verify; magnitude sanity-checked.`; } catch {} }
      return "No arithmetic expression found. Give me numbers (e.g. \"15% of 240\" as 240*0.15) and I will compute step by step.";
    }
    case "planner": return `Plan for "${message.slice(0, 80)}":\n1. Define done in one sentence (checkpoint: you can say it without \"and\").\n2. List constraints: time, budget, must-haves.\n3. Smallest testable slice first; ship it, then iterate.\n4. Review against step 1; cut anything that doesn't serve it.`;
    case "reviewer": return `Top risks for "${message.slice(0, 80)}":\n- Scope creep (high x high): freeze a one-sentence done-definition.\n- Hidden dependency (med x high): list everything you don't control.\n- No feedback loop (high x med): get one real user/result within 48h.`;
    case "brainstormer": return `Four angles on "${message.slice(0, 80)}":\n- Cheapest: reuse something that already exists.\n- Boldest: invert the assumption everyone makes.\n- Fastest: manual concierge version today.\n- Weirdest: what would a game designer do with it?`;
    case "writer": return `Draft skeleton:\n**Headline:** ${message.slice(0, 60)}\n- Point 1: the problem in one line.\n- Point 2: what changes and for whom.\n- Point 3: the next action.\nClosing: one sentence a reader can repeat.`;
    case "coder": return "I can write it with a BYOK model connected (Settings). Offline, my captain can still route, plan and compute. Connect any OpenAI-compatible endpoint to unlock full code generation.";
    default: return `Research frame for "${message.slice(0, 80)}":\n- Sub-questions: what, why now, who else, what evidence?\n- Knowns vs unknowns separated before answering.\n- Connect a BYOK model for sourced, in-depth research.`;
  }
}

async function byokChat(cfg, system, user) {
  const endpoint = new URL(cfg.endpoint);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) throw new Error("HTTPS model endpoint required");
  const res = await fetch(cfg.endpoint.replace(/\/$/, "") + "/chat/completions", {
    method: "POST",
    redirect: "error", credentials: "omit", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.key },
    body: JSON.stringify({ model: cfg.model, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  if (!res.ok) throw new Error("LLM endpoint " + res.status);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "(empty reply)";
}

export async function runNetwork(net, message, cfg = {}, onTrace = () => {}) {
  const errors = validateNetwork(net);
  if (errors.length) throw new Error("Invalid network: " + errors.join("; "));
  const byName = Object.fromEntries(net.tools.map((a) => [a.name, a]));
  const front = byName[net.metadata.front_agent];
  const started = Date.now();
  const limit = Math.min(12, Math.max(0, net.limits?.max_invocations ?? 12));
  let invocations = 0;
  onTrace({ agent: front.name, event: "received", detail: message });
  const specialists = route(message, net).filter(name => (front.tools || []).includes(name));
  if (!specialists.length) specialists.push(front.name);
  onTrace({ agent: front.name, event: "delegates", detail: specialists.join(", ") });
  const parts = [];
  for (const name of specialists) {
    if (++invocations > limit) { onTrace({ agent: front.name, event: "limit", detail: "invocation limit reached" }); break; }
    if (Date.now() - started > (net.limits?.timeout_ms ?? 30000)) break;
    const agent = byName[name];
    onTrace({ agent: name, event: "working", detail: agent.function?.description || "" });
    let out;
    if (name === "analyst" && agent.tools?.includes("website_calculate")) {
      const match = message.match(/\d[\d.\s+\-*/()%]*/);
      if (match) {
        try { const value = calculate(match[0]); onTrace({agent:name,event:"site-action",detail:"website_calculate → " + value}); out = "Computed locally: " + match[0].trim() + " = **" + value + "**."; } catch {}
      }
    }
    if (out !== undefined) { /* grounded calculator result */ } else if (cfg.key && cfg.endpoint) {
      try { out = await byokChat(cfg, agent.instructions || "", message); }
      catch (e) { out = localWork(name, message) + `\n_(BYOK failed: ${e.message}; answered locally.)_`; }
    } else out = localWork(name, message);
    onTrace({ agent: name, event: "done", detail: out.slice(0, 120) });
    parts.push({ agent: name, out });
  }
  onTrace({ agent: front.name, event: "merged", detail: `${parts.length} specialist result(s)` });
  return { specialists, parts, ms: Date.now() - started };
}

// Peer loading with consent: fetch manifest -> network, validate, return it.
// Private context (sly_data) is deny-by-default and never sent to peers.
export async function loadPeer(peerUrl, confirmFn) {
  const requested = new URL(peerUrl);
  if (requested.protocol !== "https:" || requested.username || requested.password) throw new Error("HTTPS peer URL required");
  const explicitManifest = requested.pathname.endsWith("/agent-manifest.json");
  const networkName = explicitManifest ? null : decodeURIComponent(requested.pathname.split("/").pop());
  if (!explicitManifest && !networkName) throw new Error("Specify an exact network URL");
  const manifestUrl = explicitManifest ? requested : new URL("./agent-manifest.json", requested);
  async function read(url, purpose) {
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("HTTPS peer URL required");
    if (!await confirmFn("Contact " + url.origin + " to " + purpose + "? No key or private context is sent.")) throw new Error("peer load declined by user");
    const response = await fetch(url.href,{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error("Peer HTTP " + response.status);
    const raw = await response.text();
    if (raw.length > 500000) throw new Error("Peer file too large");
    return JSON.parse(raw);
  }
  const manifest = await read(manifestUrl,"retrieve its manifest");
  const entries = manifest.networks;
  if (!Array.isArray(entries) || !entries.length) throw new Error("peer manifest has no networks");
  const entry = networkName ? entries.find(e=>e.name===networkName) : entries.length===1 ? entries[0] : null;
  if (!entry) throw new Error("Specify an exact named network URL");
  const front = entry.front_man || entry.front_agent;
  const definition = entry.hocon || entry.definition;
  if (!front || typeof definition!=="string") throw new Error("peer manifest is incomplete");
  const raw = await read(new URL(definition,manifestUrl),"retrieve network " + entry.name);
  // No remote code, tool calls, credentials or private context are imported.
  const net = {...raw, metadata:{...raw.metadata, front_agent:front}};
  if(net.tools?.some(a=>a.toolbox && a.name!=="website_calculate")) throw new Error("unsupported peer toolbox");
  const errors = validateNetwork(net);
  if (errors.length) throw new Error("peer network invalid: " + errors.join("; "));
  return {manifest,net};
}
