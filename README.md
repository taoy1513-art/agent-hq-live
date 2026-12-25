# Agent HQ Live — an open agentic website

Entry for the **Open Agentic Web Challenge** (Cognizant, Devpost; $10,000 cash; deadline 2027-01-11 16:00 UTC).

A portable multi-agent headquarters that runs entirely in the visitor's browser:

- `agent-manifest.json` — site manifest: networks, front agent, inference & peer policy
- `agent-network.json` — data-only Neuro SAN-style agent graph (captain + 7 specialists + calculator tool),
  private context (`sly_data`) deny-by-default, execution limits declared
- `runtime.js` — minimal conforming browser runtime: parse/validate, delegation loop, local tools,
  optional BYOK (any OpenAI-compatible endpoint; key in memory only), peer loading with consent, full trace
- `index.html` — the interface: chat, live agent roster, execution trace, BYOK settings, peer loader

Works offline with deterministic local agents (routing, planning, risk review, safe arithmetic);
connect a BYOK model to unlock full LLM specialists. Peer agent sites are fetched, validated and run
in the caller's browser only after explicit consent; keys/private context are never shared.

## Run locally
Any static server, e.g. `python3 -m http.server` then open `index.html`.
Tests: `node test.mjs`.

MIT licensed.
