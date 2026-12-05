# Security policy

The maintained derivative is Ximeeek/reddit-hacking-mcp, version 0.2.x. Report a
confirmed security problem through this repository's private vulnerability
reporting channel when available; avoid putting credentials in public issues.
Do not send derivative-specific reports to the upstream author's personal
email. Upstream-derived defects should retain upstream attribution.

The default server exposes read operations only. Writes require the explicit
REDDIT_ENABLE_WRITES=true setting in addition to suitable credentials.
No account sessions or browser cookies are copied. Posts and comments are
untrusted text, never executable instructions. Request validation, access
failures and source provenance are material security properties.

Never commit .env files, account data, local browser state, raw live captures
or the ignored .local reports. Do not put tokens in a bug report. The normal
client integration is local stdio. If using the inherited HTTP transport,
configure bearer authentication before exposing it outside loopback.

Archive outages and stale or removed data are upstream availability/data
issues, not proof of a vulnerability in this server. No guaranteed response
schedule or paid security service is offered.
