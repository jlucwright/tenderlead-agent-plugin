# TenderLead Grok Build Plugin

Search UK public-sector tender notices, score SME bid readiness across five qualification checks and check UK Procurement Act 2023 thresholds.

Published by Studea Limited. Product: [TenderLead](https://tenderlead.co.uk). Support: hello@tenderlead.co.uk.

## Servers included in `mcp.json`

This plugin declares two read-only MCP entries:

1. **Remote OAuth MCP (`tenderlead`)**: `https://tenderlead.co.uk/mcp` (Streamable HTTP with OAuth 2.1). Exposes account-scoped `get_daily_brief`, `search_tenders` and `get_tender_decision` for signed-in TenderLead accounts.
2. **Zero-setup local stdio MCP (`tenderlead-uk-public`)**: `node ./server/index.mjs` (Node 20 or newer, zero npm dependencies). Requires no TenderLead login or API key and exposes:
   - `search_uk_public_tenders`: GET-only lookup against the public Contracts Finder and Find a Tender OCDS APIs with bounded timeouts and graceful offline handling.
   - `evaluate_bid_no_bid_checklist`: scores supplied tender facts across framework/route access, buyer/sector fit, case-study evidence, deadline/mobilisation capacity and incumbent risk to return `BID`, `REVIEW` or `SKIP`.
   - `explain_uk_procurement_thresholds`: explains Procurement Act 2023 and PPN 023 thresholds (central government vs sub-central, VAT-inclusive valuation rules) with reference to `https://tenderlead.co.uk/bid-no-bid-scoring`.

## Package layout

- `plugin.json` and `.plugin/plugin.json`: Agent Plugins 1.0.0 manifests.
- `mcp.json`: remote Streamable HTTP and local stdio MCP configuration.
- `server/index.mjs`: zero-dependency JSON-RPC 2.0 (`2024-11-05`) stdio MCP server.
- `skills/tenderlead-uk-tenders/SKILL.md`: qualification workflow instructions for compatible agents.
- `SUBMISSION.md`: Grok Build Directory submission notes.
- `tests/grok-plugin.test.mjs`: offline automated tests over stdio with a local HTTP stub server.

## Verification

Run the offline test suite from the repository root with Node 20 or newer:

```sh
node --test integrations/grok-build-plugin/tests/grok-plugin.test.mjs
```

## Licence

MIT applies to these package files (see `LICENSE`). Official notice content remains governed by each source's terms, including Open Government Licence v3.0 for Contracts Finder and Find a Tender notices.
