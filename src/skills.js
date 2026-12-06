import pathfinderPkg from 'mineflayer-pathfinder';
import collectBlockPkg from 'mineflayer-collectblock';
import Vec3 from 'vec3';

const { Movements, goals } = pathfinderPkg;

export const collectBlockPlugin = collectBlockPkg.plugin || collectBlockPkg;

const HOSTILE_MOBS = new Set([
  'zombie',
  'skeleton',
  'creeper',
  'spider',
  'cave_spider',
  'enderman',
  'witch',
  'slime',
  'drowned',
  'husk',
  'stray',
  'phantom',
  'pillager',
  'vindicator',
]);

const FOOD_ITEMS = [
  'cooked_beef',
  'cooked_porkchop',
  'cooked_mutton',
  'cooked_chicken',
  'cooked_salmon',
  'cooked_cod',
  'bread',
  'baked_potato',
  'golden_carrot',
  'apple',
  'melon_slice',
  'sweet_berries',
  'carrot',
];

const BLOCK_ALIASES = {
  wood: ['oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log', 'mangrove_log', 'cherry_log'],
  log: ['oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log'],
  logs: ['oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log'],
  tree: ['oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log'],
  trees: ['oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log'],
  stone: ['stone', 'cobblestone', 'deepslate'],
  cobble: ['cobblestone', 'stone'],
  coal: ['coal_ore', 'deepslate_coal_ore'],
  iron: ['iron_ore', 'deepslate_iron_ore'],
  copper: ['copper_ore', 'deepslate_copper_ore'],
  gold: ['gold_ore', 'deepslate_gold_ore'],
  diamond: ['diamond_ore', 'deepslate_diamond_ore'],
  dirt: ['dirt', 'grass_block'],
  sand: ['sand', 'red_sand'],
};

const activeIntervals = new WeakMap();

export function initMovements(bot) {
  const movements = new Movements(bot);
  movements.canDig = true;
  movements.allow1by1towers = true;
  bot.pathfinder.setMovements(movements);
}

export function stopAll(bot) {
  const guardTimer = activeIntervals.get(bot);
  if (guardTimer) {
    clearInterval(guardTimer);
    activeIntervals.delete(bot);
  }
  bot.pathfinder.setGoal(null);
  bot.clearControlStates();
  return 'Stopped current movement and tasks.';
}

export function findTargetPlayer(bot, preferredUsername) {
  if (preferredUsername && bot.players[preferredUsername]?.entity) {
    return bot.players[preferredUsername];
  }
  const players = Object.values(bot.players).filter(
    (p) => p.username !== bot.username && p.entity
  );
  if (players.length === 0) return null;
  players.sort(
    (a, b) =>
      bot.entity.position.distanceTo(a.entity.position) -
      bot.entity.position.distanceTo(b.entity.position)
  );
  return players[0];
}

export async function waveAndLook(bot, username) {
  const target = findTargetPlayer(bot, username);
  if (target?.entity) {
    await bot.lookAt(target.entity.position.offset(0, target.entity.height, 0));
  }
  bot.swingArm('right');
  return target ? `Looked at ${target.username} and waved.` : 'Waved.';
}

export function followPlayer(bot, username, distance = 3) {
  const target = findTargetPlayer(bot, username);
  if (!target?.entity) {
    return `Could not find nearby player${username ? ` "${username}"` : ''}.`;
  }
  stopAll(bot);
  bot.pathfinder.setGoal(new goals.GoalFollow(target.entity, distance), true);
  return `Following ${target.username} at distance ${distance}.`;
}

export async function goToPlayer(bot, username, distance = 2) {
  const target = findTargetPlayer(bot, username);
  if (!target?.entity) {
    return `Could not find nearby player${username ? ` "${username}"` : ''}.`;
  }
  stopAll(bot);
  const pos = target.entity.position;
  await bot.pathfinder.goto(new goals.GoalNear(pos.x, pos.y, pos.z, distance));
  return `Reached ${target.username}.`;
}

export async function goToCoords(bot, x, y, z) {
  stopAll(bot);
  await bot.pathfinder.goto(new goals.GoalNear(x, y, z, 1));
  return `Moved near (${Math.round(x)}, ${Math.round(y)}, ${Math.round(z)}).`;
}

