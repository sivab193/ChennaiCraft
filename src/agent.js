import OpenAI from 'openai';
import {
  attackNearestHostile,
  collectBlocks,
  craftItem,
  dropAllItems,
  eatBestFood,
  followPlayer,
  getStateSummary,
  giveItemsToPlayer,
  goToCoords,
  goToPlayer,
  placeBlockNear,
  startGuardMode,
  stopAll,
  waveAndLook,
} from './skills.js';

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_world_state',
      description: 'Inspect bot position, health, food, inventory, nearby players, mobs, and blocks.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'wave_and_look',
      description: 'Look at a player and wave your arm.',
      parameters: {
        type: 'object',
        properties: {
          username: { type: 'string', description: 'Optional player username' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'follow_player',
      description: 'Continuously follow a player until stopped.',
      parameters: {
        type: 'object',
        properties: {
          username: { type: 'string' },
          distance: { type: 'number', description: 'Target distance in blocks (default 3)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'go_to_player',
      description: 'Walk to a player once and stop near them.',
      parameters: {
        type: 'object',
        properties: {
          username: { type: 'string' },
          distance: { type: 'number', description: 'Stop distance in blocks (default 2)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'go_to_coords',
      description: 'Walk to specific x, y, z coordinates.',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          z: { type: 'number' },
        },
        required: ['x', 'y', 'z'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'collect_blocks',
      description: 'Mine or chop nearby blocks such as oak_log, wood, stone, dirt, coal_ore, iron_ore.',
      parameters: {
        type: 'object',
        properties: {
          block: { type: 'string', description: 'Block name or alias (e.g. wood, oak_log, stone, dirt)' },
          count: { type: 'number', description: 'Number of blocks to collect (1-32)' },
        },
        required: ['block'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'craft_item',
      description: 'Craft an item from inventory materials (uses nearby crafting_table if needed).',
      parameters: {
        type: 'object',
        properties: {
          item: { type: 'string', description: 'Exact Minecraft item id, e.g. oak_planks, stick, crafting_table, wooden_pickaxe' },
          count: { type: 'number', description: 'Target item count' },
        },
        required: ['item'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'place_block',
      description: 'Place a block from inventory near the bot.',
      parameters: {
        type: 'object',
        properties: {
          item: { type: 'string', description: 'Block item id, e.g. crafting_table, cobblestone, oak_planks' },
          dx: { type: 'number', description: 'X offset from bot (default 1)' },
          dy: { type: 'number', description: 'Y offset from bot (default 0)' },
          dz: { type: 'number', description: 'Z offset from bot (default 0)' },
        },
        required: ['item'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'attack_nearest_hostile',
      description: 'Attack the nearest hostile mob within range.',
      parameters: {
        type: 'object',
        properties: {
          maxDistance: { type: 'number', description: 'Search radius in blocks (default 16)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'guard_player',
      description: 'Continuously follow a player and fight any hostile mobs nearby.',
      parameters: {
        type: 'object',
        properties: {
          username: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'eat_food',
      description: 'Eat the best food available in inventory.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'give_items',
      description: 'Walk to a player and toss items from inventory to them.',
      parameters: {
        type: 'object',
        properties: {
          username: { type: 'string' },
          item: { type: 'string' },
          count: { type: 'number' },
        },
        required: ['item'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'drop_all_items',
      description: 'Drop everything in inventory.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'stop',
      description: 'Stop all movement, following, or guarding immediately.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

async function executeTool(bot, name, args = {}, sender = '') {
  switch (name) {
    case 'get_world_state':
      return JSON.stringify(getStateSummary(bot));
    case 'wave_and_look':
      return await waveAndLook(bot, args.username || sender);
    case 'follow_player':
      return followPlayer(bot, args.username || sender, args.distance ?? 3);
    case 'go_to_player':
      return await goToPlayer(bot, args.username || sender, args.distance ?? 2);
    case 'go_to_coords':
      return await goToCoords(bot, args.x, args.y, args.z);
    case 'collect_blocks':
      return await collectBlocks(bot, args.block, args.count ?? 4);
    case 'craft_item':
      return await craftItem(bot, args.item, args.count ?? 1);
    case 'place_block':
      return await placeBlockNear(bot, args.item, args.dx ?? 1, args.dy ?? 0, args.dz ?? 0);
    case 'attack_nearest_hostile':
      return await attackNearestHostile(bot, args.maxDistance ?? 16);
    case 'guard_player':
      return startGuardMode(bot, args.username || sender);
    case 'eat_food':
      return await eatBestFood(bot);
    case 'give_items':
      return await giveItemsToPlayer(bot, args.username || sender, args.item, args.count ?? 1);
    case 'drop_all_items':
      return await dropAllItems(bot);
    case 'stop':
      return stopAll(bot);
    default:
      return `Unknown tool: ${name}`;
  }
}

async function runBuiltInCommand(bot, text, sender) {
  const raw = text.trim();
  const lower = raw.toLowerCase();

  if (lower === 'stop' || lower === 'halt') return stopAll(bot);
  if (lower === 'wave') return await waveAndLook(bot, sender);
  if (lower === 'come' || lower === 'come here') return await goToPlayer(bot, sender);
  if (lower === 'follow' || lower === 'follow me') return followPlayer(bot, sender);
  if (lower === 'guard' || lower === 'guard me') return startGuardMode(bot, sender);
  if (lower === 'eat') return await eatBestFood(bot);
  if (lower === 'drop all') return await dropAllItems(bot);
  if (lower === 'status' || lower === 'inv') {
    const s = getStateSummary(bot);
    return `Pos (${s.position.x},${s.position.y},${s.position.z}) HP:${s.health} Food:${s.food} Inv:${JSON.stringify(s.inventory)}`;
  }
  if (lower === 'demo') {
    await waveAndLook(bot, sender);
    const collected = await collectBlocks(bot, 'wood', 2);
    await goToPlayer(bot, sender);
    return `Demo done: ${collected} And walked back to you!`;
  }
  if (lower.startsWith('chop ') || lower.startsWith('mine ') || lower.startsWith('collect ')) {
    const parts = raw.split(/\s+/);
    const maybeCount = Number(parts[1]);
    const count = Number.isFinite(maybeCount) ? maybeCount : 4;
    const block = Number.isFinite(maybeCount) ? parts.slice(2).join('_') : parts.slice(1).join('_');
    return await collectBlocks(bot, block || 'wood', count);
  }
  return null;
}

export class MinecraftAgent {
  constructor(bot, config) {
    this.bot = bot;
    this.config = config;
    this.history = [];
    this.busy = false;
    this.client = config.apiKey
      ? new OpenAI({
          apiKey: config.apiKey,
          baseURL: config.baseURL,
          ...(config.baseURL.includes('openrouter.ai')
            ? {
                defaultHeaders: {
                  'HTTP-Referer': 'https://github.com/sivab193/minecraft-agent',
                  'X-Title': 'minecraft-agent',
                },
              }
            : {}),
        })
      : null;
  }

  async handleInstruction(instruction, sender = 'terminal') {
    const trimmed = instruction.trim();
    if (!trimmed) return;

    // Immediate stop always interrupts without waiting on the LLM or busy lock
    if (trimmed.toLowerCase() === 'stop') {
      const msg = stopAll(this.bot);
      this.reply(msg);
      return;
    }

    if (this.busy) {
      this.reply('Still working on the previous instruction. Say "stop" to cancel.');
      return;
    }

    this.busy = true;
    try {
      // Fast zero-LLM path for simple built-in commands or when API key isn't configured yet
      const quickResult = await runBuiltInCommand(this.bot, trimmed, sender);
      if (quickResult !== null) {
        this.reply(quickResult);
        return;
      }

      if (!this.client) {
        this.reply(
          'No API key set in .env yet (EXPLABS_API_KEY / LLM_API_KEY). Quick commands: demo, come, follow, guard, chop 4 wood, mine 4 stone, status, stop.'
        );
        return;
      }

      const state = getStateSummary(this.bot);
      const systemPrompt = [
        `You are ${this.bot.username}, an autonomous Minecraft companion bot.`,
        'Execute the user instruction using the available tools. Keep chat replies under 180 characters.',
        'If you need to gather materials before crafting, call collect_blocks first, then craft_item.',
        `Current state: ${JSON.stringify(state)}`,
      ].join('\n');

      this.history.push({ role: 'user', content: `[${sender}]: ${trimmed}` });
      if (this.history.length > 12) {
        this.history = this.history.slice(-12);
      }

      const messages = [{ role: 'system', content: systemPrompt }, ...this.history];

      for (let step = 0; step < 6; step++) {
        const completion = await this.client.chat.completions.create({
          model: this.config.model,
          messages,
          tools: TOOL_DEFINITIONS,
          tool_choice: 'auto',
          temperature: 0.2,
          max_tokens: 400,
        });

        const msg = completion.choices[0]?.message;
        if (!msg) break;

        messages.push(msg);

        if (!msg.tool_calls || msg.tool_calls.length === 0) {
          const text = (msg.content || 'Done.').trim();
          this.history.push({ role: 'assistant', content: text });
          this.reply(text);
          return;
        }

        for (const call of msg.tool_calls) {
          let parsedArgs = {};
          try {
            parsedArgs = call.function.arguments ? JSON.parse(call.function.arguments) : {};
          } catch {
            parsedArgs = {};
          }
          console.log(`[tool] ${call.function.name}(${JSON.stringify(parsedArgs)})`);
          let result;
          try {
            result = await executeTool(this.bot, call.function.name, parsedArgs, sender);
          } catch (err) {
            result = `Error running ${call.function.name}: ${err.message}`;
          }
          console.log(`[tool result] ${result}`);
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: String(result),
          });
        }
      }

      this.reply('Finished action steps.');
    } catch (err) {
      console.error('[agent error]', err);
      this.reply(`Error: ${err.message}`);
    } finally {
      this.busy = false;
    }
  }

  reply(text) {
    const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 220);
    console.log(`[bot] ${clean}`);
    try {
      this.bot.chat(clean);
    } catch {
      // Ignore chat send errors if bot disconnected
    }
  }
}
