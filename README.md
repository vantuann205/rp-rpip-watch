# RP RPIP & pDAO Watch

Open-source, read-only, bilingual (EN/VI) governance companion for Rocket Pool:

1. **Live on-chain pDAO Parameter Inspector** — resolves all 10 `RocketDAOProtocolSettings*` contracts dynamically from immutable `RocketStorage` (`0x1d8f8f00cfa6758d7bE78336684788Fb0ee0Fa46`) on Ethereum mainnet via public CORS-enabled RPCs (`ethereum-rpc.publicnode.com`, `cloudflare-eth.com`, `1rpc.io/eth`), calling **85 Solidity getters** with zero wallet, zero node, and zero backend required.
2. **Guardrail Drift Detection** — compares live mainnet values against verified Solidity `require()` bounds (flagging cases like constructor/initial values such as `megapool.time.before.dissolve = 365 days` vs update `require(10–60 days)`, and `security.members.leave.time = 4 weeks` vs `< 14 days`) and highlights live diffs versus the bundled daily snapshot.
3. **RPIP Lifecycle Status Diffs & Open PRs** — indexes all merged RPIPs (`rocket-pool/RPIPs`), extracts actual `status:` line transitions from git commit diffs, lists open PRs (including PR #393 *pDAO Parameters and Guardrails*), and tags items by stakeholder (`rETH`, `NO`, `RPL`, `pDAO`, `Megapool`, `Smartnode`, `oDAO`, `Security`).
4. **Governance Digest & Feeds** — exports Markdown/JSON governance digests straight from the browser, plus static `/rss.xml`, `/data/rpips.json`, and `/data/pdao.json` updated daily via GitHub Actions.

## Scope & Relationship to Existing Tools

This tool **complements** rather than replaces official Rocket Pool resources:
- [rpips.rocketpool.net](https://rpips.rocketpool.net/) remains the canonical home for full RPIP specification text.
- `rocketpool pdao settings` remains the local Smartnode CLI source for operators running a node.
- [RocketDash](https://rocketdash.net/) and [dao.rocketpool.net](https://dao.rocketpool.net/) handle signaling votes and community governance discussions.

## Development

Requires Node.js 22+ (uses `--experimental-strip-types` for running TypeScript unit tests and the ingestion script without a separate compile step).

```bash
npm install
npm run refresh   # clone rocket-pool/RPIPs + read live mainnet pDAO state
npm test          # unit tests (ABI, parser, guardrails, URL state)
npm run typecheck # tsc --noEmit
npm run check     # astro check
npm run build     # static build to dist/
```

## Licensing

- Source code (`src/`, `scripts/`, `tests/`): **MIT** ([LICENSE](LICENSE))
- Documentation and bilingual annotations: **CC BY 4.0** ([LICENSE-DOCS](LICENSE-DOCS))
- Upstream RPIPs from `rocket-pool/RPIPs`: **CC0 1.0 Universal**

## Credits & Disclaimer

Parameter paths, getter signatures, and guardrail cross-references are derived from [`rocket-pool/rocketpool`](https://github.com/rocket-pool/rocketpool) and open informational PR [`rocket-pool/RPIPs#393`](https://github.com/rocket-pool/RPIPs/pull/393) by `knoshua`. Always verify governance actions against official Rocket Pool contracts and documentation.
