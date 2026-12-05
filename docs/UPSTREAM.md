# Upstream provenance

This independent project derives from
[jordanburke/reddit-mcp-server](https://github.com/jordanburke/reddit-mcp-server),
imported at commit `2d898ab` (upstream version 2.0.3).
The original Git history and MIT copyright notice are retained.

A public GitHub repository cannot have a private fork in its fork network.
This repository therefore began as a private standalone copy with an
`upstream` Git remote. It became public after the initial tests passed and is now named
`reddit-hacking-mcp`. The rename identifies the hacking/security research
specialization; it does not imply endorsement by Reddit or the upstream author.

The inherited npm and container publishing workflows were removed.
`package.json` remains `private: true`; making the GitHub repository public
does not publish an npm package or container.
