import { useState } from 'react';
import type { ArtifactLink } from '@appystack/shared';

const KIND_LABEL: Record<ArtifactLink['kind'], string> = {
  spec: 'Spec',
  help: 'Help',
  tutorial: 'Tutorial',
  dashboard: 'Dashboard',
};

/** Link cards to claude.ai artifacts (they cannot be iframed into a local app). */
export default function ArtifactLinks({ title, links }: { title: string; links: ArtifactLink[] }) {
  if (!links.length) return null;
  return (
    <section aria-label={title} className="rounded border border-border-raised bg-card p-3">
      <h2 className="font-bebas text-xl tracking-wider text-foreground">{title}</h2>
      <ul className="mt-2 flex flex-wrap gap-3">
        {links.map((link) => (
          <li
            key={link.url}
            className="flex items-center gap-3 rounded border border-border bg-surface px-3 py-2 max-w-xl"
          >
            <span className="text-[10px] uppercase tracking-wide text-primary font-semibold">
              {KIND_LABEL[link.kind]}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">{link.title}</span>
              {link.summary && (
                <span className="block text-xs text-muted-foreground">{link.summary}</span>
              )}
            </span>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 rounded bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
            >
              Open
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const PILL =
  'inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-full font-medium bg-muted-foreground/10 text-muted-foreground cursor-pointer hover:opacity-80 transition-opacity';

/** Header pill: one link opens directly, several open a small dropdown. */
export function ArtifactMenu({ title, links }: { title: string; links: ArtifactLink[] }) {
  const [open, setOpen] = useState(false);
  if (!links.length) return null;
  if (links.length === 1) {
    return (
      <a href={links[0].url} target="_blank" rel="noreferrer" className={PILL}>
        {title}
      </a>
    );
  }
  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={PILL}>
        {title} <span aria-hidden="true">&#9662;</span>
      </button>
      {open && (
        <ul className="absolute right-0 top-full z-50 mt-1 w-72 rounded border border-border bg-card py-1 shadow-md">
          {links.map((link) => (
            <li key={link.url}>
              <a
                href={link.url}
                target="_blank"
                rel="noreferrer"
                onClick={() => setOpen(false)}
                className="flex items-baseline gap-2 px-3 py-2 hover:bg-surface"
              >
                <span className="text-sm text-foreground">{link.title}</span>
                <span className="ml-auto text-[10px] uppercase tracking-wide text-primary font-semibold">
                  {KIND_LABEL[link.kind]}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