export async function collectBlocks(bot, blockQuery, count = 4, maxDistance = 48) {
  const normalized = String(blockQuery || 'oak_log').toLowerCase().trim().replace(/\s+/g, '_');
  const candidateNames = BLOCK_ALIASES[normalized] || [normalized];
  const blockIds = candidateNames
    .map((name) => bot.registry.blocksByName[name]?.id)
    .filter((id) => id !== undefined);

  if (blockIds.length === 0) {
    return `Unknown block type "${blockQuery}". Try exact names like oak_log, stone, dirt, coal_ore.`;
  }

  const targetCount = Math.max(1, Math.min(Number(count) || 1, 32));
  let collected = 0;

  for (let i = 0; i < targetCount; i++) {
    const block = bot.findBlock({
      matching: (b) => blockIds.includes(b.type),
      maxDistance,
    });
    if (!block) break;
    await bot.collectBlock.collect(block);
    collected++;
  }

  if (collected === 0) {
    return `No ${candidateNames.join('/')} found within ${maxDistance} blocks.`;
  }
  return `Collected ${collected} ${candidateNames[0]} block(s).`;
}

export async function craftItem(bot, itemName, count = 1) {
  const normalized = String(itemName || '').toLowerCase().trim().replace(/\s+/g, '_');
  const item = bot.registry.itemsByName[normalized];
  if (!item) {
    return `Unknown item "${itemName}".`;
  }

  const amount = Math.max(1, Math.min(Number(count) || 1, 64));
  const craftingTableId = bot.registry.blocksByName.crafting_table?.id;
  const tableBlock = craftingTableId
    ? bot.findBlock({ matching: craftingTableId, maxDistance: 16 })
    : null;

  let recipes = bot.recipesFor(item.id, null, 1, null);
  let usingTable = null;

  if ((!recipes || recipes.length === 0) && tableBlock) {
    recipes = bot.recipesFor(item.id, null, 1, tableBlock);
    usingTable = tableBlock;
  }

  if (!recipes || recipes.length === 0) {
    return `Cannot craft "${normalized}" right now (missing ingredients or nearby crafting_table).`;
  }

  if (usingTable) {
    const pos = usingTable.position;
    await bot.pathfinder.goto(new goals.GoalNear(pos.x, pos.y, pos.z, 2));
  }

  const recipe = recipes[0];
  const craftsNeeded = Math.ceil(amount / (recipe.result?.count || 1));
  await bot.craft(recipe, craftsNeeded, usingTable);
  return `Crafted ${normalized} (x${craftsNeeded * (recipe.result?.count || 1)}).`;
}

export async function placeBlockNear(bot, itemName, dx = 1, dy = 0, dz = 0) {
  const normalized = String(itemName || '').toLowerCase().trim().replace(/\s+/g, '_');
  const item = bot.inventory.items().find((it) => it.name === normalized);
  if (!item) {
    return `No "${normalized}" in inventory to place.`;
  }

  const basePos = bot.entity.position.floored().offset(dx, dy, dz);
  const reference = bot.blockAt(basePos.offset(0, -1, 0));
  if (!reference || reference.name === 'air') {
    return `No solid surface under (${basePos.x}, ${basePos.y}, ${basePos.z}) to place ${normalized}.`;
  }

  await bot.equip(item, 'hand');
  await bot.placeBlock(reference, new Vec3(0, 1, 0));
  return `Placed ${normalized} at (${basePos.x}, ${basePos.y}, ${basePos.z}).`;
}

export async function attackNearestHostile(bot, maxDistance = 16) {
  const entity = bot.nearestEntity(
    (e) =>
      e.type === 'mob' &&
      HOSTILE_MOBS.has(e.name) &&
      e.position.distanceTo(bot.entity.position) <= maxDistance
  );
  if (!entity) {
    return `No hostile mobs within ${maxDistance} blocks.`;
  }

  const sword = bot.inventory
    .items()
    .find((it) => it.name.endsWith('_sword') || it.name.endsWith('_axe'));
  if (sword) {
    await bot.equip(sword, 'hand');
  }

  stopAll(bot);
  await bot.pathfinder.goto(new goals.GoalFollow(entity, 2));
  bot.attack(entity);
  return `Attacked ${entity.name}.`;
}

