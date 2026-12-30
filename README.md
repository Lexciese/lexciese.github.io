# lexciese.github.io
# Personal Portfolio & Technical Blog

Personal website showcasing my professional journey, technical story, experience through blog posts.

[![GitHub License](https://img.shields.io/github/license/cworld1/astro-theme-pure?style=flat)](https://github.com/cworld1/astro-theme-pure/blob/main/LICENSE)

![image](./.github/assets/preview.png)

## Local development

Environment requirements:

- [Node.js](https://nodejs.org/): 22.12.0 or newer

Clone the repository:

```shell
git clone https://github.com/lexceise/lexciese.github.io.git
cd lexciese.github.io
```

Useful commands:

```shell
# install dependencies
bun install

# start the dev server
bun dev

# build the project
bun run build

# preview (after the build)
bun preview

# create a new post
bun new --draft --mdx post-title
```


## AI chat assistant

The homepage includes an optional floating chat widget backed by a Cloudflare Worker. It answers guest questions using only the public content of this site, replies in the visitor's language, and shows links to the pages used as sources. The widget is not rendered on any other page.

### How it works

- During `astro build`, `src/integrations/chat-knowledge.ts` extracts the `<main>` content of the built pages and writes `dist/chat-knowledge.json`. Both GitHub Pages and Firebase Hosting publish this file.
- The Worker in [`worker/`](./worker) loads that index (GitHub Pages first, Firebase Hosting as fallback), retrieves relevant chunks with a small in-Worker BM25 search plus section-heading boosts, and asks a Workers AI model (`@cf/zai-org/glm-4.7-flash` by default) to answer from the supplied context.
- The browser sends recent conversation history with each request; the Worker does not store conversation state or log message contents.
- The widget is vanilla TypeScript/CSS in `src/components/chat/ChatWidget.astro`, mounted only in `src/pages/index.astro`.

### Local setup

Add the public Worker URL to `.env`:

```dotenv
PUBLIC_CHAT_API_URL=http://localhost:8787
```

Then build/preview the site and run the Worker. See [`worker/README.md`](./worker/README.md) for the full local development and deployment commands.

### Deployment

1. Deploy the Worker:

   ```shell
   cd worker
   npm install
   npx wrangler login
   npm run deploy
   ```

2. In GitHub, open **Settings → Secrets and variables → Actions** and add either a repository **variable** or a repository **secret** named `PUBLIC_CHAT_API_URL` set to the deployed Worker URL (for example `https://lexciese-chat.<your-subdomain>.workers.dev`, without `/api/chat` or a trailing slash). The production workflows accept either.

3. Push to `main` or run the workflows. The GitHub Pages workflow and the Firebase Hosting merge workflow both pass `PUBLIC_CHAT_API_URL` to the build. The Firebase pull-request preview workflow deliberately omits it, so PR previews do not show the widget.

If the variable is unset or empty, the homepage builds normally without the chat widget.

### Configuration and security

Worker settings are in `worker/wrangler.jsonc`. The default CORS allowlist permits exactly `https://lexciese.github.io`, `https://falahnaufalzaki.web.app`, `https://falahnaufalzaki.firebaseapp.com`, and the local Astro dev origins (`http://localhost:4321`, `http://127.0.0.1:4321`). Firebase preview-channel origins are denied unless explicitly added through `ALLOWED_ORIGIN_PATTERNS`.

The Worker validates origins, JSON requests, message roles and lengths, applies a per-IP approximate rate limit through `CHAT_RATE_LIMITER`, returns `Cache-Control: no-store`, and keeps API credentials server-side. No analytics or conversation persistence is added. Site context and visitor messages are wrapped in per-request nonce-tagged fences, obvious code/prompt-injection requests are refused before inference, and model replies are checked to block code output, prompt leakage, and invented contact details.

Knowledge updates propagate after the next site deploy, typically within about 10 minutes because the Worker caches the index at the edge and in the isolate.

## License

This project is licensed under the Apache 2.0 License.
