# PRODUCT

## What it is

**ChatGPT2API · 本机号池** — an account-management program that runs on the user's own
computer. A Node launcher starts a supervised Python backend (the account pool and the
OpenAI-compatible API) plus a local management server; the user manages ChatGPT accounts
in a browser, watches quotas, generates images, and points Cherry Studio-style clients at
`http://127.0.0.1:38650/v1` with a user API key.

## Audience and scene

Technical self-hosters. One machine, one owner, loopback-only ports. The management page
opens from a login link printed in the launcher terminal (`#token=` fragment exchanged for
an HttpOnly cookie). Sessions happen at a desk, often at night, often beside a proxy client
on port 7897. Nobody installs it remotely; nobody shares the page.

## Surfaces and mode

One surface: the **management console** (Operate mode). Seven views:

| View | Job |
| --- | --- |
| 总览 | service state, pool counts, quotas, recent tasks, attention list, first-use onboarding |
| 号池管理 | import/delete accounts, cross-page selection, batch refresh/relogin, proxy & quota diagnostics |
| API 接入 | create/reveal/reset/revoke user API keys; client connection parameters |
| 图片生成 | prompt → image or GIF, reference-image edits, default model/tier preferences |
| 历史任务 | every task and third-party API request: filters, pagination, detail, retry, reuse |
| 高级导入 | JSON / CPA / sub2api account sources |
| 运行设置 | credential auto-recovery, runtime commands, endpoint reference |

The former DSH plugin panel form (`lib/client.js`, Preact bundle, cordis host service) was
removed with the shadcn-vue rebuild; the standalone console is the only surface.

## Product truths the interface must keep

- All backend traffic crosses one authenticated envelope: `POST /api/chatgpt2api-native/manage`
  with `{path, method, body}`; the server adds the admin secret. The browser never sees it.
- Session endpoints: `/api/session`, `/api/runtime` (2s poll), `/api/logout`, `/api/runtime/retry`.
- Health poll 15s; overview task poll 5s; history poll 3s; active-task poll 2s.
- Selection survives pages and status filters; refresh/relogin cap at 200 accounts; batch
  delete chunks at 100.
- Long-running tasks survive page reloads; a returning client restores queued/running tasks.
- Result images arrive as base64 through the envelope; at most 8 are cached.
- localStorage carries exactly two keys: `chatgpt2api.theme` and `c2a_saved_user_keys_v1`
  (plaintext API-key mirror; the backend stores hashes only).
- Copy is zh-CN end to end and is treated as product content, not decoration.
- The shipped package has **no node_modules**: users unzip and run `start.sh`; Vite is a
  development-time build and `web/` ships prebuilt with deterministic asset names.
- The management server serves `web/` through an explicit static whitelist under a strict
  CSP (`script-src 'self'`, no inline scripts; `img-src data: blob:`).

## Constraints

- Node ≥ 20.11 at runtime; loopback-only; 70 MB request body / 42 MB reply limits.
- No router: the active view is in-memory shell state with per-view scroll memory.
- Windows/macOS/Linux; CJK system fonts only (no webfont downloads).