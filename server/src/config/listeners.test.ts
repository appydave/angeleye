import { describe, it, expect } from 'vitest';
import { listenersToClear } from './listeners.js';

const LSOF = [
  'p10', 'f20', 'tIPv4', 'n127.0.0.1:5051',
  'p11', 'f21', 'tIPv6', 'n[::1]:5051',
  'p12', 'f22', 'tIPv6', 'n*:5051',
  'p13', 'f23', 'tIPv4', 'n192.0.2.1:5051',
].join('\n'); // prettier-ignore

describe('listenersToClear', () => {
  it('leaves the holder on [::1] when the server binds 127.0.0.1', () => {
    expect(listenersToClear(LSOF, '127.0.0.1', 5051)).toEqual(['10', '12']);
  });

  it('clears every IPv4 listener for 0.0.0.0, still not the holder', () => {
    expect(listenersToClear(LSOF, '0.0.0.0', 5051)).toEqual(['10', '12', '13']);
  });

  it('finds a stale server on whatever address is asked for', () => {
    expect(listenersToClear(LSOF, '192.0.2.1', 5051)).toEqual(['12', '13']);
    expect(listenersToClear(LSOF, '::1', 5051)).toEqual(['11', '12']);
    expect(listenersToClear(LSOF, 'localhost', 5051)).toEqual(['10', '11', '12']);
  });
});
