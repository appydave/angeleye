import { describe, expect, it } from 'vitest';
import { isThisMac, mayAnswer, ownDevices } from '../../own-network';

const status = {
  Self: { UserID: 1, TailscaleIPs: ['100.64.0.1', 'fd7a:115c:a1e0::1'] },
  Peer: {
    a: { UserID: 1, TailscaleIPs: ['100.64.0.2'] },
    teammate: { UserID: 2, TailscaleIPs: ['100.64.0.3'] },
    tagged: { UserID: 1, TailscaleIPs: ['100.64.0.4'], Tags: ['tag:server'] },
  },
};
const own = new Set(ownDevices(status));

describe('who the page answers', () => {
  it('knows this Mac', () => {
    for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) expect(isThisMac(a)).toBe(true);
    for (const a of ['1127.0.0.1', '192.168.20.12', '127.evil', '', undefined])
      expect(isThisMac(a)).toBe(false);
  });
  it("takes only the owner's devices from Tailscale", () => {
    expect([...own]).toEqual(['100.64.0.1', 'fd7a:115c:a1e0::1', '100.64.0.2']);
    expect(ownDevices({})).toEqual([]);
    expect(ownDevices({ Self: {}, Peer: { x: { TailscaleIPs: ['100.64.0.9'] } } })).toEqual([]);
  });
  it.each([
    ['this Mac', '127.0.0.1', '127.0.0.1', true],
    ['own device', '::ffff:100.64.0.1', '::ffff:100.64.0.2', true],
    ['teammate', '100.64.0.1', '100.64.0.3', false],
    ['office network', '192.168.20.11', '192.168.20.12', false],
    ['this Mac by its office address', '192.168.20.11', '192.168.20.11', false],
    ['office device asking for the Tailscale address', '100.64.0.1', '192.168.20.12', false],
    ['unknown', undefined, undefined, false],
  ])('%s', (_who, on, from, ok) => expect(mayAnswer(own, on, from)).toBe(ok));
  it('lets only this Mac in while Tailscale is off', () => {
    expect(mayAnswer(new Set(), '127.0.0.1', '::1')).toBe(true);
    expect(mayAnswer(new Set(), '100.64.0.1', '100.64.0.2')).toBe(false);
  });
});
