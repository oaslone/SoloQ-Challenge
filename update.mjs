// Met à jour data/standings.json à partir des profils OP.GG des participants.
// Aucune clé API : lecture de la page publique OP.GG (balise meta "description").
import fs from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const readJson = async (p, fallback) => {
  try { return JSON.parse(await fs.readFile(new URL(p, ROOT), 'utf8')); }
  catch (e) { if (fallback !== undefined) return fallback; throw e; }
};
const writeJson = async (p, data) => {
  await fs.mkdir(new URL('.', new URL(p, ROOT)), { recursive: true });
  await fs.writeFile(new URL(p, ROOT), JSON.stringify(data, null, 2) + '\n');
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const config = await readJson('config.json');
const participants = await readJson('participants.json');
const state = await readJson('data/state.json', { players: {}, days: {} });
state.players ??= {}; state.days ??= {};

const TZ = config.fuseau || 'Europe/Paris';
const REGION = (config.region || 'euw').toLowerCase();

// ---------- Dates (heure de Paris) ----------
function parisNow(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const o = Object.fromEntries(f.formatToParts(d).map(p => [p.type, p.value]));
  return { date: `${o.year}-${o.month}-${o.day}`, time: `${o.hour === '24' ? '00' : o.hour}:${o.minute}` };
}
const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay(); // 0 = dimanche
const isWeekend = date => [0, 6].includes(weekday(date));
const quotaFor = date => (isWeekend(date) ? config.quotaWeekend : config.quotaSemaine);
const addDays = (date, n) => {
  const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000);

const now = parisNow();
const today = now.date;
const status = today < config.debut ? 'a_venir' : today > config.fin ? 'termine' : 'en_cours';

if (status === 'termine' && state.frozen) {
  console.log('Challenge terminé, classement figé. Rien à faire.');
  process.exit(0);
}

// ---------- Rangs → Points Challenge ----------
const TIERS = {
  IRON: 0, BRONZE: 400, SILVER: 800, GOLD: 1200, PLATINUM: 1600,
  EMERALD: 2000, DIAMOND: 2400, MASTER: 2800, GRANDMASTER: 2800, CHALLENGER: 2800,
};
const TIER_ALIASES = {
  fer: 'IRON', iron: 'IRON', bronze: 'BRONZE', argent: 'SILVER', silver: 'SILVER',
  or: 'GOLD', gold: 'GOLD', platine: 'PLATINUM', platinum: 'PLATINUM',
  emeraude: 'EMERALD', 'émeraude': 'EMERALD', emerald: 'EMERALD',
  diamant: 'DIAMOND', diamond: 'DIAMOND', 'maître': 'MASTER', maitre: 'MASTER', master: 'MASTER',
  'grand maître': 'GRANDMASTER', 'grand maitre': 'GRANDMASTER', grandmaster: 'GRANDMASTER',
  challenger: 'CHALLENGER',
};
const APEX = ['MASTER', 'GRANDMASTER', 'CHALLENGER'];
function pointsChallenge(tier, division, lp) {
  if (APEX.includes(tier)) return 2800 + lp;
  return TIERS[tier] + (4 - (division || 4)) * 100 + lp;
}

// ---------- Lecture OP.GG ----------
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const decode = s => s
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
const num = s => parseInt(String(s).replace(/[^\d]/g, ''), 10);

function splitRiotId(riotId) {
  const i = riotId.lastIndexOf('#');
  if (i < 1) throw new Error(`Riot ID invalide : "${riotId}" (format attendu Pseudo#TAG)`);
  return [riotId.slice(0, i).trim(), riotId.slice(i + 1).trim()];
}
const opggUrl = riotId => {
  const [name, tag] = splitRiotId(riotId);
  return `https://op.gg/lol/summoners/${REGION}/${encodeURIComponent(name)}-${encodeURIComponent(tag)}`;
};

function extractMeta(html) {
  for (const key of ['description', 'og:description']) {
    const tags = html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${key}["'][^>]*>`, 'gi')) || [];
    for (const t of tags) {
      const m = t.match(/content=["']([^"']*)["']/i) || t.match(/content="([^"]*)"/i);
      if (m) return decode(m[1]);
    }
  }
  return null;
}

const RANK_RE = new RegExp(
  '\\/\\s*(Iron|Bronze|Silver|Gold|Platinum|Emerald|Diamond|Grandmaster|Grand\\s*Ma[iî]tre|Master|Ma[iî]tre|Challenger|Fer|Argent|Or|Platine|[ÉE]meraude|Diamant)' +
  '\\s+(?:([1-4])\\s+)?([\\d.,]+)\\s*LP\\s*\\/\\s*([\\d.,]+)\\s*(?:Win|W|Victoires?|V)\\s*([\\d.,]+)\\s*(?:Lose|L|D[ée]faites?|D)',
  'i');

function parseRank(meta) {
  const m = meta.match(RANK_RE);
  if (!m) return null;
  const tier = TIER_ALIASES[m[1].toLowerCase().replace(/\s+/g, ' ')] || m[1].toUpperCase();
  return { tier, division: m[2] && !APEX.includes(tier) ? +m[2] : null, lp: num(m[3]), wins: num(m[4]), losses: num(m[5]) };
}

async function fetchProfile(riotId) {
  const url = opggUrl(riotId);
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const meta = extractMeta(html);
      if (!meta) throw new Error('balise meta introuvable (page OP.GG modifiée ou bloquée)');
      const rank = parseRank(meta);
      if (rank) return { ...rank, ranked: true, meta };
      if (/\/\s*Lv\.?\s*\d+/i.test(meta) || /#/.test(meta)) return { ranked: false, meta };
      throw new Error(`format inattendu : "${meta.slice(0, 120)}"`);
    } catch (e) {
      lastErr = e;
      await sleep(2000 * attempt);
    }
  }
  throw lastErr;
}

