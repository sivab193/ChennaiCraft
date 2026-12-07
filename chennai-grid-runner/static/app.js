"use strict";

const $ = (id) => document.getElementById(id);
const statusColors = { ready: "#8ea39a", queued: "#f2c56b", running: "#62b9f4", done: "#27c77a", failed: "#ec786c" };
const map = L.map("map", { preferCanvas: true, minZoom: 9, maxZoom: 17 });
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "© <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap contributors</a>",
}).addTo(map);
const renderer = L.canvas({ padding: 0.5 });
const layers = new Map();
const appliedStyles = new Map();
let selected = null;
let lastStatus = "";

function fmtSeconds(value) {
  if (value == null || !Number.isFinite(value)) return "Estimating time left…";
  if (value < 60) return `${value}s left`;
  const mins = Math.ceil(value / 60);
  return mins < 60 ? `${mins} min left` : `${Math.floor(mins / 60)}h ${mins % 60}m left`;
}

function styleFor(id, state) {
  const tileState = state.tiles?.[id] || "ready";
  const chosen = id === selected;
  return {
    color: chosen ? "#ffffff" : tileState === "done" ? "#135b3e" : "#14221b",
    weight: chosen ? 2.4 : tileState === "done" ? 0.9 : 0.7,
    fillColor: statusColors[tileState] || statusColors.ready,
    fillOpacity: chosen ? 0.7 : tileState === "ready" ? 0.19 : tileState === "done" ? 0.78 : 0.62,
  };
}

function cellTooltip(cell, tileState) {
  const labels = { ready: "Available", queued: "Queued", running: "Building", done: "Complete", failed: "Needs attention" };
  return `${cell.id} · ${labels[tileState] || "Available"} · ${cell.width} × ${cell.height} m`;
}

function applyCellStyle(id, state) {
  const tileState = state.tiles?.[id] || "ready";
  const key = `${tileState}:${id === selected}`;
  if (appliedStyles.get(id) === key) return;
  const layer = layers.get(id);
  if (layer) {
    layer.setStyle(styleFor(id, state));
    const cell = state.grid?.find((entry) => entry.id === id);
    if (cell) layer.setTooltipContent(cellTooltip(cell, tileState));
  }
  appliedStyles.set(id, key);
}

function chooseCell(cell) {
  selected = cell.id;
  $("cellSearch").value = cell.id;
  $("selectedHeading").textContent = cell.id;
  $("cellDescription").textContent = `${cell.width} × ${cell.height} blocks · world X/Z ${cell.world_x}, ${cell.world_z}`;
  for (const id of layers.keys()) applyCellStyle(id, latestState || {});
  syncSelectedStatus(latestState || {});
  updateSelectedButton(latestState || {});
}

function syncSelectedStatus(state) {
  const badge = $("cellStatusBadge");
  if (!selected) {
    badge.textContent = "Choose one";
    badge.dataset.status = "ready";
    return;
  }
  const tileState = state.tiles?.[selected] || "ready";
  const labels = { ready: "Available", queued: "Queued", running: "Building", done: "Complete", failed: "Needs attention" };
  badge.textContent = labels[tileState] || "Available";
  badge.dataset.status = tileState;
}

let latestState = null;
function updateSelectedButton(state) {
  const button = $("generateCell");
  if (!selected) { button.disabled = true; return; }
  const tileState = state.tiles?.[selected] || "ready";
  button.disabled = !state.world_ready || state.paper_running || ["queued", "running", "done"].includes(tileState);
  button.textContent = tileState === "done" ? "Cell already complete" : tileState === "queued" ? "Cell queued" : tileState === "running" ? "Cell is running" : state.paper_running ? "Stop Paper to generate" : "Generate selected cell";
}

