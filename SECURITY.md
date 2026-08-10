# Security policy

## Supported deployment model

CodeRAG Console is intended for a trusted, single-user local environment. It executes `git clone`, indexer CLIs, and optionally starts MCP servers for repositories submitted through its UI. Do not expose it directly to the public internet.

If you deploy it behind a network boundary, add authentication and network controls outside the application, restrict outbound access, bind MCP servers to loopback unless deliberately sharing them, and set `CODERAG_CORS_ORIGIN` only to trusted origins.

## Reporting a vulnerability

Please report vulnerabilities privately to the repository maintainers. Do not include secrets, repository URLs, or proof-of-concept details in public issues until a fix is available.
