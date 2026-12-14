import { useEffect, useState, type ReactNode } from 'react';
import sample from './support-results.json';
import savedRun from '../../cloudflare/geneva-verification.json?raw';

type GenevaRow = {
  asset_id: string;
  chunk_index: number;
  split: string;
  has_pii: boolean;
  pii_types: string[];
};

type SavedRun = {
  rows: GenevaRow[];
  flagged: number;
  selected_keys: string[];
  table_name: string;
  version: number;
  job_id: string;
  udf: string;
  pipeline: string;
};

type SampleRow = (typeof sample.rows)[number];
type EnrichedRow = SampleRow & { split: string; key: string };
type Filter = 'clean' | 'all' | 'flagged' | 'email' | 'ssn' | 'credit_card';
type CodeLine = string | { text: string; added?: boolean };

const savedResult: SavedRun = JSON.parse(savedRun);
const sampleById = new Map(sample.rows.map(row => [row.asset_id, row]));
const redactedById = new Map(sample.destinations.remove.map(row => [row.asset_id, row.text]));

const rows: EnrichedRow[] = savedResult.rows.map(genevaRow => {
  const rich = sampleById.get(genevaRow.asset_id)!;
  return {
    ...rich,
    split: genevaRow.split,
    key: `${genevaRow.asset_id}:${genevaRow.chunk_index}`,
  };
});

const labels: Record<string, string> = {
  EMAIL: 'Email',
  PHONE: 'Phone',
  SSN: 'SSN',
  CREDIT_CARD: 'Credit card',
};

const slides = [
  {
    nav: 'The training data gap',
    heading: 'Prepare cleaner training data in LanceDB',
    intro:
      'Teams use LanceDB to store customer conversations for model training. Those conversations often contain sensitive personal information (PII). DataFog detects that information during ingestion, helping researchers select cleaner training data.',
  },
  {
    nav: 'Add entity columns',
    heading: 'Add entity columns as rows land',
    intro:
      'DataFog scans each chunk inside your existing LanceDB ingestion UDF. It writes has_pii and pii_types alongside the text in training_data.',
  },
  {
    nav: 'Select training batches',
    heading: 'Select training batches with one query',
    intro:
      'With entity columns stored in LanceDB, teams query training_data directly to pull clean rows, audit flagged examples by entity type, or preview inline redaction.',
  },
] as const;

const filterMeta: { id: Filter; label: string; predicate: string | null }[] = [
  { id: 'clean', label: 'Clean for training', predicate: 'has_pii = false' },
  { id: 'all', label: 'All rows', predicate: null },
  { id: 'flagged', label: 'Entities detected', predicate: 'has_pii = true' },
  { id: 'email', label: 'Email', predicate: "array_contains(pii_types, 'EMAIL')" },
  { id: 'ssn', label: 'SSN', predicate: "array_contains(pii_types, 'SSN')" },
  { id: 'credit_card', label: 'Credit card', predicate: "array_contains(pii_types, 'CREDIT_CARD')" },
];

const speakerPattern = /^(Customer|Agent):\s*/;

const iconPaths = {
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
  download: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </>
  ),
  replay: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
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

function Code({ lines, text }: { lines?: CodeLine[]; text?: string }) {
  const items: CodeLine[] =
    lines ??
    (text ?? '').split('\n').map(line => ({
      text: line,
      added: /scan\(|has_pii|pii_types|from datafog/.test(line),
    }));
  return (
    <pre>
      <code>
        {items.map((item, i) => {
          const line = typeof item === 'string' ? item : item.text;
          const isAdded = typeof item === 'string' ? false : Boolean(item.added);
          return (
            <span key={i} className={isAdded ? 'added-line' : ''}>
              {line || ' '}
            </span>
          );
        })}
      </code>
    </pre>
  );
}

function renderSourceSlice(text: string, offset: number, findings: SampleRow['findings'], redacted = false) {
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
      <mark key={finding.start} title={labels[finding.type] ?? finding.type} className={redacted ? 'removed' : undefined}>
        {redacted ? `[${finding.type}]` : text.slice(finding.start - offset, finding.end - offset)}
      </mark>,
    );
    cursor = finding.end;
  }
  if (cursor < lineEnd) parts.push(text.slice(cursor - offset));
  return parts;
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

