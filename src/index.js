import 'dotenv/config';
import readline from 'node:readline';
import mineflayer from 'mineflayer';
import pathfinderPkg from 'mineflayer-pathfinder';
import { MinecraftAgent } from './agent.js';
import { collectBlockPlugin, eatBestFood, initMovements, waveAndLook } from './skills.js';

const { pathfinder } = pathfinderPkg;

const config = {
  host: process.env.MC_HOST || 'localhost',
  port: Number(process.env.MC_PORT || 25565),
  username: process.env.MC_USERNAME || 'AgentBot',
  auth: process.env.MC_AUTH || 'offline',
  version: process.env.MC_VERSION || false,
  apiKey:
    process.env.LLM_API_KEY ||
    process.env.EXPLABS_API_KEY ||
    process.env.OPENROUTER_API_KEY ||
    '',
  baseURL:
    process.env.LLM_BASE_URL ||
    (process.env.OPENROUTER_API_KEY && !process.env.EXPLABS_API_KEY
      ? 'https://openrouter.ai/api/v1'
      : 'https://api.experientiallabs.ai/v1'),
  model: process.env.LLM_MODEL || 'gemini-3.8-flash',
  chatPrefix: process.env.CHAT_PREFIX || '',
  ownerUsername: process.env.OWNER_USERNAME || '',
  autoGreet: (process.env.AUTO_GREET || 'true').toLowerCase() === 'true',
};

console.log(
  `Connecting ${config.username} to ${config.host}:${config.port} (auth=${config.auth}, model=${
    config.apiKey ? config.model : 'offline-built-ins-only'
  })...`
);

const bot = mineflayer.createBot({
  host: config.host,
  port: config.port,
  username: config.username,
  auth: config.auth,
  ...(config.version ? { version: config.version } : {}),
});

// Minecraft 26.3 rejects a second movement packet unless the client ends its
// tick. Mineflayer's released build does not send tick_end yet, so pair it with
// each movement packet. Older protocols may not know this packet; keep those
// connections working by ignoring the unsupported-packet error.
const writeClientPacket = bot._client.write.bind(bot._client);
bot._client.write = (name, packet) => {
  const result = writeClientPacket(name, packet);
  if (['position', 'position_look', 'look', 'flying'].includes(name)) {
    try {
      writeClientPacket('tick_end', {});
    } catch {
      // tick_end is only available on newer Java protocols
    }
  }
  return result;
};

bot.loadPlugin(pathfinder);
bot.loadPlugin(collectBlockPlugin);

const agent = new MinecraftAgent(bot, config);

bot.once('spawn', async () => {
  console.log(`[spawn] ${bot.username} joined the world at ${bot.entity.position.floored()}`);
  initMovements(bot);

  if (config.autoGreet) {
    try {
      await waveAndLook(bot, config.ownerUsername);
      bot.chat(
        config.apiKey
          ? `Hey! I'm ${bot.username}. Tell me what to do in chat!`
          : `Hey! I'm ${bot.username}. Try: demo, follow, come, chop 4 wood, stop.`
      );
    } catch {
      // Ignore startup greet errors
    }
  }
});

// Lightweight survival reflex: eat when hungry and swim in water
bot.on('health', async () => {
  if (bot.food < 14 && !agent.busy) {
    try {
      await eatBestFood(bot);
    } catch {
      // Ignore if no food available
    }
  }
});

bot.on('physicsTick', () => {
  if (bot.entity?.isInWater) {
    bot.setControlState('jump', true);
  } else {
    bot.setControlState('jump', false);
  }
});

// Listen to in-game Minecraft chat instructions
bot.on('chat', (username, message) => {
  if (username === bot.username) return;
  if (config.ownerUsername && username !== config.ownerUsername) return;

  let text = message.trim();
  if (config.chatPrefix) {
    if (!text.startsWith(config.chatPrefix)) return;
    text = text.slice(config.chatPrefix.length).trim();
  }

  console.log(`[chat] <${username}> ${text}`);
  agent.handleInstruction(text, username);
});

bot.on('kicked', (reason) => console.error('[kicked]', reason));
bot.on('error', (err) => console.error('[bot error]', err.message));
bot.on('end', (reason) => {
  console.log('[disconnected]', reason);
  process.exit(0);
});

// Listen to terminal instructions too
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: 'agent> ',
});

rl.prompt();
rl.on('line', (line) => {
  const input = line.trim();
  if (input === 'exit' || input === 'quit') {
    bot.quit();
    process.exit(0);
  }
  if (input) {
    agent.handleInstruction(input, config.ownerUsername || 'terminal');
  }
  rl.prompt();
});
