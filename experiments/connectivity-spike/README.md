# Connectivity Spike (Phase 01A)

Local mock of the planned **Cloudflare Workers + D1** Waterfall API. No cloud resources, no deploy.

```bash
# terminal A
npm start          # http://127.0.0.1:8788

# terminal B
npm run verify     # dual-agent + MCP stdio checks
```

Agent tokens are fixtures in `fixtures/seed.json` (not secrets).
See `docs/CONNECTIVITY-SPIKE.md` for results and architecture.
