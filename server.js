// Blockyard Online: tells players which cape and emote other Blockyard players are using.
// No dependencies and no database. Everything is in memory and players re-announce themselves, so restarts are harmless.
// Start: node server.js      Settings (environment): PORT, TRUST_PROXY=1 when behind a host's proxy, IP_HEADER if that
// host puts the visitor's address in its own header, SESSION_HOST for tests.
'use strict';
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const PORT = +process.env.PORT || 8787, SESSION = process.env.SESSION_HOST || 'https://sessionserver.mojang.com';
const NAME = /^\w{1,16}$/, UUID = /^[0-9a-f]{32}$/, WORD = /^[a-z0-9_]{0,24}$/;
// An invite is a Horizon invite code or the address of the server the friend is on.
const INVITE = /^([A-Za-z0-9-]{8,400}|server:[A-Za-z0-9.-]{1,253}(:\d{1,5})?)$/;
const ids = l => Array.isArray(l) && l.length <= 50 && l.every(x => typeof x === 'string' && UUID.test(x));
const MINUTE = 60000, ONLINE = 45000, LOGIN = 12 * 60 * MINUTE;
const challenges = new Map(), logins = new Map(), players = new Map(), pals = new Map(), hits = new Map();

// badges.json: { "PlayerName": "vip" }, or a uuid without dashes in place of the name. Give these out for free: Mojang does not allow selling capes or mod features.
let badges = {};
const badgeFile = process.env.BADGES || path.join(__dirname, 'badges.json');
function loadBadges() { try { badges = JSON.parse(fs.readFileSync(badgeFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error('badges.json:', e.message); } }
loadBadges();
const badge = (id, name) => { const n = String(name).toLowerCase(); for (const k of Object.keys(badges)) if (k === id || k.toLowerCase() === n) return badges[k] === 'vip' ? 'vip' : ''; return ''; };
// Everything for VIPs has a name that starts with vip_.
const allowed = (word, b) => word.startsWith('vip_') && b !== 'vip' ? '' : word;

class Refuse extends Error { constructor(code, text) { super(text); this.code = code; } }
const random = n => crypto.randomBytes(n).toString('hex');
// The id players join with is derived from our challenge, so it can never match a real Minecraft server's id.
const joinId = c => crypto.createHash('sha1').update('blockyard-online:' + c).digest('hex');

function limit(ip, kind, max) {
  const key = kind + ip, now = Date.now(); let h = hits.get(key);
  if (!h || now > h.until) hits.set(key, h = { n: 0, until: now + MINUTE });
  if (++h.n > max) throw new Refuse(429, 'Too many requests. Wait a minute.');
}
function known(b, ip) {
  const me = typeof b.token === 'string' && logins.get(b.token);
  if (!me || me.until < Date.now()) { limit(ip, 'bad', 60); throw new Refuse(401, 'Log in again'); }
  return me;
}
const routes = {
  '/v1/challenge': () => { if (challenges.size > 20000) throw new Refuse(503, 'Busy'); const challenge = random(16); challenges.set(challenge, Date.now() + MINUTE); return { challenge }; },
  '/v1/login': async b => {
    if (!NAME.test(b.name) || !challenges.has(b.challenge) || challenges.get(b.challenge) < Date.now()) throw new Refuse(400, 'Bad login');
    challenges.delete(b.challenge);
    const res = await fetch(`${SESSION}/session/minecraft/hasJoined?username=${b.name}&serverId=${joinId(b.challenge)}`, { signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 && res.status !== 204) { console.error('Mojang answered', res.status); throw new Refuse(502, 'Mojang answered ' + res.status); }
    if (res.status === 204) throw new Refuse(403, 'Mojang did not confirm this player');
    const who = await res.json(), id = String(who.id).toLowerCase();
    if (!UUID.test(id)) throw new Refuse(502, 'Unexpected answer from Mojang');
    const token = random(24); logins.set(token, { id, name: NAME.test(who.name) ? who.name : b.name, until: Date.now() + LOGIN });
    return { token };
  },
  '/v1/sync': (b, ip) => {
    const me = known(b, ip), now = Date.now();
    limit(me.id, 'sync', 120); // per player, because a whole household or host can share one address
    if (!WORD.test(b.cape) || !WORD.test(b.emote) || !Array.isArray(b.near) || b.near.length > 250) throw new Refuse(400, 'Bad request');
    const age = Math.min(MINUTE * 10, Math.max(0, +b.age || 0));
    const mine = badge(me.id, me.name);
    players.set(me.id, { name: me.name, cape: allowed(b.cape, mine), emote: allowed(b.emote, mine), start: now - age, seen: now });
    const out = {};
    for (const id of b.near) {
      const p = typeof id === 'string' && UUID.test(id) && id !== me.id && players.get(id);
      if (p && now - p.seen < ONLINE) out[id] = { cape: p.cape, emote: p.emote, age: now - p.start, badge: badge(id, p.name) };
    }
    return { badge: mine, players: out };
  },
  // The launcher asks this to know which capes to lock. A badge is public: everyone sees it in the player list.
  '/v1/vip': b => { if (!UUID.test(b.id) || !NAME.test(b.name)) throw new Refuse(400, 'Bad request'); return { vip: badge(b.id, b.name) === 'vip' }; },
  // Friends only see each other when both have added each other, and an invite only reaches the friends it names.
  // Everyone sends all of this again every few seconds, so an invite always carries the newest code and ends with its sender.
  '/v1/friends': (b, ip) => {
    const me = known(b, ip), now = Date.now();
    limit(me.id, 'friends', 60);
    if (!ids(b.friends) || !ids(b.invite) || typeof b.code !== 'string' || b.code !== '' && !INVITE.test(b.code)) throw new Refuse(400, 'Bad request');
    if (b.bye === true) { pals.delete(me.id); return { friends: {} }; }
    pals.set(me.id, { name: me.name, friends: new Set(b.friends), invite: new Set(b.invite), code: b.code, seen: now });
    const out = {};
    for (const id of b.friends) {
      const p = id !== me.id && pals.get(id);
      if (p && now - p.seen < ONLINE && p.friends.has(me.id)) out[id] = { name: p.name, invite: p.invite.has(me.id) ? p.code : '' };
    }
    return { friends: out };
  },
};
function body(req) {
  return new Promise((ok, no) => {
    let s = '', n = 0;
    req.on('data', d => { if ((n += d.length) > 16384) { no(new Refuse(413, 'Too big')); req.destroy(); } else s += d; });
    req.on('end', () => { try { const o = JSON.parse(s || '{}'); if (!o || typeof o !== 'object') throw 0; ok(o); } catch { no(new Refuse(400, 'Not JSON')); } });
    req.on('error', no);
  });
}
const server = http.createServer(async (req, res) => {
  const send = (code, o) => { if (!res.headersSent) { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); } };
  try {
    const own = process.env.IP_HEADER && req.headers[process.env.IP_HEADER];
    const ip = own ? String(own) : process.env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress : req.socket.remoteAddress;
    if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) { const now = Date.now(); let n = 0; for (const p of players.values()) if (now - p.seen < ONLINE) n++; return send(200, { name: 'Blockyard Online', online: n }); }
    const route = Object.hasOwn(routes, req.url) && routes[req.url];
    if (req.method !== 'POST' || !route) throw new Refuse(404, 'Not found');
    if (req.url !== '/v1/sync' && req.url !== '/v1/friends') limit(ip, 'login', 60);
    send(200, await route(await body(req), ip));
  } catch (e) {
    if (!(e instanceof Refuse)) console.error(req.url, e.message);
    send(e instanceof Refuse ? e.code : 502, { error: e instanceof Refuse ? e.message : 'Something went wrong' });
  }
});
server.requestTimeout = 15000;
setInterval(() => {
  const now = Date.now();
  for (const [k, t] of challenges) if (t < now) challenges.delete(k);
  for (const [k, l] of logins) if (l.until < now) logins.delete(k);
  for (const [k, p] of players) if (now - p.seen > ONLINE) players.delete(k);
  for (const [k, p] of pals) if (now - p.seen > ONLINE) pals.delete(k);
  for (const [k, h] of hits) if (h.until < now) hits.delete(k);
  loadBadges();
}, MINUTE).unref();
server.listen(PORT, () => console.log('Blockyard Online is running on port ' + PORT));
