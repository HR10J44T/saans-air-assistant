# Security Policy

## Reporting a vulnerability

Please report security issues **privately** through GitHub's
[private vulnerability reporting](https://github.com/HR10J44T/saans-air-assistant/security/advisories/new).
Do not open a public issue. You can expect an acknowledgement within 72 hours.

## Supported versions

Only the latest commit on `main` (and the GitHub Pages deployment built from it) is supported.

## Security design summary

| Area | Control |
|---|---|
| Secrets | The Gemini key is read from the environment on the server and sent in the `x-goog-api-key` header, never in URLs, logs or responses. On GitHub Pages it is visitor-supplied, held in memory only, and sent only to Google. |
| Input | Whitelist schema validation, numeric bounds, enums, length limits, control-character stripping, 16 KB body cap and content-type enforcement. |
| Output / XSS | Strict CSP (`script-src 'self'`, no inline code). The UI never uses `innerHTML`; all text is set via `textContent`. |
| Prompt injection | User text is wrapped in delimited data blocks with angle brackets neutralised. AI output is schema-validated, length-clipped, and falls back to the rule engine. |
| Abuse | Per-IP fixed-window rate limits (stricter for AI endpoints). `X-Forwarded-For` is trusted only when `TRUST_PROXY=true`. Upstream and request timeouts are set. |
| Transport / browser | HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP/CORP and a restrictive `Permissions-Policy`. |
| Files | Static assets are preloaded into memory and served by exact lookup, so path traversal is impossible. |
| Supply chain | Zero runtime dependencies. Dev tools are pinned. Dependabot and CodeQL run on GitHub. `npm run check` fails on committed key-like strings. |
| Privacy | No accounts and no server-side storage. Geolocation is rounded to ~1 km. Logs record only method, path, status and duration. |
