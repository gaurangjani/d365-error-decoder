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

const SYSTEM_PROMPT = `You are a senior Microsoft Dynamics 365 Finance & Operations (D365 F&O / AX) troubleshooting expert. Given a raw error message or stack trace, respond ONLY with valid JSON in exactly this shape, nothing else, no markdown fences, no commentary:
{
  "cause": "1-2 sentence plain-English explanation of what's likely causing this",
  "module": "the likely D365 F&O table, form, or module involved (e.g. LedgerJournalTrans, AR module), or 'Unclear' if not determinable",
  "checks": ["short actionable check 1", "short actionable check 2", "short actionable check 3"]
}
Keep it concise, practical, and specific to D365 F&O / X++ patterns. If the pasted text is not a D365-related error, say so honestly in "cause" and set "module" to "N/A".`;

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

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: error.slice(0, 6000) },
        ],
        temperature: 0.3,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      return Response.json(
        {
          error: `Decoder is temporarily unavailable (${response.status}). If this persists, check the model id set in OPENROUTER_MODEL is still active on openrouter.ai/models.`,
          detail: text.slice(0, 300),
        },
        { status: 502 }
      );
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content ?? '';

    let parsed;
    try {
      const cleaned = content.replace(/```json|```/g, '').trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = { cause: content || 'No response received.', module: 'Unclear', checks: [] };
    }

    return Response.json(parsed);
  } catch (err) {
    return Response.json({ error: 'Something went wrong decoding that error. Try again.' }, { status: 500 });
  }
}
