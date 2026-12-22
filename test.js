// node test.js : runs the server against a pretend Mojang and checks the rules.
const http = require('http'), { spawn } = require('child_process'), crypto = require('crypto'), assert = require('assert');
const ids = { Ann: 'a'.repeat(32), Bob: 'b'.repeat(32), Vera: 'd'.repeat(32) }, joined = new Set();
const mojang = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'); if (u.pathname.startsWith('/lookup/')) { const k = Object.keys(ids).find(k => k.toLowerCase() === u.pathname.slice(8).toLowerCase()); r.statusCode = k ? 200 : 404; return r.end(JSON.stringify({ id: ids[k], name: k })); } const n = u.searchParams.get('username'); if (joined.has(n + u.searchParams.get('serverId'))) r.end(JSON.stringify({ id: ids[n], name: n })); else { r.statusCode = 204; r.end(); } });
mojang.listen(18901, async () => {
  const list = require('path').join(require('os').tmpdir(), 'blockyard-badges-' + process.pid + '.json'), data2 = list + '.d', png = (w, h) => { const b = Buffer.alloc(100); b.writeUInt32BE(0x89504E47, 0); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b.toString('base64'); }; require('fs').writeFileSync(list, '{"vera":"vip","ann":"owner"}');
  const s = spawn(process.execPath, [__dirname + '/server.js'], { env: { ...process.env, PORT: 18902, BADGES: list, DATA: data2, LOOKUP_HOST: 'http://127.0.0.1:18901/lookup/', SESSION_HOST: 'http://127.0.0.1:18901' }, stdio: 'inherit' });
  const post = async (p, b, raw) => { const r = await fetch('http://127.0.0.1:18902' + p, { method: 'POST', body: raw ?? JSON.stringify(b) }); return [r.status, await r.json()]; };
  const sha = c => crypto.createHash('sha1').update('blockyard-online:' + c).digest('hex');
  const login = async (n, honest = true) => { const [, c] = await post('/v1/challenge', {}); if (honest) joined.add(n + sha(c.challenge)); return [...await post('/v1/login', { name: n, challenge: c.challenge }), c.challenge]; };
  let code = 1;
  try {
    for (let i = 0; i < 40; i++) { try { await fetch('http://127.0.0.1:18902/health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
    const [ok, a, used] = await login('Ann'); assert.equal(ok, 200); const [, b] = await login('Bob');
    assert.equal((await login('Bob', false))[0], 403, 'impostor refused');
    assert.equal((await post('/v1/login', { name: 'Ann', challenge: used }))[0], 400, 'challenge works once');
    assert.equal((await post('/v1/sync', { token: 'nope', cape: '', emote: '', near: [] }))[0], 401);
    const sync = (t, o) => post('/v1/sync', { token: t, cape: '', emote: '', age: 0, near: [], ...o });
    await sync(a.token, { cape: 'aurora', emote: 'floss', age: 500 });
    let [, r] = await sync(b.token, { near: [ids.Ann, ids.Bob, 'c'.repeat(32), 'junk', 5] });
    assert.deepEqual(Object.keys(r.players), [ids.Ann]); assert.equal(r.players[ids.Ann].cape, 'aurora'); assert(r.players[ids.Ann].age >= 500 && r.players[ids.Ann].age < 3000);
    await sync(a.token, { cape: 'aurora' }); [, r] = await sync(b.token, { near: [ids.Ann] }); assert.equal(r.players[ids.Ann].emote, '', 'emote stops');
    assert.equal((await sync(a.token, { cape: '../x' }))[0], 400); assert.equal((await sync(a.token, { near: Array(251).fill('') }))[0], 400);
    assert.equal((await post('/v1/sync', 0, '{bad'))[0], 400); assert.equal((await post('/__proto__', {}))[0], 404); assert.equal((await post('/v1/sync', 0, 'null'))[0], 400);
    assert.deepEqual((await post('/v1/vip', { id: ids.Vera, name: 'Vera' }))[1], { vip: true, rank: { name: 'VIP', color: 'FFC83D' }, owner: false }); assert.deepEqual((await post('/v1/vip', { id: ids.Bob, name: 'Bob' }))[1], { vip: false, rank: null, owner: false }); assert.equal((await post('/v1/vip', { id: 'x' }))[0], 400);
    const [, v] = await login('Vera'); assert.equal((await sync(v.token, { cape: 'vip_crown', emote: 'vip_throne' }))[1].badge, 'vip');
    [, r] = await sync(b.token, { cape: 'vip_crown', emote: 'vip_throne', near: [ids.Vera] }); assert.equal(r.badge, ''); assert.equal(r.players[ids.Vera].cape, 'vip_crown'); assert.equal(r.players[ids.Vera].emote, 'vip_throne'); assert.equal(r.players[ids.Vera].badge, 'vip');
    [, r] = await sync(a.token, { near: [ids.Bob] }); assert.equal(r.players[ids.Bob].cape + r.players[ids.Bob].emote, '', 'VIP things only on VIPs');
    // ---------- the owner ----------
    const secret = 'e'.repeat(64), hash = crypto.createHash('sha256').update(secret).digest('hex');
    const admin = async (o, k = secret) => { const r = await fetch('http://127.0.0.1:18902/v1/admin', { method: 'POST', headers: { 'x-blockyard-key': k }, body: JSON.stringify(o) }); return [r.status, await r.json()]; };
    const get = async p => { const r = await fetch('http://127.0.0.1:18902' + p); return [r.status, r.headers.get('content-type') === 'image/png' ? Buffer.from(await r.arrayBuffer()) : await r.json()]; };
    assert.equal((await admin({ do: 'state' }))[0], 403, 'nobody gets in before the owner connects');
    assert.equal((await post('/v1/pair', { token: b.token, key: hash }))[0], 403, 'a normal player cannot connect a launcher'); assert.equal((await post('/v1/pair', { token: v.token, key: hash }))[0], 403, 'nor a VIP');
    assert.equal((await post('/v1/pair', { token: 'nope', key: hash }))[0], 401); assert.equal((await admin({ do: 'give', name: 'Bob', rank: 'admin' }))[0], 403);
    assert.equal((await post('/v1/pair', { token: a.token, key: hash }))[0], 200); assert.equal((await admin({ do: 'state' }))[0], 200);
    for (const k of ['', 'x', hash, 'f'.repeat(64)]) assert.equal((await admin({ do: 'state' }, k))[0], 403, 'wrong key');
    [, r] = await sync(a.token, {}); assert.equal(r.owner, true); assert.equal(r.rank.name, 'Owner'); assert.equal(r.badge, 'vip'); [, r] = await sync(b.token, { near: [ids.Ann] }); assert.equal(r.owner, false); assert.equal(r.rank, null); assert.equal(r.players[ids.Ann].rank.name, 'Owner', 'others see the owner');
    assert.deepEqual((await admin({ do: 'give', name: 'bob', rank: 'admin' }))[1], { name: 'Bob' }); await sync(b.token, { cape: 'vip_crown' }); [, r] = await sync(a.token, { near: [ids.Bob] }); assert.equal(r.players[ids.Bob].rank.name, 'Admin'); assert.equal(r.players[ids.Bob].cape, 'vip_crown', 'a rank unlocks VIP things');
    assert.equal((await post('/v1/pair', { token: b.token, key: hash }))[0], 403, 'an admin is not the owner');
    assert.equal((await admin({ do: 'give', name: 'Bob', rank: 'king' }))[0], 400); assert.equal((await admin({ do: 'give', name: 'Bob', rank: '__proto__' }))[0], 400); assert.equal((await admin({ do: 'give', name: 'Nobody1', rank: 'vip' }))[0], 400); assert.equal((await admin({ do: 'give', name: 'Ann', rank: 'vip' }))[0], 400, 'the owner stays owner'); assert.equal((await admin({ do: 'give', name: '../x', rank: 'vip' }))[0], 400);
    const [made1, king] = await admin({ do: 'rank', name: 'King', color: 'abcdef', vip: false }); assert.equal(made1, 200); await admin({ do: 'give', name: 'Bob', rank: king.id }); [, r] = await sync(a.token, { near: [ids.Bob] }); assert.deepEqual(r.players[ids.Bob].rank, { name: 'King', color: 'ABCDEF' }); assert.equal(r.players[ids.Bob].cape, '', 'this rank has no VIP things');
    for (const o of [{ name: 'king', color: '000000', vip: false }, { name: 'Owner', color: '000000', vip: false }, { name: 'A', color: 'red', vip: false }, { name: '<b>', color: '000000', vip: false }, { name: 'waytoolongname', color: '000000', vip: false }]) assert.equal((await admin({ do: 'rank', ...o }))[0], 400, JSON.stringify(o));
    await admin({ do: 'dropRank', id: king.id }); [, r] = await sync(a.token, { near: [ids.Bob] }); assert.equal(r.players[ids.Bob].rank, null, 'without the rank he is a normal player');
    const [, cape] = await admin({ do: 'cape', name: 'My cape', vip: false, frames: 12, png: png(800, 256) }); assert.match(cape.id, /^c_/); const [, gold] = await admin({ do: 'cape', name: 'Gold', vip: true, frames: 1, png: png(80, 128) }); assert.match(gold.id, /^vip_c_/);
    for (const o of [{ frames: 21, png: png(800, 256) }, { frames: 2, png: png(80, 128) }, { frames: 1, png: 'hello' }, { frames: 1, png: png(9000, 9000) }]) assert.equal((await admin({ do: 'cape', name: 'Bad', ...o }))[0], 400);
    assert.equal((await get('/v1/cape/' + cape.id + '.png'))[1].length, 100); assert.equal((await get('/v1/cape/c_00000000.png'))[0], 404); assert.equal((await get('/v1/cape/state.png'))[0], 404);
    const data = { speed: .5, effect: 'notes', poses: [Array(22).fill(0), Array(22).fill(45.04)] }; const [, em] = await admin({ do: 'emote', name: 'Wiggle', vip: false, data }); assert.match(em.id, /^c_/);
    for (const o of [{ speed: 0 }, { effect: 'bomb' }, { poses: [] }, { poses: [[1]] }, { poses: [Array(22).fill('x')] }, { poses: Array(25).fill(Array(22).fill(0)) }]) assert.equal((await admin({ do: 'emote', name: 'Bad', data: { ...data, ...o } }))[0], 400, JSON.stringify(o));
    await admin({ do: 'emote', id: em.id, name: 'Wobble', data }); let [, l] = await get('/v1/made'); assert.equal(l.emotes.length, 1); assert.equal(l.emotes[0].name, 'Wobble'); assert.equal(l.capes.length, 2); assert(!JSON.stringify(l).includes(hash), 'no secrets in the public list');
    await sync(b.token, { cape: cape.id, emote: em.id }); [, r] = await sync(a.token, { near: [ids.Bob] }); assert.equal(r.players[ids.Bob].cape, cape.id, 'everyone can wear it'); assert.equal(r.players[ids.Bob].emote, em.id); assert.equal(r.made, l.v);
    await sync(b.token, { cape: gold.id }); [, r] = await sync(a.token, { near: [ids.Bob] }); assert.equal(r.players[ids.Bob].cape, '', 'but not the VIP one'); await sync(b.token, { cape: 'c_12345678' }); [, r] = await sync(a.token, { near: [ids.Bob] }); assert.equal(r.players[ids.Bob].cape, '', 'made up ids do nothing');
    await admin({ do: 'remove', id: cape.id }); assert.equal((await get('/v1/cape/' + cape.id + '.png'))[0], 404); assert.equal((await admin({ do: 'remove', id: cape.id }))[0], 400); assert.equal((await admin({ do: 'constructor' }))[0], 400);
    await admin({ do: 'give', name: 'Bob', rank: 'mod' }); const kept = JSON.parse(require('fs').readFileSync(data2 + '/state.json')); assert.equal(kept.owner, ids.Ann); assert.equal(kept.people[ids.Bob].rank, 'mod'); assert(!JSON.stringify(kept).includes(secret));
    await admin({ do: 'give', name: 'Bob', rank: '' }); await admin({ do: 'lock' }); assert.equal((await admin({ do: 'state' }))[0], 403, 'locked out');
    const pal = (t, o) => post('/v1/friends', { token: t, friends: [], invite: [], code: '', ...o });
    assert.equal((await pal('nope'))[0], 401);
    await pal(a.token, { friends: [ids.Bob], invite: [ids.Bob], code: 'K7QM-3XPD' });
    assert.deepEqual((await pal(b.token))[1].friends, {}, 'not without adding back');
    assert.deepEqual((await pal(b.token, { friends: ['c'.repeat(32)] }))[1].friends, {}, 'an invite does not show to someone who has not added you');
    assert.deepEqual((await pal(b.token, { friends: [ids.Ann] }))[1].friends, { [ids.Ann]: { name: 'Ann', invite: 'K7QM-3XPD' } });
    await pal(a.token, { friends: [ids.Bob], code: 'K7QM-3XPD' }); assert.equal((await pal(b.token, { friends: [ids.Ann] }))[1].friends[ids.Ann].invite, '', 'a code goes only to who it is for');
    await pal(a.token, { friends: [ids.Bob], invite: [ids.Bob], code: 'server:play.example.net:25565' }); assert.equal((await pal(b.token, { friends: [ids.Ann] }))[1].friends[ids.Ann].invite, 'server:play.example.net:25565');
    for (const o of [{ code: 'a b c d e f g h' }, { code: 'server:x --arg y' }, { code: 5 }, { friends: ['x'] }, { friends: Array(51).fill(ids.Bob) }, { invite: 'no' }]) assert.equal((await pal(a.token, o))[0], 400, JSON.stringify(o));
    await pal(a.token, { bye: true }); assert.deepEqual((await pal(b.token, { friends: [ids.Ann] }))[1].friends, {}, 'leaving hides you');
    const crowd = []; for (let i = 0; i < 20; i++) { const n = 'P' + i; ids[n] = String(i).padStart(32, '0'); crowd.push((await login(n))[1].token); }
    for (let k = 0; k < 25; k++) for (const s of await Promise.all(crowd.map(t => sync(t, {})))) assert.equal(s[0], 200, 'many players on one address');
    let greedy; for (let i = 0; i < 130; i++) greedy = (await sync(a.token, {}))[0]; assert.equal(greedy, 429, 'one player cannot flood'); assert.equal((await sync(b.token, {}))[0], 200);
    let last; for (let i = 0; i < 70; i++) last = (await post('/v1/challenge', {}))[0]; assert.equal(last, 429, 'rate limit');
    console.log('all server checks passed'); code = 0;
  } catch (e) { console.error('FAIL', e.stack); }
  s.kill(); mojang.close(); require('fs').unlinkSync(list); require('fs').rmSync(data2, { recursive: true, force: true }); process.exit(code);
});
