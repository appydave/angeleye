/**
 * supertest listens on the wildcard address and then connects to 127.0.0.1. macOS lets that port be one
 * another program already holds on 127.0.0.1, so the request reaches that program: tests then fail with
 * a stranger's status code. Bind the test server to 127.0.0.1 itself, which the system refuses to share.
 */
import type { Server } from 'node:net';
import request from 'supertest';

interface PendingTest {
  url: string;
  _server?: Server;
  _loopbackPath?: string;
}

const proto = (request as unknown as { Test: { prototype: Record<string, unknown> } }).Test
  .prototype;
const serverAddress = proto['serverAddress'] as (app: Server, path: string) => string;
const end = proto['end'] as (fn?: unknown) => unknown;

proto['serverAddress'] = function (this: PendingTest, app: Server, path: string) {
  if (app.address()) return serverAddress.call(this, app, path);
  this._server = app.listen(0, '127.0.0.1');
  this._loopbackPath = path;
  return `http://127.0.0.1:0${path}`; // the port is known once it is listening
};

// Naming a host makes listen() asynchronous, so the request waits for it.
proto['end'] = function (this: PendingTest, fn?: unknown) {
  const server = this._server;
  if (!server || this._loopbackPath === undefined || server.listening) return end.call(this, fn);
  server.once('listening', () => {
    const { port } = server.address() as { port: number };
    this.url = `http://127.0.0.1:${port}${this._loopbackPath}`;
    end.call(this, fn);
  });
  return this;
};