function ConversationExcerpt({ row, redacted }: { row: EnrichedRow; redacted: boolean }) {
  // Keep the original offsets so every match survives trimming, even across sentences.
  const segments = sentences.segment(row.text);
  const first = segments.containing(row.findings[0]?.start ?? 0)!;
  const end = row.findings.at(-1)?.end;
  const last = end ? segments.containing(end - 1)! : first;
  const start = first.index + (first.segment.match(speakerPattern)?.[0].length ?? 0);
  const excerpt = row.text.slice(start, last.index + last.segment.length).trimEnd();
  return <span className="excerpt">“{renderSourceSlice(excerpt, start, row.findings, redacted)}”</span>;
}

function ConversationTurns({
  row,
  redacted = false,
}: {
  row: EnrichedRow;
  redacted?: boolean;
}) {
  const rawText = redacted ? redactedById.get(row.asset_id) : row.text;
  if (!rawText) return <p>Redacted preview unavailable.</p>;
  const lines = rawText.split('\n');
  let cursor = 0;

  return (
    <div className="turns">
      {lines.map((line, index) => {
        const lineStart = cursor;
        cursor += line.length + 1;
        const match = line.match(speakerPattern);
        const speaker = match ? match[1] : null;
        const prefixLen = match ? match[0].length : 0;
        const body = match ? line.slice(prefixLen) : line;

        const content = redacted
          ? body.split(/(\[(?:EMAIL|PHONE|SSN|CREDIT_CARD)\])/g).map((part, i) =>
              /^\[(EMAIL|PHONE|SSN|CREDIT_CARD)\]$/.test(part) ? (
                <mark className="removed" key={i}>
                  {part}
                </mark>
              ) : (
                part
              ),
            )
          : renderSourceSlice(body, lineStart + prefixLen, row.findings);

        return (
          <p className="turn" key={index}>
            {speaker && <span className={`speaker ${speaker.toLowerCase()}`}>{speaker}</span>}
            <span className="turn-body">{content}</span>
          </p>
        );
      })}
    </div>
  );
}

function matchesFilter(row: EnrichedRow, filter: Filter) {
  if (filter === 'all') return true;
  if (filter === 'clean') return savedResult.selected_keys.includes(row.key);
  if (filter === 'flagged') return row.has_pii;
  if (filter === 'email') return row.pii_types.includes('EMAIL');
  if (filter === 'ssn') return row.pii_types.includes('SSN');
  if (filter === 'credit_card') return row.pii_types.includes('CREDIT_CARD');
  return true;
}

