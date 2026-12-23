import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';

describe('test servers', () => {
  it('listen on 127.0.0.1 only, so no other program can hold the same port there', async () => {
    const app = express();
    app.get('/where', (req, res) => {
      res.json({ address: req.socket.localAddress, query: req.query });
    });
    const res = await request(app).get('/where?a=1').query({ b: '2' }).expect(200);
    expect(res.body).toEqual({ address: '127.0.0.1', query: { a: '1', b: '2' } });
  });
});
