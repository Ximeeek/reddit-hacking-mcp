#!/usr/bin/env node

declare const __VERSION__: string

// Force stdio mode for CLI/npx usage (unless explicitly overridden)
// A blank value (TRANSPORT_TYPE=) counts as unset, as it does in index.ts.
if ((process.env.TRANSPORT_TYPE ?? "").trim() === "") process.env.TRANSPORT_TYPE = "stdio"

// Handle command line arguments BEFORE any other imports
const args = process.argv.slice(2)

if (args.includes("--version") || args.includes("-v")) {
  console.log(__VERSION__)
  process.exit(0)
}

if (args.includes("--help") || args.includes("-h")) {
  console.log(`
Reddit Hacking Research MCP v${__VERSION__}

Usage: node dist/bin.js [options]

Options:
  -v, --version        Show version number
  -h, --help           Show help

This is an MCP server, not an interactive CLI. In stdio mode (the default here) it
expects an MCP client such as Claude Desktop or Claude Code on stdin/stdout.
  Test interactively: npx @modelcontextprotocol/inspector node dist/bin.js
  Run as HTTP:        TRANSPORT_TYPE=httpStream node dist/bin.js

Environment Variables:
  REDDIT_CLIENT_ID      Reddit API client ID (optional; without it, reads are keyless)
  REDDIT_CLIENT_SECRET  Reddit API client secret (optional, used with the client ID)
  REDDIT_USERNAME       Reddit username (optional, for write operations)
  REDDIT_PASSWORD       Reddit password (optional, for write operations)
  REDDIT_USER_AGENT     Custom user agent (optional)
  REDDIT_AUTH_MODE      Authentication mode: auto, authenticated (default: auto; anonymous is deprecated)
  REDDIT_ENABLE_WRITES  Expose write tools only when true (default: false)
  REDDIT_SAFE_MODE      Spam protection: off, standard, strict (default: standard)
  REDDIT_BOT_DISCLOSURE Bot disclosure footer: auto, off (default: off)
  REDDIT_BOT_FOOTER     Custom bot footer text (optional, used with REDDIT_BOT_DISCLOSURE=auto)
  TRANSPORT_TYPE        Set to httpStream to serve Streamable HTTP at /mcp (default: stdio)
  PORT, HOST            HTTP port and bind address (defaults: 3000, 127.0.0.1)
  OAUTH_ENABLED         Set to true to require a bearer token on HTTP (token from OAUTH_TOKEN)

Specialized in hacking, reversing, kernel drivers and anti-cheat research.
Without OAuth credentials, technical research reads bounded pages from Arctic Shift.
Use research_guide, research_catalog and research_search for curated technical topics.
Archives may lag Reddit; results report coverage and partial matches.

For more information, visit: https://github.com/Ximeeek/reddit-hacking-mcp
`)
  process.exit(0)
}

// Import and start server if not showing version/help
async function main() {
  await import("./index.js")
}

void main().catch((error: unknown) => {
  console.error("[STARTUP_FAILED] Unable to load Reddit MCP entry point.")
  console.error(error instanceof Error ? error.message : "Unexpected startup failure")
  process.exitCode = 1
})
