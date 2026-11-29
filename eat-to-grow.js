import { createArena, WORLD, BOSS_MASS, HOLD_SECONDS, bodySize, biteSize, clamp, distance } from './eat-to-grow-arena.mjs';

const $ = id => document.getElementById(id);
const canvas = $('city');
const ctx = canvas.getContext('2d');
const arena = createArena();
let { player, actors, boss, blocks, lots, cellAt } = arena;
const pool = arena.names;
const colors = ['#83d6ce', '#dc956b', '#9a9cd9', '#d1b864', '#d37c9a', '#88ac72'];
const keys = new Set();
let namesOffset = 0;
let playing = false;
let tracking = false;
let now = 0;
let lastFrame = 0;
let nextHUD = 0;
let wallVersion = 0;
let noticeUntil = 0;
let pointer = null;
let view = { width: 0, height: 0, zoom: 16, x: player.x, y: player.y };
let leader = player;
let cityView = null;
let yaw = Math.PI / 2;
let pitch = 0.12;
let jumpQueued = false;
let hitQueued = false;
let drag = null;
let joining = false;
let connection = null;
let nextPoll = 0;
const onlineMode = $('onlineMode');
const onlineStatus = $('onlineStatus');
const serverAddress = $('serverAddress');
const requestedServer = new URLSearchParams(location.search).get('arena');
if (requestedServer) {
  serverAddress.value = requestedServer;
  onlineMode.checked = true;
  $('onlineOptions').open = true;
}
import('./eat-to-grow-3d.js').then(({ createCityView }) => {
  cityView = createCityView(canvas);
  canvas.after(cityView.canvas);
  canvas.classList.add('has-voxel-view');
}).catch(() => {
  document.body.classList.add('map-view');
});

function chooseNames() {
  $('names').replaceChildren(...pool.slice(namesOffset, namesOffset + 5).map(name => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', () => start(name));
    return button;
  }));
  namesOffset = (namesOffset + 5) % 115;
}

