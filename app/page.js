'use client';

import { useState } from 'react';

export default function Home() {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [errMsg, setErrMsg] = useState('');
  const [copied, setCopied] = useState(false);

  async function handleDecode() {
    setErrMsg('');
    setResult(null);
    setCopied(false);

    if (!input.trim()) {
      setErrMsg('Paste an error message or stack trace first.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/decode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: input }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || 'Something went wrong.');
      } else {
        setResult(data);
      }
    } catch {
      setErrMsg("Couldn't reach the decoder. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  function copyForTicket() {
    if (!result) return;
    const text = `CAUSE: ${result.cause}\nMODULE: ${result.module}\nCHECKS:\n${(result.checks || [])
      .map((c) => `- ${c}`)
      .join('\n')}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <main className="page">
      <header className="statusbar">
        <span className="brand">
          d365<span className="accent">decode</span>
        </span>
        <span className="tagline">paste an error, get a diagnosis</span>
      </header>

      <section className="console">
        <div className="prompt-line">
          <span>$ paste error or stack trace</span>
          <span className="cursor" aria-hidden="true">
            ▍
          </span>
        </div>
        <textarea
          className="input"
          placeholder="Cannot edit a record in Ledger journal trans (LedgerJournalTrans)..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={8}
          aria-label="Error message or stack trace"
        />
        <div className="actions">
          <button className="decode-btn" onClick={handleDecode} disabled={loading}>
            {loading ? 'Analyzing…' : 'Decode error'}
          </button>
          {errMsg && <span className="err-text">{errMsg}</span>}
        </div>
      </section>

      {result && (
        <section className="result">
          <div className="tag-row">
            <span className="tag tag-cause">CAUSE</span>
            <p>{result.cause}</p>
          </div>
          <div className="tag-row">
            <span className="tag tag-module">MODULE</span>
            <p>{result.module}</p>
          </div>
          {result.checks && result.checks.length > 0 && (
            <div className="tag-row">
              <span className="tag tag-check">CHECK</span>
              <ul>
                {result.checks.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="verify-status">
            {result.verified
              ? '✓ Cross-checked against Microsoft Learn docs'
              : '— Not cross-checked against Microsoft Learn docs (unavailable this run)'}
          </p>
          {result.sources && result.sources.length > 0 && (
            <div className="tag-row">
              <span className="tag tag-source">SOURCE</span>
              <ul>
                {result.sources.map((s, i) => (
                  <li key={i}>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.title || s.url}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <button className="copy-btn" onClick={copyForTicket}>
            {copied ? 'Copied' : 'Copy for ticket'}
          </button>
        </section>
      )}

      <footer className="footer">
        Free tool, limited to 10 lookups/day. Not affiliated with Microsoft.
        <br />
        Built by <a href="https://d365finance.uk" target="_blank" rel="noreferrer">
          Gaurang Jani — d365finance.uk
        </a>
      </footer>
    </main>
  );
}
