# D365 Error Decoder

Paste a cryptic Dynamics 365 F&O error or stack trace, get a plain-English
cause, likely module, and a few things to check first.

## Setup after deploy

In the Vercel project settings → Environment Variables, add:

- `OPENROUTER_API_KEY` — your OpenRouter API key (openrouter.ai/keys)
- `OPENROUTER_MODEL` (optional) — an OpenRouter model id. Defaults to a
  free Llama model if unset. Check openrouter.ai/models (filter: Price =
  Free) for what's currently free, since the free lineup rotates. Once
  you've added credits to OpenRouter, you can point this at any paid model
  for more reliable availability.

Redeploy after adding env vars for them to take effect.

## Microsoft Learn verification

Before an answer is returned, the decoder cross-checks it against official
docs from the public [Microsoft Learn MCP server](https://learn.microsoft.com/training/support/mcp)
(`https://learn.microsoft.com/api/mcp`, no auth required):

1. An initial draft answer is generated from the pasted error.
2. The draft's error text is used to search Microsoft Learn docs via the
   MCP server's `microsoft_docs_search` tool.
3. A second pass asks the model to correct/sharpen the draft using those
   doc excerpts, and to cite the source URLs it actually used.

The response includes `verified` (true if the cross-check completed) and
`sources` (an array of `{ title, url }`, empty if none were cited). This
step is best-effort: if the docs lookup or the verification pass fails or
times out (8s budget for the docs lookup), the original unverified draft
is returned instead of blocking the response — `verified` will be `false`
and `sources` will be empty. Failures are logged with `console.warn` so
they show up in Vercel's runtime logs.

## Notes

- Rate limiting (10 requests/IP/day) is in-memory and resets on cold start
  or redeploy — good enough to cap casual abuse on a small free tool, not a
  hard guarantee. Move to Vercel KV or similar if traffic grows.
