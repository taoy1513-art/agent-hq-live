import { validateNetwork, calculate, route, runNetwork, loadPeer } from "./runtime.js";
import { readFileSync } from "node:fs";
const net = JSON.parse(readFileSync(new URL("./agent-network.json", import.meta.url)));
const manifest = JSON.parse(readFileSync(new URL("./agent-manifest.json", import.meta.url)));
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? "PASS" : "FAIL") + " " + name); };
ok("manifest has network+front agent", manifest.networks[0].front_agent === "captain");
ok("network validates clean", validateNetwork(net).length === 0);
ok("bad network rejected", validateNetwork({ metadata: { front_agent: "x" }, tools: [{ name: "a", tools: ["ghost"] }] }).length >= 2);
ok("calculator precedence", calculate("240*0.15+89") === 125);
ok("calculator parens", calculate("(3+4)*5") === 35);
ok("routing picks analyst+reviewer", JSON.stringify(route("calculate 3*4 and review risks", net)) === JSON.stringify(["analyst", "reviewer"]));
const trace = [];
const r = await runNetwork(net, "Plan a launch and calculate 12*8", {}, (e) => trace.push(e));
ok("run delegates to planner+analyst", r.specialists.includes("planner") && r.specialists.includes("analyst"));
ok("analyst computed 96", r.parts.some((p) => p.out.includes("96")));
ok("trace has delegation+merge", trace.some((e) => e.event === "delegates") && trace.some((e) => e.event === "merged"));
ok("official required manifest fields", manifest.networks[0].front_man==="captain" && manifest.networks[0].hocon==="./agent-network.json");
ok("calculator action is declared and actually invoked", manifest.actions.agentTools.includes("calculate") && trace.some(e=>e.event==="site-action"));
ok("calculator spaces accepted", calculate("12 * (3 + 4)")===84);
for (const expr of ["1abc+2","(1+2","1..2","1/0","1+2)"]) { let rejected=false;try{calculate(expr)}catch{rejected=true}ok("reject malformed "+expr,rejected); }
const originalFetch=globalThis.fetch; const calls=[];
try {
  globalThis.fetch=async(url,opts)=>{calls.push({url,opts}); return new Response(JSON.stringify(url.endsWith("agent-manifest.json") ? {networks:[{name:"first",front_man:"captain",hocon:"./unused.json"},{name:"target",front_man:"captain",hocon:"./target.json"}]} : net));};
  let rejected=false;try{await loadPeer("https://example.test/target",()=>false)}catch{rejected=true}
  ok("declined peer sends no fetch",rejected&&calls.length===0);
  const peer=await loadPeer("https://example.test/target",()=>true);
  ok("peer exact selection + no credentials",calls.length===2&&calls[1].url.endsWith("target.json")&&calls.every(c=>c.opts.credentials==="omit"&&!c.opts.headers)&&peer.net.metadata.front_agent==="captain");
  let absent=false;try{await loadPeer("https://example.test/missing",()=>true)}catch{absent=true}
  ok("unknown peer rejected",absent&&calls.length===3);
} finally {globalThis.fetch=originalFetch;}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
