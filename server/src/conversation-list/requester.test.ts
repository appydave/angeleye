import { describe, expect, it } from 'vitest';
import { isFromThisMac } from './requester.js';

const local = '127.0.0.1';
describe('is the page open on this Mac', () => {
  it.each([
    [
      'a call straight to the server: nothing proves where it came from',
      { host: 'localhost:5051' },
      local,
      false,
    ],
    [
      'a proxy that forwards nothing',
      { host: 'localhost:5051', 'x-forwarded-host': 'localhost:5050' },
      local,
      false,
    ],
    [
      'the page through the proxy on this Mac',
      { host: 'localhost:5051', 'x-forwarded-for': '::1', 'x-forwarded-host': 'localhost:5050' },
      '::ffff:127.0.0.1',
      true,
    ],
    [
      'an IPv4 page through the proxy',
      {
        host: 'localhost:5051',
        'x-forwarded-for': '127.0.0.1',
        'x-forwarded-host': '127.0.0.1:5050',
      },
      local,
      true,
    ],
    [
      'another Mac through the proxy',
      { host: 'localhost:5051', 'x-forwarded-for': '100.64.1.2', 'x-forwarded-host': 'mac-b:5050' },
      local,
      false,
    ],
    [
      'a made-up address behind a local one',
      { host: 'localhost:5051', 'x-forwarded-for': '127.0.0.1, 100.64.1.2' },
      local,
      false,
    ],
    [
      'a made-up address in front of a local one',
      { host: 'localhost:5051', 'x-forwarded-for': '100.64.1.2, 127.0.0.1' },
      local,
      false,
    ],
    ['an empty forwarded address', { host: 'localhost:5051', 'x-forwarded-for': '' }, local, false],
    [
      'a forwarded host of another name',
      {
        host: 'localhost:5051',
        'x-forwarded-for': '127.0.0.1',
        'x-forwarded-host': 'evil.example',
      },
      local,
      false,
    ],
    ['a host of another name', { host: 'evil.example:5051' }, local, false],
    ['no host', {}, local, false],
    ['a socket that is not local', { host: 'localhost:5051' }, '100.64.1.2', false],
    ['no socket address', { host: 'localhost:5051' }, undefined, false],
    [
      'the standard Forwarded header, another Mac',
      { host: 'localhost:5051', forwarded: 'for=100.64.1.2;proto=http' },
      local,
      false,
    ],
    [
      'the standard Forwarded header, this Mac',
      { host: 'localhost:5051', 'x-forwarded-for': '127.0.0.1', forwarded: 'for=127.0.0.1' },
      local,
      true,
    ],
    [
      'a Forwarded header that says nothing',
      { host: 'localhost:5051', forwarded: 'proto=http' },
      local,
      false,
    ],
    [
      'x-real-ip of another Mac',
      { host: 'localhost:5051', 'x-real-ip': '100.64.1.2' },
      local,
      false,
    ],
    [
      'a login proxy header',
      { host: 'localhost:5051', 'tailscale-user-login': 'someone' },
      local,
      false,
    ],
    ['a Via header', { host: 'localhost:5051', via: '1.1 proxy' }, local, false],
  ])('%s', (_who, headers, remote, ok) => expect(isFromThisMac(headers, remote)).toBe(ok));
});
