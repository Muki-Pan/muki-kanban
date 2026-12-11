'use strict';

const http = require('http');
const path = require('path');
const { createStore } = require('./store');
const { handleRequest } = require('./api');

const PORT = Number(process.env.PORT || 8788);
const seedPath = process.env.SPIKE_SEED || path.join(__dirname, '..', 'fixtures', 'seed.json');
const store = createStore(seedPath);

const server = http.createServer((req, res) => {
  handleRequest(store, req, res).catch((err) => {
    console.error(err);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'internal_error' }));
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    JSON.stringify({
      event: 'listening',
      url: `http://127.0.0.1:${PORT}`,
      health: `http://127.0.0.1:${PORT}/health`,
      note: 'mock memory store; D1-shaped contracts only',
    })
  );
});

module.exports = { server, store };
