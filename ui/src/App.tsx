import { useEffect, useState, type ReactNode } from 'react';
import sample from './support-results.json';
import savedRun from '../../cloudflare/geneva-verification.json?raw';

const integration = JSON.parse(savedRun);
type Policy = 'exclude' | 'remove';
type Row = typeof sample.rows[number];
const labels: Record<string, string> = {
  EMAIL: 'Email',
  PHONE: 'Phone',
  SSN: 'Social Security number',
  CREDIT_CARD: 'Credit card',
};
const speakerPattern = /^(Customer|Agent):\s*/;

function renderSourceSlice(text: string, offset: number, findings: Row['findings']) {
  const lineEnd = offset + text.length;
  const lineFindings = findings
    .filter(f => f.start >= offset && f.end <= lineEnd)
    .sort((a, b) => a.start - b.start);
  if (!lineFindings.length) return text;
  const parts: ReactNode[] = [];
  let cursor = offset;
  for (const finding of lineFindings) {
    if (finding.start > cursor) parts.push(text.slice(cursor - offset, finding.start - offset));
    parts.push(
      <mark key={finding.start} title={labels[finding.type]}>
        {text.slice(finding.start - offset, finding.end - offset)}
      </mark>,
    );
    cursor = finding.end;
  }
  if (cursor < lineEnd) parts.push(text.slice(cursor - offset));
  return parts;
}

function SourceText({ row }: { row: Row }) {
  const lines = row.text.split('\n');
  let cursor = 0;
  return (
    <div className="turns">
      {lines.map((line, index) => {
        const lineStart = cursor;
        cursor += line.length + 1;
        const match = line.match(speakerPattern);
        if (!match) {
          return (
            <p className="turn" key={index}>
              {renderSourceSlice(line, lineStart, row.findings)}
            </p>
          );
        }
        const speaker = match[1];
        const prefixLen = match[0].length;
        const body = line.slice(prefixLen);
        return (
          <p className="turn" key={index}>
            <span className={`speaker ${speaker.toLowerCase()}`}>{speaker}</span>
            <span className="turn-body">{renderSourceSlice(body, lineStart + prefixLen, row.findings)}</span>
          </p>
        );
      })}
    </div>
  );
}

function renderRedactedTokens(text: string) {
  return text
    .split(/(\[(?:EMAIL|PHONE|SSN|CREDIT_CARD)\])/g)
    .map((part, i) =>
      /^\[(EMAIL|PHONE|SSN|CREDIT_CARD)\]$/.test(part) ? (
        <mark className="removed" key={i}>
          {part}
        </mark>
      ) : (
        part
      ),
    );
}

function DestinationText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="turns">
      {lines.map((line, index) => {
        const match = line.match(speakerPattern);
        if (!match) {
          return (
            <p className="turn" key={index}>
              {renderRedactedTokens(line)}
            </p>
          );
        }
        const speaker = match[1];
        const body = line.slice(match[0].length);
        return (
          <p className="turn" key={index}>
            <span className={`speaker ${speaker.toLowerCase()}`}>{speaker}</span>
            <span className="turn-body">{renderRedactedTokens(body)}</span>
          </p>
        );
      })}
    </div>
  );
}

const iconPaths = {
  database: (
    <>
      <ellipse cx="12" cy="5" rx="9" ry="3" />
      <path d="M3 5v14a9 3 0 0 0 18 0V5" />
      <path d="M3 12a9 3 0 0 0 18 0" />
    </>
  ),
  right: (
    <>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </>
  ),
  left: (
    <>
      <path d="m12 19-7-7 7-7" />
      <path d="M19 12H5" />
    </>
  ),
  down: <path d="m6 9 6 6 6-6" />,
  arrowDown: (
    <>
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </>
  ),
  download: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </>
  ),
  check: <path d="M20 6 9 17l-5-5" />,
  eraser: (
    <>
      <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
      <path d="M22 21H7" />
      <path d="m5 11 9 9" />
    </>
  ),
  ban: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m4.9 4.9 14.2 14.2" />
    </>
  ),
  external: (
    <>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </>
  ),
};

function Icon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {iconPaths[name]}
    </svg>
  );
}

