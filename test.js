// node test.js : runs the server against a pretend Mojang and checks the rules.
const http = require('http'), { spawn } = require('child_process'), crypto = require('crypto'), assert = require('assert');
const ids = { Ann: 'a'.repeat(32), Bob: 'b'.repeat(32) }, joined = new Set();
const mojang = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), n = u.searchParams.get('username'); if (joined.has(n + u.searchParams.get('serverId'))) r.end(JSON.stringify({ id: ids[n], name: n })); else { r.statusCode = 204; r.end(); } });
mojang.listen(18901, async () => {
  const s = spawn(process.execPath, [__dirname + '/server.js'], { env: { ...process.env, PORT: 18902, SESSION_HOST: 'http://127.0.0.1:18901' }, stdio: 'inherit' });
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
    const crowd = []; for (let i = 0; i < 20; i++) { const n = 'P' + i; ids[n] = String(i).padStart(32, '0'); crowd.push((await login(n))[1].token); }
    for (let k = 0; k < 25; k++) for (const s of await Promise.all(crowd.map(t => sync(t, {})))) assert.equal(s[0], 200, 'many players on one address');
    let greedy; for (let i = 0; i < 130; i++) greedy = (await sync(a.token, {}))[0]; assert.equal(greedy, 429, 'one player cannot flood'); assert.equal((await sync(b.token, {}))[0], 200);
    let last; for (let i = 0; i < 70; i++) last = (await post('/v1/challenge', {}))[0]; assert.equal(last, 429, 'rate limit');
    console.log('all server checks passed'); code = 0;
  } catch (e) { console.error('FAIL', e.message); }
  s.kill(); mojang.close(); process.exit(code);
});
