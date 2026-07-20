import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const MS_LEARN_MCP_URL = 'https://learn.microsoft.com/api/mcp';

// Queries the public Microsoft Learn MCP server (no auth required) for
// official docs relevant to `query`. Returns the raw text content the
// server's `microsoft_docs_search` tool returns, or null if the search
// couldn't be completed in time / failed.
export async function searchMicrosoftDocs(query, { timeoutMs = 8000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const client = new Client({ name: 'd365-error-decoder', version: '1.0.0' });

  try {
    const transport = new StreamableHTTPClientTransport(new URL(MS_LEARN_MCP_URL), {
      requestInit: { signal: controller.signal },
    });
    await client.connect(transport);

    const result = await client.callTool({
      name: 'microsoft_docs_search',
      arguments: { query },
    });

    if (result?.isError) {
      console.warn('[msLearnMcp] microsoft_docs_search returned an error result', result?.content);
      return null;
    }

    const text = (result?.content || [])
      .filter((chunk) => chunk.type === 'text' && typeof chunk.text === 'string')
      .map((chunk) => chunk.text)
      .join('\n\n')
      .trim();

    return text || null;
  } catch (err) {
    console.warn('[msLearnMcp] docs search failed:', err?.name, err?.message);
    return null;
  } finally {
    clearTimeout(timer);
    await client.close().catch(() => {});
  }
}
