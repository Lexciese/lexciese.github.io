# Chat Worker

Cloudflare Worker backend for the homepage AI assistant. It answers questions about Falah using only the public pages of the site, retrieved from the build-time `chat-knowledge.json` index.

The Worker uses the Workers AI binding (`AI`) with `@cf/zai-org/glm-4.7-flash` by default. Model inference runs on Cloudflare's infrastructure; no model weights are bundled in the Worker.

## Endpoints

- `GET /health` — returns `{ "ok": true }`.
- `POST /api/chat` — accepts `{ "messages": [{ "role": "user" | "assistant", "content": "..." }] }` and returns `{ "reply": "...", "sources": [{ "title": "...", "path": "/about" }] }`.

Source paths are site-relative so links stay on whichever host the visitor is using.

## Local development

Requires Node.js 22.12 or newer (for the site) and a Cloudflare account with Workers AI enabled.

```shell
cd worker
npm install
npx wrangler login
```

In one terminal, build and preview the site from the repository root:

```shell
bun run build
bun run preview
```

For the widget to call the local Worker, put this in a root `.env` file before building:

```dotenv
PUBLIC_CHAT_API_URL=http://localhost:8787
```

In another terminal, run the Worker and point it at the local index:

```shell
cd worker
npx wrangler dev --var KNOWLEDGE_URLS:http://127.0.0.1:4321/chat-knowledge.json
```

Other useful commands:

```shell
npm test          # Vitest unit tests
npm run typecheck # TypeScript check
```

## Deploy

```shell
cd worker
npm run deploy
```

Wrangler prints the deployed `https://...workers.dev` URL. Then, in the GitHub repository settings, add a repository **variable** or **secret** named `PUBLIC_CHAT_API_URL` with that URL (no trailing slash, no `/api/chat`). Both production workflows read either one:

- `.github/workflows/deploy.yml` (GitHub Pages)
- `.github/workflows/firebase-hosting-merge.yml` (Firebase Hosting live channel)

The Firebase pull-request preview workflow intentionally does not pass the variable, so the widget stays hidden on preview channels. If previews should have chat later, add the preview origins to `ALLOWED_ORIGINS` or set `ALLOWED_ORIGIN_PATTERNS` in `wrangler.jsonc`.

## Configuration

Settings live in `wrangler.jsonc`:

- `AI_MODEL` — Workers AI text-generation model ID.
- `KNOWLEDGE_URLS` — comma-separated index URLs, tried in order. Defaults to GitHub Pages first and Firebase Hosting second.
- `ALLOWED_ORIGINS` — exact comma-separated origin allowlist, including the production hosts and local dev server.
- `ALLOWED_ORIGIN_PATTERNS` — optional comma-separated regular expressions for additional origins (empty by default).
- `CHAT_RATE_LIMITER` — Cloudflare rate-limit binding, keyed by visitor IP (best effort, approximate per Cloudflare location). The default is 8 requests per 60 seconds.

When the Worker starts or handles its first request, it fetches `chat-knowledge.json` from the first working URL and caches it at the edge for 5 minutes and in the Worker isolate for 5 minutes. A site deploy can therefore take up to about 10 minutes to become visible to the assistant.

## Privacy and safeguards

- The browser sends conversation history with each request; the Worker does not persist conversations.
- Message contents are not logged. Logs only contain generic upstream error messages.
- No credentials are exposed to the browser; Workers AI is called through the server-side binding.
- Requests are checked for an allowed `Origin`, JSON content type, bounded body size, valid roles, and bounded message/history lengths.
- Responses use `Cache-Control: no-store` and generic error messages.
- Site context and visitor history are wrapped in per-request nonce-tagged fences and treated as untrusted reference data.
- Obvious code-generation, shell, abuse, and prompt-injection requests are refused before inference; replies are also checked to block code output, prompt leakage, and email/URL values not present in the retrieved site context.
- Retrieval boosts chunks whose section heading matches the query, so dedicated pages such as the project list are included in context.
- The site's `chat-knowledge.json` is generated automatically during `astro build` by `src/integrations/chat-knowledge.ts` from the rendered HTML.