function makeMap(state) {
  const cellOptions = document.createDocumentFragment();
  for (const cell of state.grid) {
    const option = document.createElement("option");
    option.value = cell.id;
    cellOptions.append(option);
    const layer = L.rectangle([[cell.south, cell.west], [cell.north, cell.east]], {
      ...styleFor(cell.id, state), renderer,
    }).addTo(map);
    layer.bindTooltip(cellTooltip(cell, state.tiles?.[cell.id] || "ready"), { sticky: true });
    layer.on("click", () => chooseCell(cell));
    layers.set(cell.id, layer);
    appliedStyles.set(cell.id, `${state.tiles?.[cell.id] || "ready"}:${cell.id === selected}`);
  }
  $("cellIds").replaceChildren(cellOptions);
  const marina = state.grid.find((cell) => cell.id === "R27-C41") || state.grid[0];
  if (marina) {
    map.setView([(marina.south + marina.north) / 2, (marina.west + marina.east) / 2], 12);
    chooseCell(marina);
  }
}

function updateMapStyles(state) {
  for (const id of layers.keys()) applyCellStyle(id, state);
}

function renderState(state) {
  latestState = state;
  $("gridTotal").textContent = `${state.grid.length.toLocaleString()} cells`;
  if (layers.size === 0) makeMap(state);
  else updateMapStyles(state);
  syncSelectedStatus(state);

  const statuses = Object.values(state.tiles || {});
  const done = statuses.filter((value) => value === "done").length;
  const queued = statuses.filter((value) => value === "queued").length;
  const running = statuses.filter((value) => value === "running").length;
  const failed = statuses.filter((value) => value === "failed").length;
  const total = state.grid.length;
  const remaining = Math.max(0, total - done);
  const cityPercent = total ? (done / total) * 100 : 0;
  const formattedPercent = cityPercent > 0 && cityPercent < 1 ? `${cityPercent.toFixed(2)}%` : `${cityPercent.toFixed(1)}%`;
  $("cityProgress").max = Math.max(1, total);
  $("cityProgress").value = done;
  $("cityProgress").setAttribute("aria-label", `Chennai coverage: ${done.toLocaleString()} of ${total.toLocaleString()} cells complete`);
  $("cityPercent").textContent = formattedPercent;
  $("cityProgressSummary").textContent = remaining === 0
    ? `${done.toLocaleString()} of ${total.toLocaleString()} cells complete · Chennai grid complete`
    : `${done.toLocaleString()} of ${total.toLocaleString()} cells complete · ${remaining.toLocaleString()} remaining`;
  $("countDone").textContent = done;
  $("countQueued").textContent = queued;
  $("countReady").textContent = Math.max(0, total - done - queued - running - failed);

  const p = state.progress || {};
  const active = Boolean(state.current);
  const percent = active ? Number(p.percent || 0) : 0;
  $("cellProgress").value = percent;
  $("cellProgress").setAttribute("aria-label", active ? `Generation progress for ${state.current}` : "Generation progress");
  $("progressPercent").textContent = `${percent.toFixed(1)}%`;
  $("progressLabel").textContent = active ? `${state.current}: ${p.phase || "Starting"}` : (state.message || "Waiting for a cell");
  $("rowProgress").textContent = active && p.total_rows ? `Map rows ${p.row}/${p.total_rows}` : "Rows —";
  $("eta").textContent = active ? fmtSeconds(p.eta_seconds) : "Time left —";
  $("cancelJob").disabled = !active;
  updateSelectedButton(state);

  const world = $("worldStatus");
  const statusPill = world.parentElement;
  const badge = $("paperBadge");
  statusPill.classList.toggle("is-ready", Boolean(state.world_ready));
  statusPill.classList.toggle("is-running", Boolean(state.paper_running));
  if (state.world_initializing) {
    world.textContent = "Creating the new Paper world…";
    badge.textContent = "Preparing";
  } else if (state.world_ready) {
    world.textContent = state.paper_running ? `Paper running · localhost:${state.server_port}` : "Fresh Chennai world is ready";
    badge.textContent = state.paper_running ? "Running" : "Ready";
  } else {
    world.textContent = state.world_error || "Create the new Paper world to begin";
    badge.textContent = "Not initialized";
  }
  badge.classList.toggle("online", Boolean(state.paper_running));
  $("initializeWorld").disabled = state.world_ready || state.world_initializing || !$("eulaAccepted").checked;
  $("startPaper").disabled = !state.world_ready || state.paper_running || active || (state.queue || []).length > 0;
  $("stopPaper").disabled = !state.paper_running;
  $("opPlayer").disabled = !state.paper_running;
  $("tpPlayer").disabled = !state.paper_running || !selected || state.tiles?.[selected] !== "done";
  $("serverMessage").textContent = state.world_error || state.message || "";
  const newLog = (state.paper_log || "").trim();
  if (newLog !== lastStatus) {
    $("serverLog").textContent = newLog || "No Paper log yet.";
    lastStatus = newLog;
  }
}

