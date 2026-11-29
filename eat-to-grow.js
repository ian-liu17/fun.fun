'use strict';

const $ = id => document.getElementById(id);
const canvas = $('city');
const ctx = canvas.getContext('2d');
const WORLD = 500;
const BOSS_MASS = 160;
const HOLD_SECONDS = 20;
const random = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const colors = ['#83d6ce', '#dc956b', '#9a9cd9', '#d1b864', '#d37c9a', '#88ac72'];
const given = ['Pixel','Rusty','Pebble','Turbo','Sunny','Tiny','Mint','Brick','Rogue','Moss','Neon','Copper'];
const family = ['Boots','Bean','Sprout','Biscuit','Byte','Puff','Toast','Chip','Cub','Bolt','Stack','Dash'];
const pool = given.flatMap(a => family.map(b => a + b));
for (let i = pool.length - 1; i > 0; i--) {
  const j = Math.floor(random(0, i + 1));
  [pool[i], pool[j]] = [pool[j], pool[i]];
}
const player = { name: 'You', mass: 5, x: 220, y: 225, color: '#b8ee5c', facing: 1 };
const rivals = pool.splice(0, 29).map((name, i) => ({
  name, mass: i < 5 ? 11 + i * 3 : Math.floor(random(8, 105)),
  x: i < 5 ? 222 + i * 5 : random(15, 485),
  y: i < 5 ? 221 + i * 4 : random(15, 485),
  color: colors[i % colors.length], facing: 1, nextTurn: 0
}));
const actors = [player, ...rivals];
const boss = { x: 250, y: 250, health: 300, nextHit: 0 };
const blocks = [];
const lots = [];
const keys = new Set();
let namesOffset = 0;
let playing = false;
let tracking = false;
let now = 0;
let lastFrame = 0;
let nextHUD = 0;
let nextFood = 0;
let noticeUntil = 0;
let pointer = null;
let view = { width: 0, height: 0, zoom: 16, x: player.x, y: player.y };
let leader = player;

function chooseNames() {
  $('names').replaceChildren(...pool.slice(namesOffset, namesOffset + 5).map(name => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', () => {
      player.name = name;
      playing = true;
      $('overlay').hidden = true;
      $('attack').focus({ preventScroll: true });
      message('Walk over the glowing crumbs to grow.');
      updateHUD();
    });
    return button;
  }));
  namesOffset = (namesOffset + 5) % 115;
}

for (let y = 8; y < WORLD - 10; y += 24) {
  for (let x = 8; x < WORLD - 10; x += 24) {
    if (distance({ x, y }, boss) < 25) continue;
    const lot = { x, y, cells: [], color: Math.floor(random(0, colors.length)) };
    const width = Math.floor(random(4, 8));
    const depth = Math.floor(random(4, 8));
    const height = Math.floor(random(4, 14));
    for (let row = 0; row < depth; row++) {
      for (let col = 0; col < width; col++) {
        const cell = { x: x + col, y: y + row, height };
        lot.cells.push(cell);
      }
    }
    lots.push(lot);
  }
}

function spawnFood(x, y, kind = 'crumb', owner = null) {
  blocks.push({ x: clamp(x, 1, 499), y: clamp(y, 1, 499), kind, owner,
    expires: kind === 'diamond' ? now + 28 : Infinity });
}
for (let i = 0; i < 2700; i++) spawnFood(random(2, 498), random(2, 498), i % 6 ? 'crumb' : 'brick');
for (let i = 0; i < 125; i++) spawnFood(random(205, 238), random(204, 243), i % 5 ? 'crumb' : 'brick');
for (let i = 1; i <= 8; i++) spawnFood(player.x + i * 0.95, player.y, 'crumb');

const bodySize = actor => 0.72 + Math.sqrt(actor.mass) * 0.18;
const reach = actor => bodySize(actor) * 0.78 + 0.5;
const biteSize = actor => Math.min(24, 1 + Math.floor(actor.mass / 24));

function message(value, seconds = 3) {
  $('notice').textContent = value;
  noticeUntil = now + seconds;
}

function damage(target, amount) {
  target.mass = Math.max(5, target.mass - amount);
  target.flash = now + 0.26;
}