export default function App() {
  const [policy, setPolicy] = useState<Policy>('remove');
  const [engaged, setEngaged] = useState(false);
  const [activeId, setActiveId] = useState('doc_002');

  useEffect(() => {
    const campaign = new URLSearchParams(window.location.search).get('ref');
    if (campaign !== 'lancedb-email' && campaign !== 'qa') return;
    const event = engaged ? 'engaged' : 'visit';
    const key = `demo:${campaign}:${event}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {
      return;
    }
    void fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaign, event }),
      keepalive: true,
    })
      .then(r => {
        if (!r.ok) sessionStorage.removeItem(key);
      })
      .catch(() => {
        try {
          sessionStorage.removeItem(key);
        } catch {
          /* Nonessential analytics. */
        }
      });
  }, [engaged]);

  const activeIndex = sample.rows.findIndex(row => row.asset_id === activeId);
  const active = sample.rows[activeIndex]!;
  const output = sample.destinations[policy];
  const destination = output.find(row => row.asset_id === activeId);
  const totalRows = sample.rows.length;
  const excludedCount = totalRows - sample.destinations.exclude.length;

  function status(row: Row): { label: string; tone: 'copied' | 'removed' | 'left'; icon: 'check' | 'eraser' | 'ban' } {
    if (!output.some(copied => copied.asset_id === row.asset_id)) {
      return { label: 'Left out', tone: 'left', icon: 'ban' };
    }
    if (policy === 'remove' && row.pii_types.length) {
      return { label: 'Details removed', tone: 'removed', icon: 'eraser' };
    }
    return { label: 'Copied', tone: 'copied', icon: 'check' };
  }

  function choose(value: Policy) {
    setPolicy(value);
    setEngaged(true);
  }

  function select(id: string) {
    setActiveId(id);
    setEngaged(true);
  }

  function stepConversation(delta: number) {
    const nextIndex = (activeIndex + delta + totalRows) % totalRows;
    select(sample.rows[nextIndex]!.asset_id);
  }

  function download() {
    setEngaged(true);
    const result = {
      dataset: sample.manifest.dataset,
      synthetic: true,
      source_version: sample.manifest.source_version,
      policy,
      entities: sample.manifest.entities,
      rows: output,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lancedb-preview.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const activeStatus = status(active);

  return (
    <div className="page">
      <header className="brandbar">
        <div className="brand-lockup">
          <a href="https://www.lancedb.com/" target="_blank" rel="noreferrer" className="brand">
            LanceDB
          </a>
          <span className="cross" aria-hidden="true">
            ×
          </span>
          <a href="https://datafog.ai" target="_blank" rel="noreferrer" className="datafog-link" aria-label="DataFog">
            <img src="/datafog-logo.svg" alt="DataFog" width="112" height="23" />
          </a>
        </div>
        <span className="demo-badge">Demo</span>
      </header>

      <main>
        <section className="hero">
          <h1>Keep sensitive data out of LanceDB</h1>
          <p>
            Teams load support conversations into LanceDB for AI search, agents, and model training—without wanting
            customer PII, card numbers, or other sensitive data copied along with them. Choose a DataFog rule below to
            see what reaches LanceDB.
          </p>
        </section>

        <section className="copy-workspace" aria-label="LanceDB copy preview">
          <div className="choice">
            <div className="choice-head">
              <h3>What should DataFog do with personal information?</h3>
              <p className="checks">
                Checks for: {Object.values(labels).join(' · ')}
              </p>
            </div>
            <div className="choices" role="radiogroup" aria-label="DataFog copy rule">
              <button role="radio" aria-checked={policy === 'remove'} onClick={() => choose('remove')}>
                <span className="radio" />
                <span className="choice-copy">
                  <span className="choice-title">Remove the details, then copy</span>
                  <span className="choice-note">
                    Keeps all {totalRows} conversations usable ({sample.destinations.remove.length} of {totalRows}{' '}
                    copied)
                  </span>
                </span>
              </button>
              <button role="radio" aria-checked={policy === 'exclude'} onClick={() => choose('exclude')}>
                <span className="radio" />
                <span className="choice-copy">
                  <span className="choice-title">Leave out the conversation</span>
                  <span className="choice-note">
                    Strictest — drops {excludedCount} of {totalRows} conversations ({sample.destinations.exclude.length}{' '}
                    of {totalRows} copied)
                  </span>
                </span>
              </button>
            </div>
          </div>

          <div className="workspace-body">
            <nav className="dataset" aria-label="Conversations">
              <div className="dataset-head">
                <h2>Conversations</h2>
                <span aria-live="polite">
                  <strong>
                    {output.length} of {totalRows}
                  </strong>{' '}
                  copied
                </span>
              </div>
              <ol>
                {sample.rows.map((row, index) => {
                  const s = status(row);
                  return (
                    <li key={row.asset_id}>
                      <button
                        aria-current={row.asset_id === activeId ? 'true' : undefined}
                        onClick={() => select(row.asset_id)}
                      >
                        <span className="row-index">{index + 1}</span>
                        <span className="row-title">{row.title}</span>
                        <span className={`row-status ${s.tone}`}>
                          <Icon name={s.icon} />
                          {s.label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>

            <div className="mobile-picker" aria-label="Select conversation">
              <div className="mobile-picker-head">
                <span className="mobile-picker-label">
                  Conversation {activeIndex + 1} of {totalRows}
                </span>
                <span className="mobile-picker-count" aria-live="polite">
                  <strong>
                    {output.length} of {totalRows}
                  </strong>{' '}
                  copied
                </span>
              </div>
              <div className="mobile-picker-controls">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Previous conversation"
                  onClick={() => stepConversation(-1)}
                >
                  <Icon name="left" />
                </button>
                <div className="select-wrap">
                  <span className="select-display" aria-hidden="true">
                    {activeIndex + 1}. {active.title}
                  </span>
                  <Icon name="down" />
                  <select
                    aria-label="Choose a support conversation"
                    value={activeId}
                    onChange={e => select(e.target.value)}
                  >
                    {sample.rows.map((row, index) => {
                      const s = status(row);
                      return (
                        <option key={row.asset_id} value={row.asset_id}>
                          {index + 1}. {row.title} ({s.label})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Next conversation"
                  onClick={() => stepConversation(1)}
                >
                  <Icon name="right" />
                </button>
              </div>
              <div className={`mobile-picker-status row-status ${activeStatus.tone}`}>
                <Icon name={activeStatus.icon} />
                {activeStatus.label}
              </div>
            </div>

            <div className="comparison">
              <article aria-label="Your data">
                <div className="column-label">
                  <span className="database-icon">
                    <Icon name="database" />
                  </span>
                  <h2>Your data</h2>
                  <span className="column-sub">
                    {active.pii_types.length
                      ? `${active.pii_types.length} ${active.pii_types.length === 1 ? 'type' : 'types'} detected`
                      : 'No personal info detected'}
                  </span>
                </div>
                <div className="conversation">
                  <SourceText row={active} />
                </div>
              </article>

              <div className="flow-bridge" aria-hidden="true">
                <span className="flow-pill">
                  <span className="flow-name">DataFog</span>
                  <span className="flow-icon-desktop">
                    <Icon name="right" />
                  </span>
                  <span className="flow-icon-mobile">
                    <Icon name="arrowDown" />
                  </span>
                </span>
              </div>

              <article aria-label="LanceDB preview">
                <div className="column-label">
                  <span className="database-icon destination-icon">
                    <Icon name="database" />
                  </span>
                  <h2>LanceDB</h2>
                  <span className="preview-label">Preview</span>
                  <button type="button" className="export-link" onClick={download} title="Download preview as JSON">
                    Export JSON <Icon name="download" />
                  </button>
                </div>
                {destination ? (
                  <div className="conversation destination-text enter" key={`${policy}-${activeId}`}>
                    <DestinationText text={destination.text} />
                  </div>
                ) : (
                  <div className="not-copied enter" key={`${policy}-${activeId}`}>
                    <Icon name="ban" />
                    <h3>This conversation stays out of LanceDB</h3>
                    <div className="found-types">
                      {active.pii_types.map(type => (
                        <span className="type" key={type}>
                          {labels[type]} found
                        </span>
                      ))}
                    </div>
                    <button type="button" className="switch-rule" onClick={() => choose('remove')}>
                      Preview with details removed <Icon name="right" />
                    </button>
                  </div>
                )}
              </article>
            </div>
          </div>
        </section>

        <section className="implementation">
          <details>
            <summary>
              See the code <Icon name="down" />
            </summary>
            <pre>
              <code>{`from datafog_core import scan, scan_and_transform

def prepare_copy(text, rule):
    entities = ["EMAIL", "PHONE", "SSN", "CREDIT_CARD"]
    findings = scan(text, {"entities": entities})
    if rule == "exclude" and findings:
        return None
    if rule == "remove":
        text = scan_and_transform(text, {
            "transform": {
                "entities": entities,
                "default": {"strategy": "redact"}
            }
        }).text
    if scan(text, {"entities": entities}):
        raise ValueError("Copy blocked")
    return text`}</code>
            </pre>
            <details className="nested-details">
              <summary>
                Using LanceDB Geneva? Ingestion UDF example <Icon name="down" />
              </summary>
              <p>
                With LanceDB Geneva, DataFog can run inside your ingestion UDF to tag each row with{' '}
                <code>has_pii</code> and <code>pii_types</code> as documents land, before any downstream copy or filter
                runs.
              </p>
              <pre>
                <code>{`from typing import Iterator, NamedTuple, Optional
from geneva import chunker
from datafog_core import scan

${integration.udf}
${integration.pipeline}`}</code>
              </pre>
            </details>
          </details>

          <details>
            <summary>
              Run it locally (Python) <Icon name="down" />
            </summary>
            <p>
              Download the standalone script to run DataFog Core against a local LanceDB database with the sample
              conversations.
            </p>
            <a className="secondary" href="/recipe/build_training_batch.py" download>
              Download Python example <Icon name="download" />
            </a>
            <pre>
              <code>{`python3.12 -m venv .venv
source .venv/bin/activate
pip install datafog-core==0.5.0b3 lancedb==0.41.0

python build_training_batch.py --policy ${policy}`}</code>
            </pre>
          </details>

          <details>
            <summary>
              About this example <Icon name="down" />
            </summary>
            <p>
              These conversations are fictional. This preview replays verified results from DataFog Core and local
              LanceDB databases—no data leaves your browser. Checks cover email addresses, phone numbers, Social
              Security numbers, and credit card numbers.
            </p>
          </details>
        </section>

        <footer className="partner-footer">
          <p>Works with LanceDB OSS, LanceDB Cloud, and Geneva UDFs.</p>
          <div className="footer-links">
            <a href="https://datafog.ai" target="_blank" rel="noreferrer">
              datafog.ai <Icon name="external" />
            </a>
            <a href="https://github.com/DataFog/datafog-lance-context" target="_blank" rel="noreferrer">
              GitHub <Icon name="external" />
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}
