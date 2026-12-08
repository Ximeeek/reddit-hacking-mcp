# xim3k hub guided setup

The repository includes `xim3k-hub.setup.json` for the desktop hub. It describes
three safe modes without changing the MCP protocol:

- **Archive research** uses `REDDIT_SEARCH_BACKEND=arctic` and needs no credential.
- **Live Reddit · access token** uses an existing Reddit OAuth bearer token.
- **Live Reddit · approved application** uses an approved Reddit client ID and secret.

The values are Reddit OAuth settings with `REDDIT_` names. This MCP does not use
an OpenAI API key, ChatGPT token, browser cookie, or Reddit password for these
read-only research modes. The hub stores entered secrets in its encrypted local
settings and supplies them only to new stdio sessions. `REDDIT_ENABLE_WRITES`
remains disabled by the hub.

`auto` can select OAuth when credentials exist; `reddit` search mode requires
OAuth and never silently falls back to an archive. `arctic` is bounded third-
party archive research and does not prove current Reddit availability. Restart
or reload the AI client after saving a changed MCP environment.

The setup file contains only public labels, mode defaults and validation metadata.
Never commit a real token, client secret, password or machine path.
