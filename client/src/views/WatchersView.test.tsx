import { describe, it, expect, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import WatchersView, { percent } from './WatchersView.js';

afterEach(() => vi.unstubAllGlobals());

const metrics = {
  findings_today: 1,
  findings_7d: 1,
  per_day: 1,
  right: 0,
  wrong: 0,
  dont_care: 0,
  unmarked: 1,
  precision: null,
  noise: null,
  calls_today: 2,
  errors_today: 0,
  cost_today_usd: 0,
};
const IDS = [
  'frustration-go',
  'promise-made',
  'video-idea-outcome',
  'done-no-proof',
  'asked-not-looked',
  'spinning',
];

function stubApi() {
  let mark: string | null = null;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    let data: unknown;
    if (url === '/api/watchers/marks') {
      mark = JSON.parse(String(init?.body)).mark;
      data = { saved: true };
    } else if (url === '/api/watchers') {
      data = {
        machine_id: 'm4-mini',
        machine_on: true,
        config_errors: [],
        alerts: [
          {
            id: 'a1',
            ts: new Date().toISOString(),
            watcher: 'frustration-go',
            project: 'bruce-boss@exec',
            summary: 'Frustration 4/5: didnt try',
            evidence: 'you did not look',
            alert: true,
          },
        ],
        watchers: IDS.map((id) => ({
          id,
          title: `Title ${id}`,
          enabled: true,
          mode: 'live',
          model: 'haiku',
          push_enabled: false,
          push_target: 'none',
          metrics,
        })),
      };
    } else {
      data = {
        findings: [
          {
            id: 'f1',
            ts: new Date().toISOString(),
            watcher: 'spinning',
            project: 'proj',
            session_id: 'abcdefgh123',
            decided_by: 'free',
            summary: 'Bash failed 3 times',
            evidence: '',
            mark,
          },
        ],
      };
    }
    return { json: async () => ({ status: 'ok', data }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('WatchersView', () => {
  it('formats empty ratios', () => {
    expect(percent(null)).toBe('–');
    expect(percent(0.5)).toBe('50%');
  });

  it('shows six watchers, the spec link and findings', async () => {
    stubApi();
    render(<WatchersView />);
    await waitFor(() => expect(screen.getByText('Bash failed 3 times')).toBeTruthy());
    for (const id of IDS) expect(screen.getByTestId(`watcher-${id}`)).toBeTruthy();
    const help = screen.getByRole('region', { name: 'Spec and help' });
    expect(within(help).getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(
      'https://claude.ai/artifact/1a8VinQ6VGijtRRpyzpGGP'
    );
  });

  it('shows frustration alerts of 4 or more at the top', async () => {
    stubApi();
    render(<WatchersView />);
    const box = await screen.findByTestId('watcher-alerts');
    expect(within(box).getByText(/Frustration 4\/5: didnt try/)).toBeTruthy();
    expect(within(box).getByText(/bruce-boss@exec/)).toBeTruthy();
  });

  it('saves a mark on click and clears it on a second click', async () => {
    const fetchMock = stubApi();
    render(<WatchersView />);
    const wrong = await screen.findByRole('button', { name: 'Wrong' });
    fireEvent.click(wrong);
    await waitFor(() => expect(wrong.getAttribute('aria-pressed')).toBe('true'));
    fireEvent.click(wrong);
    await waitFor(() => expect(wrong.getAttribute('aria-pressed')).toBe('false'));
    const bodies = fetchMock.mock.calls
      .filter(([u]) => u === '/api/watchers/marks')
      .map(([, init]) => JSON.parse(String(init?.body)).mark);
    expect(bodies).toEqual(['wrong', null]);
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
  });
});
