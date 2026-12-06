import 'dotenv/config';

const apiKey =
  process.env.LLM_API_KEY ||
  process.env.EXPLABS_API_KEY ||
  process.env.OPENROUTER_API_KEY ||
  '';

const baseURL = (
  process.env.LLM_BASE_URL ||
  (process.env.OPENROUTER_API_KEY && !process.env.EXPLABS_API_KEY
    ? 'https://openrouter.ai/api/v1'
    : 'https://api.experientiallabs.ai/v1')
).replace(/\/+$/, '');

const filter = (process.argv[2] || '').toLowerCase();

const isExpLabs = baseURL.includes('experientiallabs.ai');
const endpoint =
  !apiKey && isExpLabs
    ? 'https://api.experientiallabs.ai/api/models?sort=preferred&limit=100'
    : `${baseURL}/models`;

const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
const res = await fetch(endpoint, { headers });

if (!res.ok) {
  console.error(`Failed to fetch ${endpoint}: HTTP ${res.status} ${res.statusText}`);
  process.exit(1);
}

const json = await res.json();
const rawList = Array.isArray(json.data)
  ? json.data
  : Array.isArray(json.models)
    ? json.models
    : Array.isArray(json)
      ? json
      : [];

const entries = rawList
  .map((entry) => {
    const m = entry.model || entry;
    const slug = m.slug || m.id || m.name;
    const label = m.display_name || '';
    const supportsTools = m.supports_tools ?? entry.supports_tools;
    return { slug, label, supportsTools };
  })
  .filter((e) => e.slug)
  .filter(
    (e) =>
      !filter ||
      e.slug.toLowerCase().includes(filter) ||
      e.label.toLowerCase().includes(filter)
  );

console.log(`Models from ${endpoint} (${entries.length}):`);
for (const e of entries) {
  const meta = [e.label, e.supportsTools === false ? 'no-tools' : '']
    .filter(Boolean)
    .join(' · ');
  console.log(`  ${e.slug}${meta ? `  (${meta})` : ''}`);
}