// ---------- Rafraîchissement via le serveur MCP officiel d'OP.GG (sans clé, au mieux) ----------
const MCP_URL = 'https://mcp-api.op.gg/mcp';
let mcp = null; // { session, renewTool }
async function mcpPost(body, session) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (session) headers['Mcp-Session-Id'] = session;
  const res = await fetch(MCP_URL, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  const sid = res.headers.get('mcp-session-id');
  let json = null;
  try { json = JSON.parse(text); } catch {
    const line = text.split('\n').reverse().find(l => l.startsWith('data:'));
    if (line) try { json = JSON.parse(line.slice(5)); } catch {}
  }
  return { json, sid, ok: res.ok };
}
async function mcpInit() {
  if (mcp !== null) return mcp;
  mcp = false;
  try {
    const init = await mcpPost({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'soloq-challenge', version: '1.0' } } });
    const session = init.sid || null;
    await mcpPost({ jsonrpc: '2.0', method: 'notifications/initialized' }, session);
    const list = await mcpPost({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, session);
    const tools = list.json?.result?.tools || [];
    const renew = tools.find(t => /lol.*renew|renew.*summoner/i.test(t.name));
    if (renew) mcp = { session, renewTool: renew.name };
    console.log(renew ? `MCP OP.GG : outil de rafraîchissement "${renew.name}"` : 'MCP OP.GG : pas d\'outil de rafraîchissement, lecture directe.');
  } catch (e) {
    console.log('MCP OP.GG indisponible :', e.message);
  }
  return mcp;
}
async function renew(riotId) {
  if (!config.renouvelerOpgg) return;
  const m = await mcpInit();
  if (!m) return;
  const [game_name, tag_line] = splitRiotId(riotId);
  try {
    await mcpPost({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: {
      name: m.renewTool, arguments: { game_name, tag_line, region: REGION.toUpperCase() } } }, m.session);
  } catch {}
}

// ---------- Collecte ----------
const errors = [];
const rows = [];
for (const p of participants) {
  const key = p.riotId.toLowerCase();
  const st = (state.players[key] ??= { dayStart: {}, dayEnd: {} });
  let prof = null;
  try {
    await renew(p.riotId);
    prof = await fetchProfile(p.riotId);
  } catch (e) {
    errors.push(`${p.nom} (${p.riotId}) : ${e.message}`);
    console.log('ERREUR', p.riotId, e.message);
  }

  if (prof) {
    st.last = { ...prof, at: new Date().toISOString() };
    delete st.last.meta;
    const total = prof.ranked ? prof.wins + prof.losses : 0;
    if (st.dayStart[today] === undefined) {
      // Point de départ du jour = dernière valeur vue la veille (sinon valeur actuelle)
      st.dayStart[today] = (st.lastDate === addDays(today, -1) && st.lastTotal != null) ? st.lastTotal : total;
    }
    st.dayEnd[today] = total;
    st.lastTotal = total;
    st.lastDate = today;
  }
  rows.push({ p, key, st });
  await sleep(1500);
}

