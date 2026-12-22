// What the owner decides: who has which rank, and the capes and emotes the owner made for everyone.
// It is one file, state.json, plus one picture per cape. On a host without a disk they live in a branch of the GitHub repo,
// because a free server forgets everything when it sleeps. Nothing counts until it is stored, so nothing is lost by surprise.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const NAME = /^\w{1,16}$/, UUID = /^[0-9a-f]{32}$/, HASH = /^[0-9a-f]{64}$/, MADE = /^(vip_)?c_[0-9a-f]{8}$/, TITLE = /^[\p{L}\p{N}][\p{L}\p{N} '!?&.-]{0,19}$/u;
const EFFECTS = ['none', 'notes', 'hearts', 'flames', 'sparkles', 'snow', 'magic', 'smoke', 'splash'];
const START = {
  admin: { name: 'Admin', color: 'FF5555', vip: true }, mod: { name: 'Mod', color: '55A8FF', vip: true }, helper: { name: 'Helper', color: '4FD6C4', vip: true },
  builder: { name: 'Builder', color: 'FF9F45', vip: true }, artist: { name: 'Artist', color: 'C98BFF', vip: true }, creator: { name: 'Creator', color: 'FF6FB5', vip: true },
  legend: { name: 'Legend', color: '7DF07A', vip: true }, friend: { name: 'Friend', color: 'A9C7FF', vip: false }, vip: { name: 'VIP', color: 'FFC83D', vip: true },
};
const OWNER = { id: 'owner', name: 'Owner', color: 'FF7AC6', vip: true };
class Refuse extends Error { constructor(code, text) { super(text); this.code = code; } }
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const plain = o => o && typeof o === 'object' && !Array.isArray(o);

// ---------- where it is kept ----------
function disk(dir) {
  return { saves: true, read: async n => { try { return fs.readFileSync(path.join(dir, n)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    write: async (n, b) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, n + '.tmp'), b); fs.renameSync(path.join(dir, n + '.tmp'), path.join(dir, n)); } };
}
function github(repo, token, api) {
  const shas = new Map(), base = `${api}/repos/${repo}`;
  const ask = (url, o = {}) => fetch(base + url, { ...o, signal: AbortSignal.timeout(20000), headers: { accept: 'application/vnd.github+json', 'user-agent': 'blockyard-online', ...(token ? { authorization: 'Bearer ' + token } : {}), ...o.headers } });
  const branch = async () => {
    if ((await ask('/git/ref/heads/data')).status !== 404) return;
    const main = await (await ask('')).json(), at = await (await ask('/git/ref/heads/' + main.default_branch)).json();
    const r = await ask('/git/refs', { method: 'POST', body: JSON.stringify({ ref: 'refs/heads/data', sha: at.object.sha }) });
    if (r.status !== 201) throw new Error('GitHub did not make the branch: ' + r.status);
  };
  return { saves: !!token,
    read: async n => {
      const r = await ask(`/contents/${n}?ref=data`); if (r.status === 404) return null; if (r.status !== 200) throw new Error('GitHub answered ' + r.status);
      const o = await r.json(); shas.set(n, o.sha); if (o.content && o.encoding === 'base64') return Buffer.from(o.content, 'base64');
      const raw = await ask(`/contents/${n}?ref=data`, { headers: { accept: 'application/vnd.github.raw+json' } }); if (raw.status !== 200) throw new Error('GitHub answered ' + raw.status); // over 1 MB
      return Buffer.from(await raw.arrayBuffer());
    },
    write: async (n, b) => {
      if (!shas.size) await branch();
      const r = await ask('/contents/' + n, { method: 'PUT', body: JSON.stringify({ message: 'Update ' + n, branch: 'data', content: b.toString('base64'), ...(shas.has(n) ? { sha: shas.get(n) } : {}) }) });
      if (r.status !== 200 && r.status !== 201) { const e = new Error('GitHub answered ' + r.status); e.stale = r.status === 409 || r.status === 422; throw e; }
      shas.set(n, (await r.json()).content.sha);
    } };
}

