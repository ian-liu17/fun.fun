const WORLD = 500;
const BOSS_MASS = 160;
const HOLD_SECONDS = 20;
const random = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const colors = ['#83d6ce', '#dc956b', '#9a9cd9', '#d1b864', '#d37c9a', '#88ac72'];
const given = ['Pixel','Rusty','Pebble','Turbo','Sunny','Tiny','Mint','Brick','Rogue','Moss','Neon','Copper'];
const family = ['Boots','Bean','Sprout','Biscuit','Byte','Puff','Toast','Chip','Cub','Bolt','Stack','Dash'];
const names = given.flatMap(a => family.map(b => a + b));
const bodySize = actor => 0.74 * Math.cbrt(actor.mass / 5);
const reach = actor => bodySize(actor) * 0.78 + 0.5;
const biteSize = actor => Math.min(24, 1 + Math.floor(actor.mass / 24));


export { WORLD, BOSS_MASS, HOLD_SECONDS, bodySize, biteSize, clamp, distance };

export function createArena({ local = true } = {}) {
  const pool = names.slice();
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
  actors.forEach((actor, index) => { actor.id = index; actor.bot = true; });
  player.bot = !local;
  const boss = { x: 250, y: 250, health: 300, nextHit: 0 };
  const blocks = [];
  const lots = [];

  let now = 0;
  let nextFood = 0;
  let wallVersion = 0;
  const cells = new Map();
  const cellAt = (x, y) => cells.get(Math.round(y) * WORLD + Math.round(x));

  function message(actor, text, seconds = 3) {
    actor.notice = { text, until:now + seconds };
  }

  function spawnPoint(id) {
    if (!id) return { x:220, y:225 };
    return { x:216 + id % 7, y:206 + id % 4 * 4 };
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
          cells.set(cell.y * WORLD + cell.x, cell);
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
    if (larger) message(attacker, 'Diamond dropped! Walk over it to grow.');
    message(target, attacker.name + ' hit you. You lost mass.');
  }

  function attack(player) {
    if (player.respawn > now || (player.nextHit ?? 0) > now) return;
    player.nextHit = now + 0.48;
    player.swing = now + 0.2;
    if (boss.health > 0 && distance(player, boss) < reach(player) + 5) {
      if (player.mass < BOSS_MASS) {
        message(player, 'You need 160 mass to damage the Brick Titan.');
        return;
      }
      boss.health = Math.max(0, boss.health - Math.floor(player.mass * 0.12));
      boss.flash = now + 0.25;
      if (!boss.health) {
        player.mass += 125;
        message(player, 'Brick Titan defeated! +125 mass', 8);
      }
      return;
    }
    const target = actors.reduce((closest, rival) => {
      if (rival === player) return closest;
      const range = reach(player) + reach(rival) + 0.8;
      const verticalGap = Math.abs((player.jumpHeight || 0) - (rival.jumpHeight || 0));
      return rival.respawn > now || verticalGap > Math.max(bodySize(player), bodySize(rival)) || distance(player, rival) > range ||
        (closest && distance(player, closest) <= distance(player, rival)) ? closest : rival;
    }, null);
    if (target) hit(player, target);
  }

  function eat(actor) {
    if ((actor.nextBite ?? 0) > now) return;
    actor.nextBite = now + (actor.bot ? 0.36 : 0.17);
    const range = reach(actor);
    let remaining = biteSize(actor);
    for (let i = blocks.length - 1; i >= 0 && remaining; i--) {
      const block = blocks[i];
      if (Math.abs(block.x - actor.x) > range || Math.abs(block.y - actor.y) > range ||
          distance(actor, block) > range || (block.owner && block.owner !== actor) ||
          ((actor.jumpHeight || 0) > range + (block.kind === 'diamond' ? 0.6 : 0)) ||
        (block.kind === 'brick' && actor.mass < 14)) continue;
      actor.mass += block.kind === 'diamond' ? 12 : block.kind === 'brick' ? 4 : 1;
      if (block.kind === 'diamond') message(actor, 'Diamond eaten! +12 mass');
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
        wallVersion++;
        actor.mass += count * 2;
        remaining -= count;
        if (!remaining) return;
      }
    }
  }

  function overlap(a, b) {
    return Math.abs((a.jumpHeight || 0) - (b.jumpHeight || 0)) < Math.max(bodySize(a), bodySize(b)) && distance(a, b) <= (bodySize(a) + bodySize(b)) * 0.52;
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
    Object.assign(target, spawnPoint(target.id), { jumpHeight:0, verticalSpeed:0 });
    actor.target = null;
    actor.held = 0;
    message(actor, 'You ate ' + target.name + '!');
    message(target, actor.name + ' ate you. You respawned.');
  }

  function move(actor, dx, dy, dt, speed) {
    const length = Math.hypot(dx, dy);
    if (!length) return;
    const step = Math.min(length, speed * dt);
    const startX = actor.x, startY = actor.y;
    const x = clamp(actor.x + dx / length * step, 1, WORLD - 1);
    const y = clamp(actor.y + dy / length * step, 1, WORLD - 1);
    const radius = Math.min(1.7, bodySize(actor) * 0.33);
    function blocked(nx, ny) {
      if ((cellAt(actor.x, actor.y)?.height || 0) > (actor.jumpHeight || 0) + 0.18) return false;
      for (const [ox, oy] of [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
        if ((cellAt(nx + ox, ny + oy)?.height || 0) > (actor.jumpHeight || 0) + 0.18) return true;
      }
      return false;
    }
    if (!blocked(x, actor.y)) actor.x = x;
    if (!blocked(actor.x, y)) actor.y = y;
    actor.heading = Math.atan2(dx, dy);
    if (Math.abs(dx) > 0.03) actor.facing = Math.sign(dx);
    if (actor.x !== startX || actor.y !== startY) actor.walk = now + 0.1;
  }

  function steerHuman(actor, dt) {
    if (actor.respawn > now) return;
    const input = actor.input || {};
    const elevation = actor.jumpHeight || 0;
    const floor = cellAt(actor.x, actor.y)?.height || 0;
    const support = floor <= elevation + 0.18 ? floor : 0;
    if (input.jump && elevation <= support) actor.verticalSpeed = 5.8 + bodySize(actor);
    if (actor.verticalSpeed || elevation !== support) {
      actor.verticalSpeed = (actor.verticalSpeed || 0) - 17 * dt;
      actor.jumpHeight = Math.max(support, elevation + actor.verticalSpeed * dt);
      if (actor.jumpHeight === support) actor.verticalSpeed = 0;
    }
    if (input.dx || input.dy) move(actor, input.dx, input.dy, dt, 9);
    if (input.hit) attack(actor);
    input.jump = input.hit = false;
    eat(actor);
  }

  function steerBot(bot, dt, humans) {
    if (bot.respawn > now) return;
    let player;
    let near = 8;
    for (const human of humans) {
      if (human.respawn > now) continue;
      const range = distance(bot, human);
      if (range < near) {
        near = range;
        player = human;
      }
    }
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
    const goal = bot.target || (player && bot.mass > player.mass && near < 7 ? player : bot.goal);
    if (goal) move(bot, goal.x - bot.x, goal.y - bot.y, dt, 4.8);
    eat(bot);
    if (player && near < reach(bot) + reach(player) &&
        (bot.nextHit ?? 0) <= now && bot.mass >= 9) {
      bot.nextHit = now + random(2.5, 4.5);
      bot.swing = now + 0.22;
      hit(bot, player);
    }
  }


  function step(dt) {
    now += dt;
    const humans = actors.filter(actor => !actor.bot);
    for (const actor of humans) steerHuman(actor, dt);
    for (const bot of actors) if (bot.bot) steerBot(bot, dt, humans);
    for (const actor of actors) if (!(actor.respawn > now)) consumeRival(actor, dt);
    if (boss.health && boss.nextHit <= now) {
      const nearby = humans.filter(actor => !(actor.respawn > now) && !((actor.jumpHeight || 0) > 1.2) && distance(actor, boss) < 6.2);
      if (nearby.length) {
        boss.nextHit = now + 2.2;
        boss.swing = now + 0.4;
        for (const actor of nearby) {
          damage(actor, 7);
          message(actor, 'Brick Titan stomped! Jump or back away to dodge.');
        }
      }
    }
    if (nextFood > now) return;
    nextFood = now + 0.6;
    for (let i = blocks.length - 1; i >= 0; i--) if (blocks[i].expires <= now) blocks.splice(i, 1);
    if (blocks.length < 2900) {
      spawnFood(random(1, 499), random(1, 499));
      for (const actor of humans) {
        if (blocks.length >= 2900) break;
        spawnFood(actor.x + random(-12, 12), actor.y + random(-12, 12), Math.random() < 0.3 ? 'brick' : 'crumb');
      }
    }
  }

  function replaceActor(actor, name, bot) {
    for (const person of actors) {
      if (person.target === actor) {
        person.target = null;
        person.held = 0;
      }
    }
    for (let i = blocks.length - 1; i >= 0; i--) {
      if (blocks[i].owner === actor) blocks.splice(i, 1);
    }
    const replacement = { id:actor.id, name, bot, mass:5, color:actor.color, facing:1,
      nextTurn:0, ...spawnPoint(actor.id) };
    actors[actor.id] = replacement;
    return replacement;
  }

  return { player, actors, boss, blocks, lots, names:pool, cellAt, step, replaceActor,
    get now() { return now; },
    get wallVersion() { return wallVersion; }
  };
}