// ---------- Calculs ----------
const challengeDays = [];
for (let d = config.debut; d <= config.fin && d <= today; d = addDays(d, 1)) challengeDays.push(d);

const players = rows.map(({ p, key, st }) => {
  const last = st.last || null;
  const ranked = !!(last && last.ranked);
  const pcBase = ranked ? pointsChallenge(last.tier, last.division, last.lp) : null;
  const bonus = (config.bonus || {})[String(p.rangSaisonPrecedente || '').toUpperCase()] || 0;
  const penalites = (p.penalites || 0) * config.penalite;

  const parJour = challengeDays.map(d => {
    const s = st.dayStart?.[d], e = st.dayEnd?.[d];
    const parties = s != null && e != null ? Math.max(0, e - s) : null;
    return { date: d, parties, quota: quotaFor(d), depassement: parties != null ? Math.max(0, parties - quotaFor(d)) : 0 };
  });
  const partiesChallenge = parJour.reduce((a, j) => a + (j.parties || 0), 0);
  const alertes = parJour.filter(j => j.depassement > 0).map(j => ({ date: j.date, parties: j.parties, quota: j.quota }));
  const jourActuel = parJour.find(j => j.date === today);

  return {
    nom: p.nom,
    riotId: p.riotId,
    opgg: opggUrl(p.riotId),
    ranked,
    tier: last?.tier || null,
    division: last?.division || null,
    lp: last?.lp ?? null,
    wins: last?.wins ?? null,
    losses: last?.losses ?? null,
    winrate: ranked && last.wins + last.losses > 0 ? Math.round((last.wins / (last.wins + last.losses)) * 100) : null,
    pcBase,
    bonus,
    penalites,
    score: ranked ? pcBase + bonus - penalites : null,
    partiesChallenge,
    partiesAujourdhui: jourActuel?.parties ?? 0,
    classe: partiesChallenge >= config.minParties,
    alertes,
    majOpgg: last?.at || null,
  };
});

players.sort((a, b) =>
  (b.score ?? -1e9) - (a.score ?? -1e9) ||
  (b.winrate ?? 0) - (a.winrate ?? 0) ||
  a.partiesChallenge - b.partiesChallenge);

// Évolution par rapport au classement final de la veille
const prevOrder = state.days[addDays(today, -1)]?.ordre || null;
players.forEach((pl, i) => {
  pl.position = i + 1;
  const k = pl.riotId.toLowerCase();
  const prev = prevOrder ? prevOrder.indexOf(k) : -1;
  pl.evolution = prev >= 0 ? prev + 1 - pl.position : null;
});
state.days[today] = { ordre: players.map(p => p.riotId.toLowerCase()), maj: now.time };

const jour = status === 'en_cours' ? daysBetween(config.debut, today) + 1 : null;
const out = {
  nom: config.nom,
  majIso: new Date().toISOString(),
  majParis: `${today} ${now.time}`,
  statut: status,
  debut: config.debut,
  fin: config.fin,
  jour,
  totalJours: daysBetween(config.debut, config.fin) + 1,
  aujourdhui: today,
  weekend: isWeekend(today),
  quotaDuJour: quotaFor(today),
  minParties: config.minParties,
  cagnotte: participants.length * (config.inscription || 0),
  participants: participants.length,
  joueurs: players,
  erreurs: errors,
};

if (status === 'termine') state.frozen = true;
await writeJson('data/state.json', state);
await writeJson('data/standings.json', out);
console.log(`OK : ${players.length} joueurs, ${errors.length} erreur(s). Statut : ${status}.`);
if (errors.length === participants.length && participants.length > 0) process.exitCode = 1;
