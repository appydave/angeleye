import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import JobsView, { formatTokens } from './JobsView.js';

afterEach(() => vi.unstubAllGlobals());

describe('formatTokens', () => {
  it('abbreviates', () => {
    expect(formatTokens(999)).toBe('999');
    expect(formatTokens(1500)).toBe('1.5k');
    expect(formatTokens(2_500_000)).toBe('2.5M');
  });
});

describe('JobsView', () => {
  it('renders jobs from the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        json: async () => ({
          status: 'ok',
          data: {
            date: '2026-12-12',
            count: 1,
            totalUsd: 1,
            totalAud: 1.53,
            jobs: [
              {
                session: 'abcdef1234',
                started: '2026-12-12T01:02:03.000Z',
                sender: 'lead@exec',
                prompt: 'do the thing',
                model: 'claude-opus-5-5',
                turns: 3,
                input: 10,
                output: 20,
                cacheWrite: 0,
                cacheRead: 1000,
                usd: 1,
                aud: 1.53,
              },
            ],
          },
        }),
      })
    );
    render(<JobsView />);
    await waitFor(() => expect(screen.getByText('do the thing')).toBeTruthy());
    expect(screen.getByText('lead@exec')).toBeTruthy();
    expect(screen.getByText('abcdef12')).toBeTruthy();
  });
});
