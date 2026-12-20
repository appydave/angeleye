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
