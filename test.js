// node test.js : runs the server against a pretend Mojang and checks the rules.
const http = require('http'), { spawn } = require('child_process'), crypto = require('crypto'), assert = require('assert');
const ids = { Ann: 'a'.repeat(32), Bob: 'b'.repeat(32), Vera: 'd'.repeat(32) }, joined = new Set();
const mojang = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), n = u.searchParams.get('username'); if (joined.has(n + u.searchParams.get('serverId'))) r.end(JSON.stringify({ id: ids[n], name: n })); else { r.statusCode = 204; r.end(); } });
mojang.listen(18901, async () => {
  const list = require('path').join(require('os').tmpdir(), 'blockyard-badges-' + process.pid + '.json'); require('fs').writeFileSync(list, '{"vera":"vip"}');
  const s = spawn(process.execPath, [__dirname + '/server.js'], { env: { ...process.env, PORT: 18902, BADGES: list, SESSION_HOST: 'http://127.0.0.1:18901' }, stdio: 'inherit' });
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
    assert.deepEqual((await post('/v1/vip', { id: ids.Vera, name: 'Vera' }))[1], { vip: true }); assert.deepEqual((await post('/v1/vip', { id: ids.Bob, name: 'Bob' }))[1], { vip: false }); assert.equal((await post('/v1/vip', { id: 'x' }))[0], 400);
    const [, v] = await login('Vera'); assert.equal((await sync(v.token, { cape: 'vip_crown', emote: 'vip_throne' }))[1].badge, 'vip');
    [, r] = await sync(b.token, { cape: 'vip_crown', emote: 'vip_throne', near: [ids.Vera] }); assert.equal(r.badge, ''); assert.equal(r.players[ids.Vera].cape, 'vip_crown'); assert.equal(r.players[ids.Vera].emote, 'vip_throne'); assert.equal(r.players[ids.Vera].badge, 'vip');
    [, r] = await sync(a.token, { near: [ids.Bob] }); assert.equal(r.players[ids.Bob].cape + r.players[ids.Bob].emote, '', 'VIP things only on VIPs');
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
  } catch (e) { console.error('FAIL', e.message); }
  s.kill(); mojang.close(); require('fs').unlinkSync(list); process.exit(code);
});