export function startGuardMode(bot, username) {
  stopAll(bot);
  const timer = setInterval(async () => {
    try {
      const target = findTargetPlayer(bot, username);
      const hostile = bot.nearestEntity(
        (e) =>
          e.type === 'mob' &&
          HOSTILE_MOBS.has(e.name) &&
          e.position.distanceTo(bot.entity.position) <= 10
      );
      if (hostile) {
        const sword = bot.inventory
          .items()
          .find((it) => it.name.endsWith('_sword') || it.name.endsWith('_axe'));
        if (sword) await bot.equip(sword, 'hand');
        bot.pathfinder.setGoal(new goals.GoalFollow(hostile, 2), true);
        if (hostile.position.distanceTo(bot.entity.position) <= 3.5) {
          bot.attack(hostile);
        }
      } else if (target?.entity) {
        bot.pathfinder.setGoal(new goals.GoalFollow(target.entity, 3), true);
      }
    } catch {
      // Ignore transient pathing/entity errors while guarding
    }
  }, 800);

  activeIntervals.set(bot, timer);
  return `Guard mode enabled${username ? ` for ${username}` : ''}.`;
}

export async function eatBestFood(bot) {
  if (bot.food >= 19) return 'Already full.';
  const inv = bot.inventory.items();
  const food = FOOD_ITEMS.map((name) => inv.find((i) => i.name === name)).find(Boolean);
  if (!food) return 'No food in inventory.';
  await bot.equip(food, 'hand');
  await bot.consume();
  return `Ate ${food.name}.`;
}

export async function giveItemsToPlayer(bot, username, itemName, count = 1) {
  const target = findTargetPlayer(bot, username);
  if (!target?.entity) {
    return `Could not find player${username ? ` "${username}"` : ''}.`;
  }
  const normalized = String(itemName || '').toLowerCase().trim().replace(/\s+/g, '_');
  const item = bot.inventory.items().find((i) => i.name === normalized);
  if (!item) {
    return `No "${normalized}" in inventory.`;
  }
  await goToPlayer(bot, target.username, 2);
  await bot.lookAt(target.entity.position.offset(0, target.entity.height * 0.8, 0));
  const tossCount = Math.min(item.count, Math.max(1, Number(count) || 1));
  await bot.toss(item.type, null, tossCount);
  return `Tossed ${tossCount}x ${normalized} to ${target.username}.`;
}

export async function dropAllItems(bot) {
  const items = bot.inventory.items();
  if (items.length === 0) return 'Inventory is already empty.';
  for (const item of items) {
    await bot.tossStack(item);
  }
  return `Dropped ${items.length} item stack(s).`;
}

export function getStateSummary(bot) {
  const pos = bot.entity.position;
  const inventory = {};
  for (const item of bot.inventory.items()) {
    inventory[item.name] = (inventory[item.name] || 0) + item.count;
  }

  const nearbyPlayers = Object.values(bot.players)
    .filter((p) => p.username !== bot.username && p.entity)
    .map((p) => ({
      username: p.username,
      distance: Math.round(pos.distanceTo(p.entity.position)),
      pos: {
        x: Math.round(p.entity.position.x),
        y: Math.round(p.entity.position.y),
        z: Math.round(p.entity.position.z),
      },
    }));

  const nearbyHostiles = Object.values(bot.entities)
    .filter((e) => e.type === 'mob' && HOSTILE_MOBS.has(e.name) && pos.distanceTo(e.position) <= 24)
    .slice(0, 6)
    .map((e) => ({
      name: e.name,
      distance: Math.round(pos.distanceTo(e.position)),
    }));

  const interestingBlocks = [
    'oak_log',
    'birch_log',
    'spruce_log',
    'crafting_table',
    'furnace',
    'chest',
    'coal_ore',
    'iron_ore',
    'stone',
    'water',
  ];
  const nearbyBlocks = {};
  for (const name of interestingBlocks) {
    const id = bot.registry.blocksByName[name]?.id;
    if (id === undefined) continue;
    const found = bot.findBlock({ matching: id, maxDistance: 24 });
    if (found) {
      nearbyBlocks[name] = {
        distance: Math.round(pos.distanceTo(found.position)),
        x: found.position.x,
        y: found.position.y,
        z: found.position.z,
      };
    }
  }

  return {
    botName: bot.username,
    position: { x: Math.round(pos.x), y: Math.round(pos.y), z: Math.round(pos.z) },
    health: Math.round(bot.health),
    food: Math.round(bot.food),
    isDay: bot.time.isDay,
    inventory,
    nearbyPlayers,
    nearbyHostiles,
    nearbyBlocks,
  };
}
