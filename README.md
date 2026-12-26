# SatWire MCP Server

A zero-dependency [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server for **[SatWire](https://satwire.io)** ([Deutsch](https://satwire.io/de)) — let AI agents permanently publish UTF-8 text messages or SHA-256 document timestamps into the Bitcoin blockchain via `OP_RETURN`, paid over the Lightning Network or on-chain with no account and no API key.

## Why SatWire?

- **No account, no signup, no KYC:** Pay a quoted Lightning invoice (broadcast within seconds) or a one-off Bitcoin address (broadcast after 1 confirmation).
- **Post-Bitcoin Core v30 limits:** Up to **1,000 bytes** of UTF-8 text via API/MCP (and up to **20,000 bytes** browser-encoded WebP images via [satwire.io](https://satwire.io/)).
- **Proof-of-existence timestamping:** Embed any SHA-256 digest permanently in a real Bitcoin transaction, readable by any node or block explorer without SatWire.
- **Message any Bitcoin address:** Optionally attach a dust-validated payment (546 sats for P2PKH/P2SH/P2WPKH, 573 sats for P2WSH/Taproot) in the same transaction ([how it works](https://satwire.io/send-a-message-to-a-bitcoin-address)).
- **Transparent pricing:** Flat **3,000-sat service fee** plus Bitcoin network fee starting at **2 sat/vB**, with automatic refunds on terminal broadcast failure.

## Try Online on Glama

[![DenisDeari/satwire-mcp MCP server](https://glama.ai/mcp/servers/DenisDeari/satwire-mcp/badges/score.svg)](https://glama.ai/mcp/servers/DenisDeari/satwire-mcp)

You can browse the server's tools, check its quality score, and test it online using [MCP Inspector](https://glama.ai/mcp/inspector) via the **[SatWire MCP Server listing on Glama](https://glama.ai/mcp/servers/DenisDeari/satwire-mcp)**.

## Quick Start — Option 1: Zero-Install Remote MCP (`https://satwire.io/mcp`)

Connect directly over **Streamable HTTP** with zero install and no authentication:

```bash
# Claude Code
claude mcp add --transport http satwire https://satwire.io/mcp
```

Or in `mcp.json` (Cursor, VS Code, Windsurf, Antigravity):

```json
{
  "mcpServers": {
    "satwire": {
      "url": "https://satwire.io/mcp"
    }
  }
}
```

## Quick Start — Option 2: Local Stdio (Claude Desktop, Cursor, Windsurf, Antigravity)

Requires **Node.js 18+** (zero external npm dependencies). Add this to your MCP client configuration:

```json
{
  "mcpServers": {
    "satwire": {
      "command": "npx",
      "args": ["-y", "github:DenisDeari/satwire-mcp"]
    }
  }
}
```

Or run locally after cloning:

```bash
git clone https://github.com/DenisDeari/satwire-mcp.git
cd satwire-mcp
node ./bin/satwire-mcp.js
```

## Available Tools

| Tool | Description |
|---|---|
| `satwire_get_limits` | Fetch live byte limits, fee floor/ceiling, 3,000-sat service fee, and Lightning availability from `GET /api/config/limits`. |
| `satwire_estimate_price` | Estimate total satoshi cost for a text message or SHA-256 hash at a chosen `feeRate` (sat/vB) before creating an order. |
| `satwire_create_order` | Create a real order (`POST /api/message-request`) returning a BOLT11 Lightning invoice or one-off Bitcoin address and `requestId`. |
| `satwire_get_order_status` | Poll payment and Bitcoin broadcast status (`GET /api/request-status/:id`), returning `opReturnTxId`, `mempool.space` link, and SatWire permalink. |
| `satwire_list_public_wall` | Read recent public messages etched on-chain via SatWire (`GET /api/wall`). |

## Links

- **Official MCP Registry:** `io.satwire/satwire` (`https://registry.modelcontextprotocol.io/v0/servers?search=satwire`)
- **Live service (English):** <https://satwire.io/>
- **Live service (Deutsch):** <https://satwire.io/de>
- **What is OP_RETURN?:** <https://satwire.io/what-is-op-return>
- **Send a message to a Bitcoin address:** <https://satwire.io/send-a-message-to-a-bitcoin-address>
- **Machine-readable summary (`/llms.txt`):** <https://satwire.io/llms.txt>
- **SatWire backend & frontend source:** <https://github.com/DenisDeari/op_returner>

## License

MIT
