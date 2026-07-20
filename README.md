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

## Notes

- Rate limiting (10 requests/IP/day) is in-memory and resets on cold start
  or redeploy — good enough to cap casual abuse on a small free tool, not a
  hard guarantee. Move to Vercel KV or similar if traffic grows.