module.exports = function made(env, badges) {
  const repo = env.GITHUB_REPO || env.RENDER_GIT_REPO_SLUG;
  const store = env.DATA ? disk(env.DATA) : repo && /^[\w.-]+\/[\w.-]+$/.test(repo) ? github(repo, env.GITHUB_TOKEN, env.GITHUB_API || 'https://api.github.com') : { saves: false, read: async () => null };
  const lookup = env.LOOKUP_HOST || 'https://api.minecraftservices.com/minecraft/profile/lookup/name/';
  const empty = () => ({ v: 0, owner: '', keys: [], ranks: structuredClone(START), people: {}, capes: [], emotes: [] });
  let state = empty(), ready = false, line = Promise.resolve(); const pictures = new Map(), opening = new Map();

  async function load() {
    const b = await store.read('state.json');
    if (b) { const s = JSON.parse(b.toString('utf8')); if (!plain(s) || !plain(s.ranks) || !plain(s.people) || !Array.isArray(s.capes) || !Array.isArray(s.emotes)) throw new Error('state.json is damaged'); state = { ...empty(), ...s }; }
    ready = true;
  }
  // Never starts from nothing because the store was out of reach: that would wipe everybody's rank with the next change.
  const begin = () => load().catch(e => { console.error('Stored things:', e.message); setTimeout(begin, env.RETRY || 15000).unref(); });
  begin();

  /** Changes one thing at a time, and only keeps it once it is stored. */
  function change(edit) {
    const run = line.then(async () => {
      if (!store.saves) throw new Refuse(503, 'The server has nowhere to keep this yet. Saving has to be set up first.');
      if (!ready) throw new Refuse(503, 'The server is still waking up. Try again in a moment.');
      const next = structuredClone(state), out = await edit(next); next.v = Math.max(Date.now(), state.v + 1);
      try { await store.write('state.json', Buffer.from(JSON.stringify(next, null, 1))); }
      catch (e) { console.error('Saving:', e.message); if (e.stale) { ready = false; begin(); } throw new Refuse(502, 'That could not be saved. Try again in a moment.'); }
      state = next; return out;
    });
    line = run.catch(() => { }); return run;
  }
  const listed = (id, name) => { const n = String(name).toLowerCase(), all = badges(); for (const k of Object.keys(all)) if (k === id || k.toLowerCase() === n) return all[k]; return ''; };
  // The first login under the owner's name fixes the account, so nobody can become the owner by taking over an old name.
  const isOwner = (id, name) => state.owner ? id === state.owner : listed(id, name) === 'owner';
  function rank(id, name) {
    if (isOwner(id, name)) return OWNER;
    const p = Object.hasOwn(state.people, id) && state.people[id].rank, key = p || (listed(id, name) === 'vip' ? 'vip' : '');
    return key && Object.hasOwn(state.ranks, key) ? { id: key, ...state.ranks[key] } : null;
  }
  const title = t => { t = String(t ?? '').trim(); if (!TITLE.test(t)) throw new Refuse(400, 'A name has 1 to 20 letters or numbers.'); return t; };
  const fresh = (vip, s) => { for (;;) { const id = (vip ? 'vip_' : '') + 'c_' + crypto.randomBytes(4).toString('hex'); if (![...s.capes, ...s.emotes].some(x => x.id === id)) return id; } };

  const doing = {
    state: () => ({ saves: store.saves && ready, ranks: Object.entries(state.ranks).map(([id, r]) => ({ id, ...r })), people: Object.entries(state.people).map(([id, p]) => ({ id, ...p })), capes: state.capes, emotes: state.emotes }),
    give: async b => {
      if (!NAME.test(b.name)) throw new Refuse(400, 'Type a Minecraft name. It has only letters, numbers and _.');
      if (b.rank !== '' && !Object.hasOwn(state.ranks, String(b.rank))) throw new Refuse(400, 'That rank is gone.');
      const old = Object.entries(state.people).find(([, p]) => p.name.toLowerCase() === b.name.toLowerCase());
      let id = old && b.rank === '' ? old[0] : '', name = old ? old[1].name : b.name;
      if (!id) {
        const r = await fetch(lookup + b.name, { signal: AbortSignal.timeout(8000) }).catch(() => null);
        if (r && (r.status === 404 || r.status === 204)) throw new Refuse(400, 'Nobody is called ' + b.name + '.');
        if (!r || r.status !== 200) throw new Refuse(502, 'Mojang is not answering. Try again in a minute.');
        const o = await r.json(); id = String(o.id).toLowerCase().replace(/-/g, ''); name = o.name; if (!UUID.test(id) || !NAME.test(name)) throw new Refuse(502, 'Mojang gave an odd answer.');
      }
      if (isOwner(id, name)) throw new Refuse(400, 'You are the owner. That is the highest rank there is.');
      if (b.rank !== '' && !Object.hasOwn(state.people, id) && Object.keys(state.people).length >= 2000) throw new Refuse(400, 'That is the most people a server can have ranks for.');
      return change(s => { if (b.rank === '') delete s.people[id]; else { if (!Object.hasOwn(s.ranks, b.rank)) throw new Refuse(400, 'That rank is gone.'); s.people[id] = { name, rank: b.rank }; } return { name }; });
    },
    rank: b => {
      const name = title(b.name); if (name.length > 12) throw new Refuse(400, 'A rank name has up to 12 letters.');
      if (!/^[0-9A-Fa-f]{6}$/.test(b.color) || typeof b.vip !== 'boolean') throw new Refuse(400, 'Pick a color.');
      if (name.toLowerCase() === 'owner') throw new Refuse(400, 'There is only one owner.');
      return change(s => {
        if (b.id && !Object.hasOwn(s.ranks, String(b.id))) throw new Refuse(400, 'That rank is gone.');
        if (Object.entries(s.ranks).some(([k, r]) => k !== b.id && r.name.toLowerCase() === name.toLowerCase())) throw new Refuse(400, 'There already is a rank called ' + name + '.');
        if (!b.id && Object.keys(s.ranks).length >= 30) throw new Refuse(400, 'You have 30 ranks. Delete one first.');
        const id = b.id || 'r' + crypto.randomBytes(4).toString('hex'); s.ranks[id] = { name, color: b.color.toUpperCase(), vip: b.vip }; return { id };
      });
    },
    dropRank: b => change(s => { if (!Object.hasOwn(s.ranks, String(b.id))) throw new Refuse(400, 'That rank is gone.'); delete s.ranks[b.id]; for (const k of Object.keys(s.people)) if (s.people[k].rank === b.id) delete s.people[k]; return {}; }),
    cape: b => {
      const name = title(b.name), png = typeof b.png === 'string' ? Buffer.from(b.png, 'base64') : Buffer.alloc(0), n = b.frames;
      // One picture of 80 by 128 dots for each frame, ten in a row.
      if (!Number.isInteger(n) || n < 1 || n > 20 || png.length < 60 || png.length > 2500000 || png.readUInt32BE(0) !== 0x89504E47 || png.toString('latin1', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== 80 * Math.min(n, 10) || png.readUInt32BE(20) !== 128 * Math.ceil(n / 10)) throw new Refuse(400, 'That is not a cape picture.');
      return change(async s => {
        if (s.capes.length >= 100) throw new Refuse(400, 'You have 100 capes. Delete one first.');
        const id = fresh(b.vip === true, s);
        try { await store.write(id + '.png', png); } catch (e) { console.error('Saving:', e.message); throw new Refuse(502, 'That could not be saved. Try again in a moment.'); }
        pictures.set(id, png); s.capes.push({ id, name, frames: n, hash: sha(png).slice(0, 16) }); return { id };
      });
    },
    emote: b => {
      const name = title(b.name), d = b.data;
      if (!plain(d) || !(d.speed >= .1 && d.speed <= 3) || !EFFECTS.includes(d.effect) || !Array.isArray(d.poses) || d.poses.length < 1 || d.poses.length > 24 || !d.poses.every(p => Array.isArray(p) && p.length === 22 && p.every(x => Number.isFinite(x) && Math.abs(x) <= 1080))) throw new Refuse(400, 'That is not an emote.');
      const data = { speed: Math.round(d.speed * 100) / 100, effect: d.effect, poses: d.poses.map(p => p.map(x => Math.round(x * 10) / 10)) };
      return change(s => {
        const old = b.id && s.emotes.find(e => e.id === b.id); if (b.id && !old) throw new Refuse(400, 'That emote is gone.');
        if (old) { old.name = name; old.data = data; return { id: old.id }; }
        if (s.emotes.length >= 60) throw new Refuse(400, 'You have 60 emotes. Delete one first.');
        const id = fresh(b.vip === true, s); s.emotes.push({ id, name, data }); return { id };
      });
    },
    remove: b => change(s => { const n = s.capes.length + s.emotes.length; s.capes = s.capes.filter(x => x.id !== b.id); s.emotes = s.emotes.filter(x => x.id !== b.id); if (n === s.capes.length + s.emotes.length) throw new Refuse(400, 'That one is already gone.'); return {}; }),
    // Every launcher that was ever connected has to connect again.
    lock: () => change(s => { s.keys = []; return {}; }),
  };
  return {
    Refuse, rank, isOwner, version: () => state.v,
    login: (id, name) => { if (!state.owner && ready && store.saves && listed(id, name) === 'owner') change(s => { if (!s.owner) s.owner = id; }).catch(() => { }); },
    pair: (id, name, key) => { if (!isOwner(id, name)) throw new Refuse(403, 'Only the owner can do this.'); if (!HASH.test(key)) throw new Refuse(400, 'Bad request'); if (state.owner === id && state.keys.includes(key)) return {}; return change(s => { s.owner ||= id; s.keys = [key, ...s.keys.filter(k => k !== key)].slice(0, 5); return {}; }); },
    knows: secret => { if (typeof secret !== 'string' || !HASH.test(secret)) return false; const h = Buffer.from(sha(secret)); let ok = false; for (const k of state.keys) if (crypto.timingSafeEqual(Buffer.from(k), h)) ok = true; return ok; },
    run: b => { if (!Object.hasOwn(doing, String(b.do))) throw new Refuse(400, 'Bad request'); return doing[b.do](b); },
    // Words for things the owner made only work while they exist.
    exists: (kind, word) => !/^(vip_)?c_/.test(word) || MADE.test(word) && state[kind].some(x => x.id === word),
    list: () => ({ v: state.v, capes: state.capes, emotes: state.emotes }),
    picture: async id => {
      if (!MADE.test(id) || !state.capes.some(c => c.id === id)) throw new Refuse(404, 'Not found');
      if (pictures.has(id)) return pictures.get(id);
      if (!opening.has(id)) opening.set(id, store.read(id + '.png').then(b => { if (b) pictures.set(id, b); return b; }).finally(() => opening.delete(id)));
      const b = await opening.get(id); if (!b) throw new Refuse(404, 'Not found'); return b;
    },
  };
};
