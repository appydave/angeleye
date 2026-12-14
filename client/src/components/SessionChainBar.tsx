import { useEffect, useState } from 'react';

export interface ChainMemberDto {
  session_id: string;
  known: boolean;
  name: string | null;
  started_at: string | null;
  size_bytes: number | null;
  via: string | null;
}

export interface ChainDto {
  session_id: string;
  chain: ChainMemberDto[];
  index: number;
  continued_from: { id: string; via: string }[];
  continued_in: string[];
}

function fmtSize(b: number | null): string {
  if (b === null) return '';
  return b < 1024
    ? `${b} B`
    : b < 1048576
      ? `${(b / 1024).toFixed(0)} KB`
      : `${(b / 1048576).toFixed(1)} MB`;
}

const linkStyle = {
  color: '#2471a3',
  textDecoration: 'underline',
  background: 'none',
  border: 'none',
  padding: 0,
  cursor: 'pointer',
  fontFamily: 'monospace',
  fontSize: 11,
} as const;

/** "Continued from X (via clear)" / "Continued in Y" + expandable whole-chain list. Renders nothing for unchained sessions. */
export default function SessionChainBar({
  sessionId,
  onSelect,
}: {
  sessionId: string | null;
  onSelect?: (id: string) => void;
}) {
  const [data, setData] = useState<ChainDto | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setData(null);
    setOpen(false);
    if (!sessionId) return;
    let cancelled = false;
    fetch(`/api/sessions/${sessionId}/chain`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { status?: string; data?: ChainDto } | null) => {
        if (!cancelled && j?.status === 'ok' && j.data) setData(j.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  if (!data || data.chain.length < 2) return null;

  const link = (id: string) =>
    onSelect ? (
      <button type="button" style={linkStyle} onClick={() => onSelect(id)}>
        {id.slice(0, 8)}
      </button>
    ) : (
      <span style={{ fontFamily: 'monospace', fontSize: 11 }}>{id.slice(0, 8)}</span>
    );

  return (
    <div
      className="shrink-0"
      style={{
        background: '#f5f1eb',
        padding: '6px 20px',
        borderBottom: '1px solid #d4cdc4',
        fontSize: 12,
        color: '#7a6e5e',
      }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {data.continued_from.map((l) => (
          <span key={`${l.id}-${l.via}`}>
            Continued from {link(l.id)} (via {l.via})
          </span>
        ))}
        {data.continued_in.map((id) => (
          <span key={id}>Continued in {link(id)}</span>
        ))}
        <button
          type="button"
          style={{ ...linkStyle, fontFamily: 'inherit', fontSize: 12 }}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Hide chain' : `View chain (${data.chain.length} sessions)`}
        </button>
      </div>
      {open && (
        <ol style={{ margin: '6px 0 0', paddingLeft: 18 }}>
          {data.chain.map((m) => (
            <li
              key={m.session_id}
              style={{ fontWeight: m.session_id === data.session_id ? 700 : 400 }}
            >
              {link(m.session_id)} {m.name ?? (m.known ? '' : '(not ingested)')}
              {m.started_at ? ` · ${m.started_at.slice(0, 16).replace('T', ' ')}` : ''}
              {m.size_bytes !== null ? ` · ${fmtSize(m.size_bytes)}` : ''}
              {m.via ? ` · via ${m.via}` : ''}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