function TrainingTable({
  tableRows,
  enriched,
  showDetails = false,
  onReplay,
}: {
  tableRows: EnrichedRow[];
  enriched: boolean;
  showDetails?: boolean;
  onReplay?: () => void;
}) {
  const [redacted, setRedacted] = useState(false);
  const flagged = tableRows.filter(row => row.has_pii).length;

  return (
    <div className="result-panel">
      <div className="table-title">
        <code>training_data</code>
        {showDetails && flagged > 0 ? (
          <div className="mode-toggle" role="group" aria-label="Text preview mode">
            <button type="button" aria-pressed={!redacted} onClick={() => setRedacted(false)}>Detected</button>
            <button type="button" aria-pressed={redacted} onClick={() => setRedacted(true)}>Redacted</button>
          </div>
        ) : (
          <span className="table-hint">Synthetic conversations</span>
        )}
        {onReplay && (
          <button type="button" className="text-button" onClick={onReplay} aria-label="Replay animation">
            <Icon name="replay" /> Replay
          </button>
        )}
      </div>
      <table aria-label="Training data" className={enriched ? 'enriched-table' : undefined}>
        <thead>
          <tr>
            <th scope="col">row_id / conversation</th>
            {enriched && (
              <>
                <th scope="col">has_pii</th>
                <th scope="col">pii_types</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {tableRows.map(row => {
            const preview = (
              <span className="row-preview">
                <span className="row-heading">
                  <span className="row-id">{row.key}</span>
                  <span className="row-name">{row.title}</span>
                </span>
                <ConversationExcerpt row={row} redacted={redacted} />
              </span>
            );
            return (
              <tr key={row.key}>
                <td>
                  {showDetails ? (
                    <details className="conversation">
                      <summary><Icon name="down" />{preview}</summary>
                      <ConversationTurns row={row} redacted={redacted && row.has_pii} />
                    </details>
                  ) : preview}
                </td>
                {enriched && (
                  <>
                    <td className={row.has_pii ? 'detected' : 'clean-val'}>
                      <span className="field-label" aria-hidden="true">has_pii</span>
                      {String(row.has_pii)}
                    </td>
                    <td>
                      <span className="field-label" aria-hidden="true">pii_types</span>
                      {row.pii_types.length ? (
                        <div className="badge-list">
                          {row.pii_types.map(type => <span className="pii-type" key={type}>{type}</span>)}
                        </div>
                      ) : (
                        <span className="empty">[]</span>
                      )}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="table-footer">
        <span>{showDetails ? `${tableRows.length} of ${rows.length} rows selected` : `${tableRows.length} rows`}</span>
        {enriched ? (
          <span className="footer-meta">{flagged} flagged · {tableRows.length - flagged} clean</span>
        ) : (
          <span className="footer-warn">No entity columns</span>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [slide, setSlide] = useState(0);
  const [stage, setStage] = useState(0);
  const [replay, setReplay] = useState(0);
  const [filter, setFilter] = useState<Filter>('clean');

  useEffect(() => {
    const campaign = new URLSearchParams(window.location.search).get('ref');
    if (campaign !== 'lancedb-email' && campaign !== 'qa') return;
    const event = slide === 0 ? 'visit' : 'engaged';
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
      .then(response => {
        if (!response.ok) sessionStorage.removeItem(key);
      })
      .catch(() => {
        try {
          sessionStorage.removeItem(key);
        } catch {
          /* Tracking must not interrupt the demo. */
        }
      });
  }, [slide]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('button, a, input, textarea, select, summary')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        setSlide(value => Math.max(0, Math.min(2, value + (e.key === 'ArrowRight' ? 1 : -1))));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [slide]);

  useEffect(() => {
    setStage(0);
    if (slide !== 1) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStage(3);
      return;
    }
    const timers = [
      setTimeout(() => setStage(1), 350),
      setTimeout(() => setStage(2), 1050),
      setTimeout(() => setStage(3), 1850),
    ];
    return () => timers.forEach(clearTimeout);
  }, [slide, replay]);

  const filteredRows = rows.filter(row => matchesFilter(row, filter));

  function next() {
    if (slide === 2) {
      setFilter('clean');
      setSlide(0);
    } else {
      setSlide(slide + 1);
    }
  }

  const currentSlide = slides[slide]!;
  const added = slide === 1 && stage >= 2;
  const currentFilter = filterMeta.find(f => f.id === filter)!;

  const codeLines: CodeLine[] = [
    ...(added ? [{ text: 'from datafog_core import scan', added: true }, ''] : []),
    '@chunker(version="training-ingestion-v2", num_cpus=0.25)',
    'def prepare_training_rows(raw_text):',
    '    for chunk_index, text in split_chunks(raw_text):',
    ...(added
      ? [
          { text: '        findings = scan(text, {"entities": [', added: true },
          { text: '            "EMAIL", "PHONE", "SSN", "CREDIT_CARD",', added: true },
          { text: '        ]})', added: true },
        ]
      : []),
    '        yield TrainingRow(',
    '            chunk_index=chunk_index,',
    '            text=text,',
    ...(added
      ? [
          { text: '            has_pii=bool(findings),', added: true },
          { text: '            pii_types=sorted({', added: true },
          { text: '                f.entity_type for f in findings', added: true },
          { text: '            }),', added: true },
        ]
      : []),
    '        )',
  ];

  const schemaLines: CodeLine[] = [
    'class TrainingRow(NamedTuple):',
    '    chunk_index: int',
    '    text: str',
    ...(added
      ? [
          { text: '    has_pii: bool', added: true },
          { text: '    pii_types: list[str]', added: true },
        ]
      : []),
  ];

  function downloadManifest() {
    const manifest = {
      table_name: savedResult.table_name,
      version: savedResult.version,
      job_id: savedResult.job_id,
      filter: currentFilter.predicate,
      rows: filteredRows.map(r => ({
        asset_id: r.asset_id,
        chunk_index: r.chunk_index,
        split: r.split,
        title: r.title,
        has_pii: r.has_pii,
        pii_types: r.pii_types,
      })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'training-batch-manifest.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="page">
      <header className="brandbar">
        <div className="brand-lockup">
          <a href="https://www.lancedb.com/" target="_blank" rel="noreferrer" className="lancedb-link" aria-label="LanceDB">
            <img
              alt="LanceDB"
              src="https://cdn.prod.website-files.com/69a866b324926425eccc4cf5/69ab0db86188576e86d098f7_c1b5a4653a6fa4cc4b2ff7641e1276b1_lanceDB_logo.avif"
            />
          </a>
          <span className="cross" aria-hidden="true">
            ×
          </span>
          <a href="https://datafog.ai" target="_blank" rel="noreferrer" className="datafog-link" aria-label="DataFog">
            <img src="/datafog-logo.svg" alt="DataFog" width="108" height="22" />
          </a>
        </div>
      </header>

      <nav className="stepper" aria-label="Walkthrough steps">
        {slides.map((item, index) => (
          <button
            key={item.nav}
            type="button"
            className="step-tab"
            aria-current={index === slide ? 'step' : undefined}
            onClick={() => setSlide(index)}
          >
            <span className="step-num">{index + 1}.</span>
            <span>{item.nav}</span>
          </button>
        ))}
      </nav>

      <main>
        <section className={`slide slide-${slide}`} key={slide} aria-labelledby="slide-heading">
          <div className="hero">
            <h1 id="slide-heading">{currentSlide.heading}</h1>
            <p className="intro">{currentSlide.intro}</p>
          </div>

          {slide < 2 && (
            <>
              <div className={`workflow stage-${slide === 1 ? stage : 0}`}>
                <div className="code-panel">
                  <div className="panel-head">
                    <span className="panel-label">Ingestion UDF</span>
                    <span className={`panel-note ${added ? 'added' : ''}`}>
                      {slide === 0
                        ? 'Existing chunking function'
                        : added
                          ? '+ DataFog scan inside existing UDF'
                          : 'Adding DataFog…'}
                    </span>
                  </div>
                  <Code lines={codeLines} />
                  <div className="schema-inline">
                    <div className="panel-head">
                      <span className="panel-label">Output table schema</span>
                      <span className={`panel-note ${added ? 'added' : ''}`}>
                        {added ? '+ 2 entity columns' : '2 base columns'}
                      </span>
                    </div>
                    <Code lines={schemaLines} />
                  </div>
                </div>

                <div className="transfer" aria-hidden="true">
                  <span className={`transfer-label ${added ? 'active' : ''}`}>
                    <span>{slide === 1 ? 'DataFog' : 'Ingest'}</span>
                    <Icon name="right" />
                  </span>
                  <i />
                  <i />
                  <i />
                </div>

                <div className="workflow-table">
                  <TrainingTable
                    tableRows={rows}
                    enriched={slide === 1 && stage === 3}
                    onReplay={slide === 1 ? () => setReplay(value => value + 1) : undefined}
                  />
                </div>
              </div>

              <p className="checks-note">
                This example checks for email addresses, phone numbers, Social Security numbers, and credit card numbers.
              </p>
            </>
          )}

          {slide === 2 && (
            <>
              <div className="filter-bar">
                <div className="filters" role="group" aria-label="Filter training rows">
                  {filterMeta.map(item => {
                    const count = rows.filter(r => matchesFilter(r, item.id)).length;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={filter === item.id}
                        onClick={() => setFilter(item.id)}
                      >
                        <span>{item.label}</span>
                        <span className="filter-count">{count}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="query">
                  <span className="query-label">LanceDB query</span>
                  <code>
                    {`training_data.search()${currentFilter.predicate ? `.where("${currentFilter.predicate}")` : ''}`}
                  </code>
                </div>
              </div>

              <TrainingTable tableRows={filteredRows} enriched showDetails />
              <div className="manifest-row">
                <button type="button" className="secondary" onClick={downloadManifest}>
                  <Icon name="download" /> Download batch manifest (JSON)
                </button>
              </div>

              <section className="implementation">
                <details>
                  <summary>
                    Full Geneva UDF &amp; pipeline code <Icon name="down" />
                  </summary>
                  <p>
                    DataFog runs inside a standard Geneva <code>@chunker</code> UDF so entity columns are computed once
                    at ingestion and stored alongside each training chunk in LanceDB.
                  </p>
                  <Code
                    text={`from typing import Iterator, NamedTuple, Optional\nfrom geneva import chunker\nfrom datafog_core import scan\n\n${savedResult.udf}\n${savedResult.pipeline}`}
                  />
                </details>

                <details>
                  <summary>
                    Run it locally (Python) <Icon name="down" />
                  </summary>
                  <p>
                    Download the standalone script to run DataFog Core against a local LanceDB table with the same 6
                    sample support conversations.
                  </p>
                  <a className="secondary" href="/recipe/build_training_batch.py" download>
                    <Icon name="download" /> Download Python example
                  </a>
                  <pre>
                    <code>{`python3.12 -m venv .venv\nsource .venv/bin/activate\npip install datafog-core==0.5.0b3 lancedb==0.41.0\n\npython build_training_batch.py --policy exclude`}</code>
                  </pre>
                </details>

                <details>
                  <summary>
                    About this example <Icon name="down" />
                  </summary>
                  <p>
                    These conversations are fictional. This walkthrough replays verified results from DataFog Core
                    (0.5.0-beta.3), LanceDB (0.41.0), and Geneva (0.17.0). The sample data never leaves your browser.
                    This sample runs deterministic checks for email addresses, phone numbers, Social Security numbers,
                    and credit card numbers; for custom or contextual entities (names in prose, organizations, medical
                    or legal terms), the same UDF supports local models with no external LLM API calls.
                  </p>
                </details>
              </section>

              <footer className="partner-footer">
                <p>Works with LanceDB OSS, LanceDB Cloud, and Geneva UDFs</p>
                <div className="footer-links">
                  <a href="https://datafog.ai" target="_blank" rel="noreferrer">
                    datafog.ai <Icon name="external" />
                  </a>
                  <a href="https://github.com/DataFog/datafog-lance-context" target="_blank" rel="noreferrer">
                    GitHub <Icon name="external" />
                  </a>
                </div>
              </footer>
            </>
          )}
        </section>
      </main>

      <nav className="slide-nav" aria-label="Slide navigation">
        <button
          type="button"
          className="nav-button"
          disabled={slide === 0}
          onClick={() => setSlide(slide - 1)}
          aria-label="Previous step"
        >
          <Icon name="left" />
          <span>Back</span>
        </button>

        <div className="progress" aria-hidden="true">
          {slides.map((item, index) => (
            <button
              key={item.nav}
              type="button"
              tabIndex={-1}
              aria-current={index === slide ? 'step' : undefined}
              onClick={() => setSlide(index)}
            >
              <span />
            </button>
          ))}
        </div>

        <button type="button" className="nav-button next" onClick={next}>
          <span>{slide === 2 ? 'Restart' : 'Next'}</span>
          <Icon name={slide === 2 ? 'replay' : 'right'} />
        </button>
      </nav>
    </div>
  );
}
