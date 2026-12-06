# minecraft-agent

Fast LLM-powered Minecraft companion agent built on **Mineflayer** and **OpenAI-compatible fast LLM APIs** (Experiential Labs, OpenRouter, Groq, Cerebras, OpenAI, Ollama, etc.).

Unlike slow screen-scraping / virtual-mouse bots, `minecraft-agent` connects as a second player over the Minecraft Java protocol:
- **50ms real-time body** (`mineflayer`, `mineflayer-pathfinder`, `mineflayer-collectblock`) handles movement, pathfinding, block mining, swimming, and eating.
- **Fast LLM tool-calling brain** translates natural language instructions into multi-step actions (gather -> craft -> place -> give -> guard).

## Features

- **Dual instruction channels:** Command the bot from **in-game Minecraft chat (`T`)** or directly from the **terminal (`agent>`)**.
- **Works with Experiential Labs & any OpenAI-compatible API:** Configured for **Experiential Labs** (`https://api.experientiallabs.ai/v1`) out of the box (`EXPLABS_API_KEY`); also supports OpenRouter, Groq, Cerebras, OpenAI, or local Ollama by changing `LLM_BASE_URL` and `LLM_MODEL`.
- **Zero-API-key quick commands:** Test movement and gathering immediately without an LLM key using `demo`, `wave`, `come`, `follow`, `guard`, `chop 4 wood`, `mine 4 stone`, `status`, or `stop`.
- **Lightweight survival reflexes:** Automatically eats food from inventory when hungry and swims up in water.

## Quick Setup (macOS / Linux / Windows)

### 1. Prerequisites
- **Node.js 18+** (tested on Node 20+ and Node 26)
- **Minecraft: Java Edition**

### 2. Install
```bash
git clone https://github.com/sivab193/minecraft-agent.git
cd minecraft-agent
npm install
cp .env.example .env
```

### 3. Configure `.env`
Add your **Experiential Labs** API key (from [docs.experientiallabs.ai](https://docs.experientiallabs.ai/docs)) to `.env`:

```env
MC_HOST=localhost
MC_PORT=25565
MC_USERNAME=AgentBot
MC_AUTH=offline

EXPLABS_API_KEY=xpl_your_key_here
LLM_BASE_URL=https://api.experientiallabs.ai/v1
LLM_MODEL=gemini-3.8-flash
```

Other great fast slugs on Experiential Labs include `claude-haiku-5.5`, `glm-5.3-flash`, `deepseek-v4.1-flash-1017`, and `gpt-6-luna`. List available models from your configured gateway anytime with:
```bash
npm run models
# or filter by keyword:
npm run models fast
```

> **Note for Singleplayer / TLauncher:** The agent joins as a second Minecraft player; it cannot attach directly to a save file or the single-player process. For an offline bot, run a local Paper or vanilla server with `online-mode=false`, and point both your Minecraft client and the bot at that server. Copy the world into the server folder first; keep the original save as a backup. Bind the server to `127.0.0.1` and do not expose an offline-mode server to the internet.
>
> **Minecraft 26.3:** The currently released Mineflayer client supports through 26.1; upstream 26.3 support is still in progress. A working bridge is ViaProxy 3.4.13 or later, which supports 26.3. Run Paper 26.3 on port 25565, then start ViaProxy:
> This agent sends the `tick_end` movement packet needed to stay connected to 26.3 servers; see the [upstream Mineflayer issue](https://github.com/PrismarineJS/mineflayer/issues/4189).
>
> In the Paper server's `server.properties`, use:
>
> ```properties
> server-ip=127.0.0.1
> server-port=25565
> online-mode=false
> level-name=world
> ```
>
> ```bash
> java -jar ViaProxy-3.4.14.jar cli --target-address 127.0.0.1:25565 --target-version 26.3
> ```
>
> ViaProxy listens on port 25568 by default. Set the agent's `.env` to `MC_HOST=127.0.0.1`, `MC_PORT=25568`, `MC_AUTH=offline`, and `MC_VERSION=26.1`. In TLauncher, join the Paper server directly at `localhost` (port `25565`). Paper 26.1 and newer requires Java 25. Accept Paper's EULA yourself before its first successful start. See [Paper's Java requirements](https://docs.papermc.io/paper/getting-started/) and the [Mineflayer 26.3 compatibility discussion](https://github.com/PrismarineJS/mineflayer/discussions/4190).

### 4. Run
```bash
npm start
```

## How to Command the Bot

Once `AgentBot` spawns in your world, type instructions either in **Minecraft chat (`T`)** or the **terminal prompt (`agent>`)**:

- `demo` — waves at you, chops 2 logs, and walks back to you
- `follow me` / `come here` / `stop`
- `chop 6 oak logs and craft planks`
- `mine 8 stone`
- `guard me` — follows you and attacks nearby hostile mobs
- `give me 4 oak_planks`
- `status` — prints position, health, food, and inventory

## Architecture

- `src/index.js` — Mineflayer connection lifecycle, survival reflexes, chat & CLI input.
- `src/agent.js` — OpenAI-compatible multi-step tool-calling loop and fast built-in commands.
- `src/skills.js` — Deterministic Mineflayer skills (`collectBlocks`, `craftItem`, `followPlayer`, `startGuardMode`, `placeBlockNear`, `giveItemsToPlayer`, `getStateSummary`, etc.).
