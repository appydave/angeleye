import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Header from './Header.js';
import { ArtifactMenu } from './ArtifactLinks.js';
import { WATCHER_ARTIFACTS } from '../config/artifacts.js';

vi.mock('./GitSyncPill.js', () => ({ default: () => null }));

describe('Header "Spec and help"', () => {
  it('links to the artifact in a new tab', () => {
    render(<Header />);
    const link = screen.getByRole('link', { name: 'Spec and help' });
    expect(link).toHaveAttribute('href', WATCHER_ARTIFACTS[0].url);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('lists title and kind in a dropdown when there are several', () => {
    const second = { kind: 'help' as const, title: 'Second', url: 'https://example.com/2' };
    render(<ArtifactMenu title="Spec and help" links={[...WATCHER_ARTIFACTS, second]} />);
    fireEvent.click(screen.getByRole('button', { name: /Spec and help/ }));
    expect(screen.getByRole('link', { name: /Second.*Help/ })).toHaveAttribute('href', second.url);
  });
});
