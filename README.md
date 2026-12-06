# minecraft-agent

Fast LLM-powered Minecraft companion bot built on **Mineflayer** + **OpenAI-compatible fast LLMs** (OpenRouter, Groq, Cerebras, OpenAI, Ollama, etc.).

## How it takes instructions
Once the bot joins your world, you can command it in **two ways**:
1. **In-game Minecraft chat (`T`)** — type natural language like:
   - `follow me`
   - `chop 6 oak logs and craft planks`
   - `guard me`
   - `give me 4 oak_planks`
   - `stop`
2. **Terminal prompt (`agent>`)** — type the same instructions directly in the terminal where the bot is running.

Even **without an API key**, built-in fast commands work immediately: `demo`, `wave`, `come`, `follow`, `guard`, `chop 4 wood`, `mine 4 stone`, `status`, `stop`.

## Quick Setup (Mac mini)

1. Copy `.env.example` to `.env` and add your OpenRouter (or other fast LLM) key:
   ```bash
   cp .env.example .env
   ```
   Set `LLM_API_KEY=sk-or-v1-...` (defaults to `google/gemini-2.5-flash` via OpenRouter).

2. Make sure the bot can connect to your world:
   - **Important for Singleplayer:** Vanilla *Open to LAN* enforces Microsoft auth (`online-mode=true`), which rejects offline bots (and using your own Microsoft account kicks you out).
   - Either:
     - **Recommended:** Copy your singleplayer world (`~/Library/Application Support/minecraft/saves/<World>`) into a local **PaperMC** or vanilla server folder with `online-mode=false` in `server.properties`, or
     - Install a client LAN mod like **LAN Server Properties** to set `online-mode=false` on Open to LAN, and update `MC_PORT` in `.env` to match the LAN port.

3. Run the bot:
   ```bash
   npm start
   ```