function hit(attacker, target) {
  const larger = target.mass > attacker.mass;
  damage(target, Math.max(2, Math.floor(attacker.mass * 0.065)));
  if (larger) {
    const dx = attacker.x - target.x;
    const dy = attacker.y - target.y;
    const length = Math.hypot(dx, dy) || 1;
    spawnFood(attacker.x + dx / length * 1.5, attacker.y + dy / length * 1.5, 'diamond', attacker);
  }
  if (attacker === player && larger) message('Diamond dropped! Walk over it to grow.');
  if (target === player) message(attacker.name + ' hit you. You lost mass.');
}

function attack() {
  if (!playing || (player.nextHit ?? 0) > now) return;
  player.nextHit = now + 0.48;
  player.swing = now + 0.2;
  if (boss.health > 0 && distance(player, boss) < reach(player) + 5) {
    if (player.mass < BOSS_MASS) {
      message('You need 160 mass to damage the Brick Titan.');
      return;
    }
    boss.health = Math.max(0, boss.health - Math.floor(player.mass * 0.12));
    boss.flash = now + 0.25;
    if (!boss.health) {
      player.mass += 125;
      message('Brick Titan defeated! +125 mass', 8);
    }
    return;
  }
  const target = rivals.reduce((closest, rival) => {
    const range = reach(player) + reach(rival) + 0.8;
    return rival.respawn > now || distance(player, rival) > range ||
      (closest && distance(player, closest) <= distance(player, rival)) ? closest : rival;
  }, null);
  if (target) hit(player, target);
}

function eat(actor) {
  if ((actor.nextBite ?? 0) > now) return;
  actor.nextBite = now + (actor === player ? 0.17 : 0.36);
  const range = reach(actor);
  let remaining = biteSize(actor);
  for (let i = blocks.length - 1; i >= 0 && remaining; i--) {
    const block = blocks[i];
    if (Math.abs(block.x - actor.x) > range || Math.abs(block.y - actor.y) > range ||
        distance(actor, block) > range || (block.owner && block.owner !== actor) ||
        (block.kind === 'brick' && actor.mass < 14)) continue;
    actor.mass += block.kind === 'diamond' ? 12 : block.kind === 'brick' ? 4 : 1;
    if (block.kind === 'diamond' && actor === player) message('Diamond eaten! +12 mass');
    blocks.splice(i, 1);
    remaining--;
  }
  if (actor.mass < 30 || !remaining) return;
  for (const lot of lots) {
    if (Math.abs(lot.x - actor.x) > range + 8 || Math.abs(lot.y - actor.y) > range + 8) continue;
    for (const cell of lot.cells) {
      if (!cell.height || distance(actor, cell) > range) continue;
      const count = Math.min(remaining, cell.height);
      cell.height -= count;
      actor.mass += count * 2;
      remaining -= count;
      if (!remaining) return;
    }
  }
}

function overlap(a, b) {
  return distance(a, b) <= (bodySize(a) + bodySize(b)) * 0.52;
}

function consumeRival(actor, dt) {
  const valid = rival => rival !== actor && !(rival.respawn > now) &&
    actor.mass > rival.mass && overlap(actor, rival);
  const target = actor.target && valid(actor.target) ? actor.target : actors.find(valid);
  if (target !== actor.target) actor.held = 0;
  actor.target = target;
  if (!target) return;
  actor.held += dt;
  if (actor.held < HOLD_SECONDS) return;
  actor.mass += Math.max(5, Math.floor(target.mass * 0.55));
  target.mass = 5;
  target.respawn = now + 2;
  target.target = null;
  target.held = 0;
  target.x = target === player ? 220 : random(10, 490);
  target.y = target === player ? 225 : random(10, 490);
  actor.target = null;
  actor.held = 0;
  if (actor === player) message('You ate ' + target.name + '!');
  if (target === player) message(actor.name + ' ate you. You respawned.');
}

function move(actor, dx, dy, dt, speed) {
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const step = Math.min(length, speed * dt);
  actor.x = clamp(actor.x + dx / length * step, 1, WORLD - 1);
  actor.y = clamp(actor.y + dy / length * step, 1, WORLD - 1);
  if (Math.abs(dx) > 0.03) actor.facing = Math.sign(dx);
  actor.walk = now + 0.1;
}

