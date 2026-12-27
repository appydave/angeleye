import { describe, it, expect, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import FindView, { dayRange, freshnessLine, monthRange, type FindData } from './FindView.js';
import { navConfig } from '../config/nav.js';

afterEach(() => vi.unstubAllGlobals());

const fresh = (over: Partial<FindData['freshness'][number]> = {}) => ({
  mac: 'b',
  label: 'Mac B',
  lastGood: '2026-12-27T14:40:00Z',
  lastTry: '2026-12-27T14:40:00Z',
  why: null,
  never: false,
  ...over,
});
const item = (over = {}) => ({
  mac: 'b',
  macLabel: 'Mac B',
  sessionId: '00000000-0000-4000-8000-000000000001',
  name: 'Tomato plan',
  nameHeldBack: false,
  nameFromTyping: false,
  project: 'garden-app',
  firstDay: '2026-10-05',
  lastDay: '2026-12-10',
  daysActive: 2,
  kind: 'typed',
  places: [
    {
      mac: 'b',
      macLabel: 'Mac B',
      kind: 'claude',
      path: '~/.claude/projects/-garden/x.jsonl',
      gone: false,
    },
  ],
  ...over,
});
const data = (over: Partial<FindData> = {}): FindData => ({
  hasList: true,
  typedNamesHeldBack: false,
  command: 'npm run conversation-list:refresh',
  freshness: [fresh({ mac: 'a', label: 'Mac A' }), fresh()],
  total: 1,
  hidden: 0,
  items: [item()],
  page: 1,
  pageSize: 25,
  ...over,
});
function serve(answer: (url: URL) => FindData) {
  const fetchMock = vi.fn(async (url: string) => ({
    json: async () => ({ status: 'ok', data: answer(new URL(url, 'http://x')) }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const lastUrl = (m: ReturnType<typeof serve>) =>
  new URL(m.mock.calls.at(-1)![0] as string, 'http://x');

describe('the helpers', () => {
  it('last month and this month are in Thai time', () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in Thai time
    const now = new Date('2026-12-31T20:00:00Z');
    expect(monthRange(now, 0)).toEqual({ from: '2027-01-01', to: '2027-01-31' });
    expect(monthRange(now, -1)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange(new Date('2026-03-15T00:00:00Z'), -1)).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
  });
  it('days active are a range', () => {
    expect(dayRange('2026-10-05', '2026-12-10', 2)).toBe('5 Oct → 10 Dec · 2 days active');
    expect(dayRange('2026-10-05', '2026-10-05', 1)).toBe('5 Oct · 1 day active');
  });
  it('says in plain words which Mac was never read or could not be reached', () => {
    const lines = freshnessLine([
      fresh(),
      fresh({ label: 'Mac C', lastGood: null, never: true, why: 'Connection timed out' }),
      fresh({ label: 'Mac D', why: 'Connection refused' }),
    ]);
    expect(lines[0]).toEqual({ text: expect.stringMatching(/^Mac B: read \d/), problem: false });
    expect(lines[1]).toEqual({ text: 'Mac C: never read (Connection timed out)', problem: true });
    expect(lines[2]!.text).toMatch(/^Mac D: read .*last try failed \(Connection refused\)/);
    expect(lines[2]!.problem).toBe(true);
  });
  it('is first in the side menu', () => {
    expect(navConfig[0]!.items[0]).toMatchObject({ key: 'find', label: 'Find a conversation' });
  });
});

describe('FindView', () => {
  it('has one search box, a button for each Mac, two dates and the results', async () => {
    serve(() => data());
    render(<FindView />);
    await waitFor(() => expect(screen.getByText('Tomato plan')).toBeTruthy());
    expect(screen.getByLabelText('Search')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mac A' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mac B' })).toBeTruthy();
    expect(screen.getByLabelText('From')).toBeTruthy();
    expect(screen.getByLabelText('To')).toBeTruthy();
    expect(screen.getByText('1 conversation')).toBeTruthy();
    expect(screen.getByText(/5 Oct → 10 Dec · 2 days active/)).toBeTruthy();
    expect(screen.getByTestId('freshness').textContent).toMatch(/Mac B: read/);
  });

  it('sends what is typed, the Mac buttons and the dates', async () => {
    const fetchMock = serve(() => data());
    render(<FindView />);
    await waitFor(() => expect(screen.getByText('Tomato plan')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'garden tomato' } });
    await waitFor(() => expect(lastUrl(fetchMock).searchParams.get('q')).toBe('garden tomato'));
    fireEvent.click(screen.getByRole('button', { name: 'Mac B' }));
    await waitFor(() => expect(lastUrl(fetchMock).searchParams.get('macs')).toBe('b'));
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T00:00:00Z') });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Last month' }));
      await waitFor(() => expect(lastUrl(fetchMock).searchParams.get('from')).toBe('2026-11-01'));
      expect(lastUrl(fetchMock).searchParams.get('to')).toBe('2026-11-30');
      fireEvent.click(screen.getByRole('button', { name: 'This month' }));
      await waitFor(() => expect(lastUrl(fetchMock).searchParams.get('from')).toBe('2026-12-01'));
      expect(lastUrl(fetchMock).searchParams.get('to')).toBe('2026-12-31');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a result to show where the full copy is, with a copy button', async () => {
    serve(() => data());
    render(<FindView />);
    await waitFor(() => expect(screen.getByText('Tomato plan')).toBeTruthy());
    expect(screen.queryByText(/projects\/-garden/)).toBeNull();
    fireEvent.click(screen.getByText('Tomato plan'));
    expect(screen.getByText(/Mac B: ~\/\.claude\/projects\/-garden\/x\.jsonl/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('says how many script and helper runs match, never shows them as “nothing found”, and shows them on one click', async () => {
    const fetchMock = serve((url) =>
      url.searchParams.get('hidden') === '1'
        ? data({
            total: 2,
            hidden: 0,
            items: [item(), item({ sessionId: 'x2', name: 'nightly', kind: 'script' })],
          })
        : data({ total: 0, hidden: 4, items: [] })
    );
    render(<FindView />);
    await waitFor(() => expect(screen.getByTestId('count').textContent).toMatch(/Nothing found/));
    expect(screen.getByTestId('count').textContent).toMatch(
      /4 script and helper runs also match, not shown/
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show them' }));
    await waitFor(() => expect(screen.getByText('nightly')).toBeTruthy());
    expect(lastUrl(fetchMock).searchParams.get('hidden')).toBe('1');
    expect(screen.getByText('script')).toBeTruthy();
  });

  it('says nothing found, and that a Mac was never read, so it may be there', async () => {
    serve(() =>
      data({
        total: 0,
        items: [],
        freshness: [
          fresh({ mac: 'a', label: 'Mac A' }),
          fresh({ label: 'Mac C', mac: 'c', lastGood: null, never: true }),
        ],
      })
    );
    render(<FindView />);
    await waitFor(() =>
      expect(screen.getByTestId('count').textContent).toMatch(
        /Nothing found, but Mac C has never been read/
      )
    );
  });

  it('shows “name held back” and marks a name taken from typed words', async () => {
    serve(() =>
      data({
        total: 2,
        items: [
          item({ name: null, nameHeldBack: true, sessionId: 'h1' }),
          item({ name: 'pruning the tree', nameFromTyping: true, sessionId: 'h2' }),
        ],
      })
    );
    render(<FindView />);
    await waitFor(() => expect(screen.getByText('name held back')).toBeTruthy());
    expect(screen.getByText('from typing')).toBeTruthy();
  });

  it('says there is no list, and gives the command', async () => {
    serve(() => data({ hasList: false, freshness: [], items: [], total: 0 }));
    render(<FindView />);
    await waitFor(() => expect(screen.getByText(/There is no list yet/)).toBeTruthy());
    expect(screen.getByText('npm run conversation-list:refresh')).toBeTruthy();
    expect(screen.queryByLabelText('Search')).toBeNull();
  });

  it('pages, and says the total', async () => {
    const fetchMock = serve((url) =>
      data({ total: 60, page: Number(url.searchParams.get('page')), items: [item()] })
    );
    render(<FindView />);
    await waitFor(() => expect(screen.getByText('60 conversations')).toBeTruthy());
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Older' }));
    await waitFor(() => expect(lastUrl(fetchMock).searchParams.get('page')).toBe('2'));
  });

  it('shows an error from the server', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        json: async () => ({ status: 'error', error: 'The conversation list could not be read' }),
      }))
    );
    render(<FindView />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/could not be read/));
  });
});

describe('opened by another address than localhost', () => {
  it('says that names from typing are not searched, so nothing found is not read as nothing there', async () => {
    serve(() => data({ typedNamesHeldBack: true, total: 0, items: [] }));
    render(<FindView />);
    expect((await screen.findByTestId('held-back')).textContent).toContain('not shown or searched');
  });
  it('says nothing about it on the Mac that keeps the list', async () => {
    serve(() => data());
    render(<FindView />);
    await screen.findByText('Tomato plan');
    expect(screen.queryByTestId('held-back')).toBeNull();
  });
  it('Copy works where the browser gives the page no clipboard', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    const copied: string[] = [];
    document.execCommand = vi.fn(() => {
      copied.push((document.activeElement as HTMLTextAreaElement).value);
      return true;
    });
    serve(() => data());
    render(<FindView />);
    fireEvent.click(await screen.findByText('Tomato plan'));
    fireEvent.click(screen.getByText('Copy'));
    expect(await screen.findByText('Copied')).toBeTruthy();
    expect(copied).toEqual(['Mac B: ~/.claude/projects/-garden/x.jsonl']);
  });
});