async function refresh() {
  try {
    const response = await fetch(latestState ? "/api/state" : "/api/state?include_grid=1", { cache: "no-store" });
    if (!response.ok) throw new Error(`State request failed (${response.status})`);
    const incoming = await response.json();
    if (!incoming.grid && latestState) incoming.grid = latestState.grid;
    renderState(incoming);
  } catch (error) {
    $("worldStatus").textContent = `Runner connection lost: ${error.message}`;
  }
}

async function postJson(path, body = {}) {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}

$("generateCell").addEventListener("click", async () => {
  try {
    const result = await postJson("/api/generate", { cell_id: selected });
    $("queueMessage").textContent = result.message;
    await refresh();
  } catch (error) { $("queueMessage").textContent = error.message; }
});
$("initializeWorld").addEventListener("click", async () => {
  try { await postJson("/api/world/initialize", { eula_accepted: $("eulaAccepted").checked }); await refresh(); }
  catch (error) { $("serverMessage").textContent = error.message; }
});
$("eulaAccepted").addEventListener("change", () => {
  if (latestState) $("initializeWorld").disabled = latestState.world_ready || latestState.world_initializing || !$("eulaAccepted").checked;
});
$("startPaper").addEventListener("click", async () => {
  try { const result = await postJson("/api/server/start"); $("serverMessage").textContent = result.message; await refresh(); }
  catch (error) { $("serverMessage").textContent = error.message; }
});
$("stopPaper").addEventListener("click", async () => {
  try { const result = await postJson("/api/server/stop"); $("serverMessage").textContent = result.message; await refresh(); }
  catch (error) { $("serverMessage").textContent = error.message; }
});
$("opPlayer").addEventListener("click", async () => {
  try {
    const result = await postJson("/api/server/player", { action: "op", player: $("playerName").value });
    $("serverMessage").textContent = result.message;
  } catch (error) { $("serverMessage").textContent = error.message; }
});
$("tpPlayer").addEventListener("click", async () => {
  try {
    const result = await postJson("/api/server/player", { action: "tp", player: $("playerName").value, cell_id: selected });
    $("serverMessage").textContent = result.message;
  } catch (error) { $("serverMessage").textContent = error.message; }
});
$("cancelJob").addEventListener("click", async () => {
  try { const result = await postJson("/api/cancel"); $("queueMessage").textContent = result.message; }
  catch (error) { $("queueMessage").textContent = error.message; }
});
$("findCell").addEventListener("click", () => {
  const cell = latestState?.grid.find((entry) => entry.id.toLowerCase() === $("cellSearch").value.trim().toLowerCase());
  if (!cell) { $("queueMessage").textContent = "No cell with that ID. Click a square or use an ID like R27-C41."; return; }
  chooseCell(cell);
  map.fitBounds([[cell.south, cell.west], [cell.north, cell.east]], { maxZoom: 13 });
});
$("cellSearch").addEventListener("keydown", (event) => { if (event.key === "Enter") $("findCell").click(); });

refresh();
window.setInterval(refresh, 1000);