function steerHuman(dt) {
  if (player.respawn > now) return;
  const dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
  const dy = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
  if (dx || dy) move(player, dx * 2, dy * 2, dt, 9);
  else if (pointer) move(player, (pointer.x - view.width / 2) / view.zoom, (pointer.y - view.height * 0.54) / (view.zoom * 0.69), dt, 9);
  eat(player);
}

function steerBot(bot, dt) {
  if (bot.respawn > now) return;
  const near = distance(bot, player);
  if (bot.nextTurn <= now) {
    bot.nextTurn = now + random(1.2, 3.2);
    let closest = 10;
    bot.goal = { x: bot.x + random(-22, 22), y: bot.y + random(-22, 22) };
    for (const food of blocks) {
      if (food.owner && food.owner !== bot || food.kind === 'brick' && bot.mass < 14) continue;
      if (Math.abs(bot.x - food.x) > closest || Math.abs(bot.y - food.y) > closest) continue;
      const range = distance(bot, food);
      if (range < closest) {
        closest = range;
        bot.goal = food;
      }
    }
  }
  const goal = bot.target || (bot.mass > player.mass && near < 7 && !(player.respawn > now) ? player : bot.goal);
  if (goal) move(bot, goal.x - bot.x, goal.y - bot.y, dt, 4.8);
  eat(bot);
  if (!(player.respawn > now) && near < reach(bot) + reach(player) &&
      (bot.nextHit ?? 0) <= now && bot.mass >= 9) {
    bot.nextHit = now + random(2.5, 4.5);
    bot.swing = now + 0.22;
    hit(bot, player);
  }
}

function simulate(dt) {
  now += dt;
  steerHuman(dt);
  for (const bot of rivals) steerBot(bot, dt);
  for (const actor of actors) if (!(actor.respawn > now)) consumeRival(actor, dt);
  if (boss.health && distance(player, boss) < 6.2 && boss.nextHit <= now) {
    boss.nextHit = now + 2.2;
    boss.swing = now + 0.4;
    damage(player, 7);
    message('Brick Titan stomped! Back away to dodge.');
  }
  if (nextFood <= now) {
    nextFood = now + 0.6;
    for (let i = blocks.length - 1; i >= 0; i--) if (blocks[i].expires <= now) blocks.splice(i, 1);
    if (blocks.length < 2900) {
      spawnFood(random(1, 499), random(1, 499));
      spawnFood(player.x + random(-12, 12), player.y + random(-12, 12), Math.random() < 0.3 ? 'brick' : 'crumb');
    }
  }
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
  if (tracking && boss.health) {
    const [x, y] = project(boss.x, boss.y);
    ctx.textAlign = 'center';
    ctx.font = 'bold 13px system-ui';
    ctx.fillStyle = '#ffdfac';
    ctx.fillText('◆ Titan · ' + Math.round(distance(player, boss)) + ' blocks',
      clamp(x, Math.min(80, width/2), Math.max(width-80,width/2)), clamp(y + 24, 120, height-93));
  }
}

function frame(timestamp) {
  const dt = Math.min((timestamp - lastFrame) / 1000, 0.05);
  lastFrame = timestamp;
  if (playing) simulate(dt);
  draw();
  requestAnimationFrame(frame);
}

const movementKeys = new Set(['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright']);
window.addEventListener('keydown', event => {
  if (!playing || event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (movementKeys.has(key) || (key === ' ' && event.target.tagName !== 'BUTTON')) event.preventDefault();
  if (movementKeys.has(key)) keys.add(key);
  if (key === ' ' && !event.repeat && event.target.tagName !== 'BUTTON') attack();
});
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => { keys.clear(); pointer = null; });
function aim(event) {
  const rect = canvas.getBoundingClientRect();
  pointer = { x:event.clientX-rect.left, y:event.clientY-rect.top };
}
canvas.addEventListener('pointerdown', event => {
  if (!playing || !event.isPrimary || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  aim(event);
});
canvas.addEventListener('pointermove', event => {
  if (canvas.hasPointerCapture(event.pointerId)) aim(event);
});
canvas.addEventListener('lostpointercapture', () => { pointer = null; });
$('attack').addEventListener('click', attack);
$('shuffle').addEventListener('click', chooseNames);
$('track').addEventListener('click', event => {
  tracking = !tracking;
  event.currentTarget.setAttribute('aria-pressed', tracking);
});
chooseNames();
updateHUD();
requestAnimationFrame(frame);