async function request(base, action, data) {
  const response = await fetch(base + '/arena/' + action, {
    method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(data),
    signal:AbortSignal.timeout(6000)
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.error || 'Unable to reach the arena.');
  return value;
}

function serverURL() {
  const url = new URL(serverAddress.value.trim() || location.origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw Error('Enter the origin of an Eat to Grow arena server.');
  if (location.protocol === 'https:' && url.protocol !== 'https:') throw Error('The arcade needs an HTTPS arena server.');
  return url.origin;
}

function applySnapshot(value, active) {
  now = value.now;
  for (const state of value.actors) {
    const actor = active.actors[state.id];
    Object.assign(actor, { held:0, jumpHeight:0, respawn:0, swing:0, walk:0, flash:0 }, state);
  }
  for (const actor of active.actors) actor.target = active.actors[actor.target] || null;
  actors = active.actors;
  player = actors[value.id];
  Object.assign(boss, value.boss);
  blocks = value.blocks;
  if (value.lots) {
    lots = value.lots;
    const index = new Map();
    for (const lot of lots) for (const cell of lot.cells) index.set(cell.y * WORLD + cell.x, cell);
    cellAt = (x, y) => index.get(Math.round(y) * WORLD + Math.round(x));
    wallVersion++;
  }
  active.walls = value.walls;
  player.notice = value.notice;
}

async function start(name) {
  if (joining || playing) return;
  joining = true;
  onlineStatus.textContent = '';
  if (onlineMode.checked) {
    onlineStatus.textContent = 'Joining the shared city?';
    try {
      const base = serverURL();
      const value = await request(base, 'join', { name });
      connection = { base, token:value.token, actors:value.actors.map(() => ({})), pending:false };
      boss = { ...arena.boss };
      applySnapshot(value, connection);
    } catch (error) {
      joining = false;
      onlineStatus.textContent = error instanceof TypeError || error instanceof SyntaxError
        ? 'Arena server unreachable. Check its address or choose solo play.' : error.message;
      return;
    }
  } else {
    player.name = name;
  }
  joining = false;
  playing = true;
  $('overlay').hidden = true;
  canvas.focus({ preventScroll:true });
  message('Walk over the glowing crumbs to grow.');
  updateHUD();
}

function disconnect(error) {
  connection = null;
  jumpQueued = hitQueued = false;
  pointer = drag = null;
  ({ player, actors, boss, blocks, lots, cellAt } = arena);
  now = arena.now;
  playing = false;
  keys.clear();
  document.exitPointerLock?.();
  $('overlay').hidden = false;
  onlineStatus.textContent = error;
  $('notice').textContent = '';
  nextHUD = 0;
  updateHUD();
}

function postInput(timestamp) {
  const active = connection;
  if (active.pending || timestamp < nextPoll) return;
  nextPoll = timestamp + 52;
  active.pending = true;
  request(active.base, 'tick', { token:active.token, walls:active.walls, ...readInput() })
    .then(value => { if (active === connection) applySnapshot(value, active); })
    .catch(error => { if (active === connection) disconnect(error.message); })
    .finally(() => { active.pending = false; });
}

window.addEventListener('pagehide', () => {
  if (connection) fetch(connection.base + '/arena/leave', {
    method:'POST', headers:{ 'Content-Type':'application/json' },
    body:JSON.stringify({ token:connection.token }), keepalive:true
  }).catch(() => {});
});

function message(value, seconds = 3) {
  $('notice').textContent = value;
  noticeUntil = now + seconds;
}

function readInput() {
  const dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
  const dy = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
  let x = dx * 2, y = dy * 2;
  if (cityView) {
    const forward = -dy + (drag?.moving ? 1 : 0);
    x = 2 * (Math.sin(yaw) * forward - Math.cos(yaw) * dx);
    y = 2 * (Math.cos(yaw) * forward + Math.sin(yaw) * dx);
  } else if (!dx && !dy && pointer) {
    x = (pointer.x - view.width / 2) / view.zoom;
    y = (pointer.y - view.height * 0.54) / (view.zoom * 0.69);
  }
  const input = { dx:x, dy:y, jump:jumpQueued, hit:hitQueued };
  jumpQueued = hitQueued = false;
  return input;
}

function attack() { hitQueued = true; }

function simulate(dt, timestamp) {
  if (connection) postInput(timestamp);
  else {
    player.input = readInput();
    arena.step(dt);
    now = arena.now;
    wallVersion = arena.wallVersion;
  }
  if (player.notice?.until > now) message(player.notice.text, player.notice.until - now);
  if (noticeUntil <= now && $('notice').textContent) $('notice').textContent = '';
  if (nextHUD <= now) {
    nextHUD = now + 0.25;
    updateHUD();
  }
}

function updateHUD() {
  const ranked = actors.slice().sort((a, b) => b.mass - a.mass);
  leader = ranked[0];
  const rank = $('rank');
  const scroll = rank.scrollTop;
  rank.replaceChildren(...ranked.map((actor, index) => {
    const row = document.createElement('li');
    if (actor === player) row.className = 'is-you';
    const position = document.createElement('span');
    const name = document.createElement('span');
    const mass = document.createElement('b');
    position.textContent = index === 0 ? '♛' : String(index + 1);
    name.textContent = actor.name;
    mass.textContent = actor.mass;
    row.append(position, name, mass);
    return row;
  }));
  rank.scrollTop = scroll;
  const myIndex = ranked.indexOf(player);
  $('myRank').textContent = myIndex > 4 ? (myIndex + 1) + ' · ' + player.name : '';
  $('mass').textContent = player.mass;
  const humans = actors.filter(actor => !actor.bot).length;
  $('population').textContent = '30 contenders ? ' + humans + (humans === 1 ? ' human' : ' humans') + ' ? ' + (30 - humans) + ' bots';
  $('bite').textContent = player.mass < 14 ? 'Crumbs' : player.mass < 30 ? 'Loose bricks' : biteSize(player) + ' blocks';
  $('hold').hidden = !player.target;
  if (player.target) {
    $('holdBar').value = player.held;
    $('holdText').textContent = 'Eating ' + player.target.name + ' · ' + Math.ceil(HOLD_SECONDS - player.held) + 's';
  }
  $('bossHealth').value = boss.health;
  $('bossInfo').textContent = !boss.health ? 'Defeated! Keep growing and defend your rank.' : player.mass < BOSS_MASS ?
    'Reach 160 mass to fight the boss at the center of the city.' : 'You are big enough. Get close and hit to defeat the Titan.';
  $('track').disabled = !boss.health;
  const marker = $('titanMarker');
  marker.hidden = !tracking || !boss.health;
  if (!marker.hidden) {
    const angle = Math.atan2(boss.x - player.x, boss.y - player.y);
    $('titanNeedle').style.transform = 'rotate(' + (yaw - angle) + 'rad)';
    $('titanDistance').textContent = Math.round(distance(player, boss)) + ' blocks';
  }
}

function polygon(points, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
  ctx.fill();
}

function cube(x, y, size, height, top, front, side) {
  const depth = size * 0.62, slant = size * 0.26;
  const left = x - size / 2;
  polygon([[left, y-height], [left+size, y-height], [left+size+slant, y-height-depth], [left+slant, y-height-depth]], top);
  polygon([[left, y-height], [left+size, y-height], [left+size, y], [left, y]], front);
  polygon([[left+size, y-height], [left+size+slant, y-height-depth], [left+size+slant, y-depth], [left+size, y]], side);
}

function project(x, y) {
  return [view.width / 2 + (x - view.x) * view.zoom,
    view.height * 0.54 + (y - view.y) * view.zoom * 0.69];
}

function ground() {
  ctx.fillStyle = '#152c37';
  ctx.fillRect(0, 0, view.width, view.height);
  const [x, y] = project(0, 0);
  const z = view.zoom;
  ctx.fillStyle = '#36565a';
  ctx.fillRect(x, y, WORLD * z, WORLD * z * 0.69);
  for (let grid = 0; grid < WORLD; grid += 24) {
    const [sx, sy] = project(grid, grid);
    ctx.fillStyle = '#263e49';
    ctx.fillRect(sx - z * 2, y, z * 5, WORLD * z * 0.69);
    ctx.fillRect(x, sy - z * 1.38, WORLD * z, z * 3.45);
    ctx.fillStyle = '#516567';
    if (sx >= 0 && sx <= view.width) {
      for (let step = 3; step < WORLD; step += 5) {
        const [, line] = project(0, step);
        if (line >= 0 && line <= view.height) ctx.fillRect(sx, line, 2, z * 0.8);
      }
    }
    if (sy >= 0 && sy <= view.height) {
      for (let step = 3; step < WORLD; step += 5) {
        const [line] = project(step, 0);
        if (line >= 0 && line <= view.width) ctx.fillRect(line, sy, z * 0.9, 2);
      }
    }
  }
  const [bx, by] = project(boss.x, boss.y);
  ctx.globalAlpha = 0.65;
  ctx.fillStyle = '#5d4449';
  ctx.fillRect(bx - 11*z, by - 7*z, 22*z, 14*z);
  ctx.globalAlpha = 1;
}

function visible(x, y, padding = 14) {
  return Math.abs(x - view.x) < view.width / view.zoom / 2 + padding &&
    Math.abs(y - view.y) < view.height / (view.zoom * 1.38) + padding;
}

function drawFood(block) {
  const [x, y] = project(block.x, block.y);
  const z = view.zoom;
  if (block.kind === 'diamond') {
    const radius = z * 0.48;
    polygon([[x,y-radius*2],[x+radius,y-radius],[x,y],[x-radius,y-radius]], '#85ffff');
    polygon([[x,y-radius*2],[x+radius,y-radius],[x,y]], '#14a9d1');
  } else if (block.kind === 'brick') {
    cube(x, y, z * 0.53, z * 0.3, '#f9b087', '#c77766', '#9a5355');
  } else {
    cube(x, y, z * 0.27, z * 0.19, '#ffed9b', '#f2c665', '#b98549');
  }
}

function drawActor(actor, titan = false) {
  const [x, y] = project(actor.x, actor.y);
  const s = (titan ? 6.8 : bodySize(actor)) * view.zoom;
  const moving = actor.walk > now ? Math.sin(now * 21) * s * 0.13 : 0;
  const arms = actor.swing > now ? s * 0.18 : 0;
  const shirt = actor.flash > now ? '#ff896f' : titan ? '#bc695c' : actor.color;
  const skin = titan ? '#c78672' : '#f3c69c';
  ctx.fillStyle = '#11202799';
  ctx.beginPath();
  ctx.ellipse(x, y + s * 0.04, s * 0.55, s * 0.19, 0, 0, Math.PI * 2);
  ctx.fill();
  cube(x - s*0.19, y + moving, s*0.28, s*0.46, '#67788e', '#394a68', '#2c384d');
  cube(x + s*0.19, y - moving, s*0.28, s*0.46, '#67788e', '#394a68', '#2c384d');
  cube(x, y-s*0.39, s*0.63, s*0.53, shirt, shirt, '#405866');
  cube(x-s*0.43, y-s*0.40-arms, s*0.20, s*0.47, shirt, skin, '#916b6a');
  cube(x+s*0.43, y-s*0.40-arms, s*0.20, s*0.47, shirt, skin, '#916b6a');
  cube(x, y-s*0.92, s*0.49, s*0.39, titan ? '#e2a18a' : '#635052', skin, '#aa7664');
  ctx.fillStyle = titan ? '#ffef87' : '#2f3543';
  ctx.fillRect(x - s*0.13, y-s*1.16, s*0.075, s*0.065);
  ctx.fillRect(x + s*0.08, y-s*1.16, s*0.075, s*0.065);
  const labelY = y - s*1.67;
  ctx.textAlign = 'center';
  ctx.font = 'bold ' + (actor === player ? 13 : 12) + 'px system-ui';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#101e28';
  const label = titan ? 'BRICK TITAN' : actor.name;
  ctx.strokeText(label, x, labelY);
  ctx.fillStyle = actor === player ? '#e3ff9a' : '#fff2d5';
  ctx.fillText(label, x, labelY);
  if (actor === leader && playing) {
    const h = labelY - 7;
    polygon([[x-10,h-12],[x-5,h-8],[x,h-15],[x+5,h-8],[x+10,h-12],[x+7,h],[x-7,h]], '#ffd360');
  }
}

function draw() {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  view = { width, height, zoom: clamp(width / 38, 9, 21) / (1 + Math.sqrt(player.mass) * 0.016),
    x: player.x, y: player.y };
  ground();
  for (const block of blocks) if (visible(block.x, block.y, 1)) drawFood(block);
  const scene = [];
  for (const lot of lots) {
    if (!visible(lot.x, lot.y)) continue;
    for (const cell of lot.cells) if (cell.height) scene.push({ ...cell, color: colors[lot.color] });
  }
  for (const actor of actors) {
    if (visible(actor.x, actor.y, 5) && !(actor.respawn > now)) scene.push({ x:actor.x, y:actor.y, actor });
  }
  if (boss.health && visible(boss.x, boss.y)) scene.push({ x:boss.x, y:boss.y, actor:boss });
  scene.sort((a,b) => a.y-b.y || b.x-a.x);
  for (const item of scene) {
    if (item.actor) drawActor(item.actor, item.actor === boss);
    else {
      const [x, y] = project(item.x, item.y);
      const z = view.zoom;
      cube(x, y, z, item.height*z*0.37, item.color, '#445965', '#2d414e');
      ctx.fillStyle = item.color;
      ctx.globalAlpha = 0.48;
      for (let floor = 1; floor < item.height; floor++) {
        ctx.fillRect(x - z*0.31, y - floor*z*0.37, z*0.61, z*0.14);
      }
      ctx.globalAlpha = 1;
    }
  }
  // Keep the controlled human visible when a foreground tower covers the camera.
  if (playing && !(player.respawn > now)) drawActor(player);

}

function frame(timestamp) {
  const dt = Math.min((timestamp - lastFrame) / 1000, 0.05);
  lastFrame = timestamp;
  if (playing) simulate(dt, timestamp);
  if (cityView) cityView.draw({ player, actors, boss, leader, blocks, lots, now, yaw, pitch, wallVersion,
    cellAt, size:bodySize, tracking });
  else draw();
  requestAnimationFrame(frame);
}

const movementKeys = new Set(['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright']);
window.addEventListener('keydown', event => {
  if (!playing || event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (movementKeys.has(key) || key === ' ' && event.target.tagName !== 'BUTTON' || key === 'f') event.preventDefault();
  if (movementKeys.has(key)) keys.add(key);
  if (key === 'f' && !event.repeat) attack();
  if (key === ' ' && !event.repeat && event.target.tagName !== 'BUTTON') jumpQueued = true;
});
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => { keys.clear(); pointer = drag = null; });
function look(dx, dy) {
  yaw -= dx * 0.004;
  pitch = clamp(pitch + dy * 0.004, -0.16, 0.88);
}
document.addEventListener('mousemove', event => {
  if (document.pointerLockElement === canvas) look(event.movementX, event.movementY);
});
$('jump').addEventListener('click', () => { jumpQueued = true; });
$('look').addEventListener('click', () => {
  if (!cityView || !playing || document.pointerLockElement === canvas) return;
  canvas.focus({ preventScroll:true });
  try { canvas.requestPointerLock()?.catch(() => message('Drag the city to look around.')); }
  catch { message('Drag the city to look around.'); }
});
function aim(event) {
  const rect = canvas.getBoundingClientRect();
  pointer = { x:event.clientX-rect.left, y:event.clientY-rect.top };
}
canvas.addEventListener('pointerdown', event => {
  if (!playing || !event.isPrimary || event.button !== 0) return;
  if (document.pointerLockElement === canvas) {
    attack();
    return;
  }
  canvas.focus({ preventScroll:true });
  canvas.setPointerCapture(event.pointerId);
  if (cityView) drag = { x:event.clientX, y:event.clientY, moved:false, moving:false, touch:event.pointerType === 'touch' };
  else aim(event);
});
canvas.addEventListener('pointermove', event => {
  if (!canvas.hasPointerCapture(event.pointerId)) return;
  if (!cityView) {
    aim(event);
    return;
  }
  if (!drag) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) < 1) return;
  look(dx, drag.touch ? 0 : dy);
  drag.moved = true;
  drag.moving = drag.touch;
  drag.x = event.clientX;
  drag.y = event.clientY;
});
canvas.addEventListener('pointerup', () => {
  if (drag && !drag.moved && !drag.touch) attack();
});
canvas.addEventListener('lostpointercapture', () => { pointer = drag = null; });
$('attack').addEventListener('click', attack);
$('shuffle').addEventListener('click', chooseNames);
$('track').addEventListener('click', event => {
  tracking = !tracking;
  event.currentTarget.setAttribute('aria-pressed', tracking);
  updateHUD();
});
chooseNames();
updateHUD();
requestAnimationFrame(frame);
