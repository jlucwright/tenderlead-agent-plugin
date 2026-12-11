# Grok Build Directory Submission Notes

Prepared directory listing details for `tenderlead` (Grok Build Directory, target DR 57). Do not submit externally without explicit owner confirmation.

## Listing metadata

| Field | Value |
| --- | --- |
| Name | TenderLead |
| Slug | `tenderlead` |
| Version | `1.0.0` |
| Publisher | Studea Limited (Company no. 17228961, England and Wales) |
| Contact email | hello@tenderlead.co.uk |
| Homepage | https://tenderlead.co.uk |
| Scoring reference | https://tenderlead.co.uk/bid-no-bid-scoring |
| Licence | MIT |
| Icon | https://tenderlead.co.uk/apple-touch-icon.png |
| Manifest schema | https://agent-plugins.org/schemas/1.0.0/plugin.schema.json |

## Transports and access boundary

- **Zero-setup local stdio server (`node ./server/index.mjs`)**: read-only, zero dependencies on Node 20+, no account credentials required. Uses only GET requests to official UK OCDS endpoints (`contractsfinder.service.gov.uk` and `find-tender.service.gov.uk`) plus deterministic UK qualification and threshold tools.
- **Remote OAuth MCP server (`https://tenderlead.co.uk/mcp`)**: Streamable HTTP with OAuth 2.1 consent for signed-in TenderLead accounts. Exposes read-only account-scoped tools (`get_daily_brief`, `search_tenders`, `get_tender_decision`).
- Every local tool declares `readOnlyHint: true`, `destructiveHint: false` and `idempotentHint: true`. No bid submission, payment collection or account mutation is included.

## Compliance and support links

- Privacy policy: https://tenderlead.co.uk/privacy
- Terms of service: https://tenderlead.co.uk/terms
- Source attribution and licences: https://tenderlead.co.uk/sources
- Legal information: https://tenderlead.co.uk/legal

## Local verification gate

Run `node --test integrations/grok-build-plugin/tests/grok-plugin.test.mjs` before packaging or submitting. Local test passes cover manifest structure, stdio protocol handshake (`2024-11-05`), tool annotations, offline OCDS stub parsing, graceful network failure and zero em dashes. External directory submission and live directory scan remain unexecuted.
