import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createArena, clamp } from './eat-to-grow-arena.mjs';

const port = Number(process.env.EAT_TO_GROW_PORT || 8788);
const allowedOrigins = new Set((process.env.EAT_TO_GROW_ORIGINS || 'https://ian-liu17.github.io').split(',').map(origin => origin.trim()));
let arena = createArena({ local:false });
const sessions = new Map();
let botNames = [];
function resetCity() {
  arena = createArena({ local:false });
  arena.actors[0].name = 'LimeBean';
  botNames = arena.actors.map(actor => actor.name);
}

function release(token, session) {
  arena.replaceActor(session.actor, botNames[session.actor.id], true);
  sessions.delete(token);
}

setInterval(() => {
  const time = Date.now();
  for (const [token, session] of sessions) {
    if (time - session.seen > 15000) release(token, session);
    else if (time - session.seen > 420) session.actor.input = {};
  }
  if (sessions.size) arena.step(0.05);
}, 50);

const assets = new Map([
  ['eat-to-grow.html', 'text/html'],
  ['eat-to-grow.css', 'text/css'],
  ['eat-to-grow.js', 'text/javascript'],
  ['eat-to-grow-arena.mjs', 'text/javascript'],
  ['eat-to-grow-3d.js', 'text/javascript'],
  ['vendor/three/three.module.min.js', 'text/javascript'],
  ['vendor/three/three.core.min.js', 'text/javascript']
]);

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type':'application/json', 'Cache-Control':'no-store' });
  response.end(JSON.stringify(value));
}

async function readJSON(request) {
  let text = '';
  for await (const part of request) {
    text += part;
    if (text.length > 1200) {
      const error = new Error('Request is too large.');
      error.status = 413;
      throw error;
    }
  }
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw SyntaxError('Expected a JSON object.');
  return data;
}

function pack(actor) {
  const { id, name, bot, mass, x, y, color, facing, heading, walk, swing, flash,
    jumpHeight, respawn, held, target } = actor;
  return { id, name, bot, mass, x, y, color, facing, heading, walk, swing, flash,
    jumpHeight, respawn, held, target:target?.id ?? null };
}

function snapshot(session, knownWalls) {
  const player = session.actor;
  const { x, y } = player;
  const gx = Math.floor(x / 12), gy = Math.floor(y / 12);
  const walls = gx + ':' + gy + ':' + arena.wallVersion;
  const result = {
    now:arena.now,
    id:player.id,
    actors:arena.actors.map(pack),
    boss:arena.boss,
    notice:player.notice,
    walls,
    blocks:arena.blocks.filter(block => (!block.owner || block.owner === player) &&
      Math.abs(block.x - x) <= 49 && Math.abs(block.y - y) <= 49)
      .map(({ x, y, kind }) => ({ x, y, kind }))
  };
  if (walls !== knownWalls) {
    result.lots = arena.lots.filter(lot => Math.abs(lot.x - gx * 12) <= 56 &&
      Math.abs(lot.y - gy * 12) <= 56);
  }
  return result;
}

const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const origin = request.headers.origin;
  let sameOrigin = false;
  try {
    sameOrigin = new URL(origin).host === request.headers.host;
  } catch {}
  if (origin && (sameOrigin || allowedOrigins.has(origin))) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
  }
  if (path.startsWith('/arena/')) {
    if (origin && !sameOrigin && !allowedOrigins.has(origin)) return json(response, 403, { error:'Origin is unavailable.' });
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'Access-Control-Allow-Methods':'POST', 'Access-Control-Allow-Headers':'content-type', 'Access-Control-Max-Age':'600' }).end();
      return;
    }
    if (request.method !== 'POST') return json(response, 405, { error:'POST required.' });
    try {
      const input = await readJSON(request);
      if (path === '/arena/join') {
        if (typeof input.name !== 'string' || !/^[A-Za-z][A-Za-z0-9]{1,17}$/.test(input.name)) {
          return json(response, 400, { error:'Choose a valid arena name.' });
        }
        if (!sessions.size) resetCity();
        const slot = arena.actors.find(actor => actor.bot);
        if (!slot) return json(response, 409, { error:'All 30 player slots are occupied.' });
        const actor = arena.replaceActor(slot, input.name, false);
        const token = randomUUID();
        const session = { actor, seen:Date.now(), lastInput:0 };
        sessions.set(token, session);
        return json(response, 200, { token, ...snapshot(session) });
      }
      const token = input.token;
      const session = typeof token === 'string' ? sessions.get(token) : null;
      if (!session) return json(response, 401, { error:'Arena session expired. Join again.' });
      if (path === '/arena/leave') {
        release(token, session);
        return json(response, 200, {});
      }
      if (path !== '/arena/tick') return json(response, 404, { error:'Unknown arena route.' });
      const time = Date.now();
      if (time - session.lastInput < 32) return json(response, 429, { error:'Input sent too quickly.' });
      session.seen = session.lastInput = time;
      const current = session.actor.input;
      const axis = value => Number.isFinite(value) ? clamp(value, -2.8, 2.8) : 0;
      session.actor.input = { dx:axis(input.dx), dy:axis(input.dy), jump:current?.jump || input.jump === true,
        hit:current?.hit || input.hit === true };
      return json(response, 200, snapshot(session, input.walls));
    } catch (error) {
      const status = error.status || (error instanceof SyntaxError ? 400 : 500);
      if (!response.destroyed) json(response, status, { error:status === 500 ? 'Arena server error.' : error.message });
      return;
    }
  }

  if (path === '/index.html' && request.method === 'GET') {
    response.writeHead(302, { Location:'https://ian-liu17.github.io/fun.fun/' }).end();
    return;
  }
  const asset = path === '/' ? 'eat-to-grow.html' : path.slice(1);
  if (request.method !== 'GET' || !assets.has(asset)) return json(response, 404, { error:'Page unavailable.' });
  try {
    const data = await readFile(new URL('./' + asset, import.meta.url));
    response.writeHead(200, { 'Content-Type':assets.get(asset) + '; charset=utf-8' });
    response.end(data);
  } catch {
    json(response, 404, { error:'Asset unavailable.' });
  }
});

server.listen(port, () => console.log('Eat to Grow server listening on port ' + port));
