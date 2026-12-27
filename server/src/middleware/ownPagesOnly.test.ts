import { networkInterfaces } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isOwnPage } from './ownPagesOnly.js';

const lan = Object.values(networkInterfaces())
  .flat()
  .find((one) => one && !one.internal && one.family === 'IPv4')?.address;

describe('who may ask the server', () => {
  it.each([
    ['a hook or script', 'localhost:5051', undefined, true],
    ['a hook on the held IPv6 port', '[::1]:5051', undefined, true],
    ['the page', 'localhost:5051', 'http://localhost:5050', true],
    ['a mockup served by the server', '127.0.0.1:5051', 'http://127.0.0.1:5051', true],
    ['a website', 'localhost:5051', 'https://evil.example', false],
    ['a website on the page port', 'localhost:5051', 'http://evil.example:5050', false],
    ['a lookalike name', 'localhost:5051', 'http://localhost.evil.example:5050', false],
    ['another app on this Mac', 'localhost:5051', 'http://localhost:7150', false],
    ['a file or sandboxed frame', 'localhost:5051', 'null', false],
    ['a website pointing its name here', 'evil.example:5051', undefined, false],
    ['no Host', undefined, undefined, false],
  ])('%s', (_who, host, origin, ok) => expect(isOwnPage({ host, origin })).toBe(ok));
  it.runIf(lan)('the page opened by this Mac’s address', () => {
    expect(isOwnPage({ host: 'localhost:5051', origin: `http://${lan}:5050` })).toBe(true);
  });
});
