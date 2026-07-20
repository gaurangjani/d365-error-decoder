import { searchMicrosoftDocs } from '../../lib/msLearnMcp';

export const runtime = 'nodejs';

const DAILY_LIMIT = 10;
// Best-effort in-memory limiter. Resets on cold start / redeploy —
// fine for capping casual abuse on a small tool, not a hard guarantee.
const ipLog = new Map();

function getClientIp(req) {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return 'unknown';
}

function checkRateLimit(ip) {
  const today = new Date().toISOString().slice(0, 10);
  const entry = ipLog.get(ip);
  if (!entry || entry.date !== today) {
    ipLog.set(ip, { date: today, count: 1 });
    return true;
  }
  if (entry.count >= DAILY_LIMIT) return false;
  entry.count += 1;
  return true;
}

const DRAFT_SYSTEM_PROMPT = `You are a senior Microsoft Dynamics 365 Finance & Operations (D365 F&O / AX) troubleshooting expert. Given a raw error message or stack trace, respond ONLY with valid JSON in exactly this shape, nothing else, no markdown fences, no commentary:
{
  "cause": "1-2 sentence plain-English explanation of what's likely causing this",
  "module": "the likely D365 F&O table, form, or module involved (e.g. LedgerJournalTrans, AR module), or 'Unclear' if not determinable",
  "checks": ["short actionable check 1", "short actionable check 2", "short actionable check 3"]
}
Keep it concise, practical, and specific to D365 F&O / X++ patterns. If the pasted text is not a D365-related error, say so honestly in "cause" and set "module" to "N/A".`;

const VERIFY_SYSTEM_PROMPT = `You are fact-checking a draft Microsoft Dynamics 365 Finance & Operations (D365 F&O / AX) troubleshooting answer against excerpts from official Microsoft Learn documentation.

You'll receive the original error, the draft answer, and doc excerpts (each with a source URL). Correct anything in the draft that the excerpts contradict, and sharpen vague parts using details from the excerpts. If the excerpts aren't actually relevant to this error, leave the draft's reasoning as-is and don't force a connection.

Respond ONLY with valid JSON in exactly this shape, nothing else, no markdown fences, no commentary:
{
  "cause": "1-2 sentence plain-English explanation of what's likely causing this",
  "module": "the likely D365 F&O table, form, or module involved, or 'Unclear' if not determinable",
  "checks": ["short actionable check 1", "short actionable check 2", "short actionable check 3"],
  "sources": [{"title": "doc title", "url": "https://learn.microsoft.com/..."}]
}
Only include a source in "sources" if its excerpt was actually relevant enough to inform the answer. If none were relevant, use "sources": [].`;

async function callOpenRouter({ apiKey, model, systemPrompt, userContent }) {
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      temperature: 0.3,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    const err = new Error(`OpenRouter request failed (${response.status})`);
    err.status = response.status;
    err.detail = text.slice(0, 300);
    throw err;
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content ?? '';
  const cleaned = content.replace(/```json|```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return { cause: content || 'No response received.', module: 'Unclear', checks: [] };
  }
}

export async function POST(req) {
  try {
    const { error } = await req.json();

    if (!error || typeof error !== 'string' || !error.trim()) {
      return Response.json(
        { error: 'Paste an error message or stack trace first.' },
        { status: 400 }
      );
    }
    if (error.length > 6000) {
      return Response.json(
        { error: 'That error is too long. Trim it to the relevant part (under ~6000 characters).' },
        { status: 400 }
      );
    }

    const ip = getClientIp(req);
    if (!checkRateLimit(ip)) {
      return Response.json(
        { error: "You've hit today's free limit (10 lookups). Try again tomorrow." },
        { status: 429 }
      );
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return Response.json(
        { error: 'Server is not configured with an OpenRouter API key yet.' },
        { status: 500 }
      );
    }

    // Set OPENROUTER_MODEL in your Vercel project's environment variables.
    // Check openrouter.ai/models (filter: Price = Free) for a current free
    // model id, or use any paid model id once you've added credits.
    const model = process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
    const trimmedError = error.slice(0, 6000);

    let draft;
    try {
      draft = await callOpenRouter({
        apiKey,
        model,
        systemPrompt: DRAFT_SYSTEM_PROMPT,
        userContent: trimmedError,
      });
    } catch (err) {
      return Response.json(
        {
          error: `Decoder is temporarily unavailable (${err.status ?? 'network'}). If this persists, check the model id set in OPENROUTER_MODEL is still active on openrouter.ai/models.`,
          detail: err.detail,
        },
        { status: 502 }
      );
    }

    // Cross-check the draft against official Microsoft Learn docs via the
    // public Microsoft Learn MCP server before returning it. Best-effort:
    // any failure here just means we ship the unverified draft.
    const docQuery = `Dynamics 365 Finance and Operations ${trimmedError.slice(0, 300)}`;
    const docs = await searchMicrosoftDocs(docQuery);

    if (!docs) {
      console.warn('[decode] no Microsoft Learn docs returned, skipping verification');
      return Response.json({ ...draft, verified: false, sources: [] });
    }

    try {
      const verified = await callOpenRouter({
        apiKey,
        model,
        systemPrompt: VERIFY_SYSTEM_PROMPT,
        userContent: JSON.stringify({
          originalError: trimmedError,
          draftAnswer: draft,
          microsoftDocsExcerpts: docs.slice(0, 6000),
        }),
      });
      const sources = Array.isArray(verified.sources) ? verified.sources : [];
      if (sources.length === 0) {
        console.warn('[decode] verification pass returned no sources array');
      }
      return Response.json({ ...verified, sources, verified: true });
    } catch (err) {
      // Verification pass failed (bad response, parse error, etc.) — ship the draft.
      console.warn('[decode] verification pass failed:', err?.message);
      return Response.json({ ...draft, verified: false, sources: [] });
    }
  } catch (err) {
    return Response.json({ error: 'Something went wrong decoding that error. Try again.' }, { status: 500 });
  }
}
