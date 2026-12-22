// node test-github.js : checks that made.js keeps things in a GitHub repository, against a pretend GitHub.
const http = require('http'), assert = require('assert'), crypto = require('crypto');
let files = new Map(), branches = { main: 'm1' }, down = false, tokens = [], n = 0;
const git = http.createServer(async (q, r) => {
  let b = ''; for await (const d of q) b += d; const u = new URL(q.url, 'http://x'), j = (c, o) => { r.statusCode = c; r.end(JSON.stringify(o)); };
  if (down) return j(500, {}); tokens.push(q.headers.authorization); const p = u.pathname.replace('/repos/me/server', '');
  if (q.method !== 'GET' && q.headers.authorization !== 'Bearer good') return j(403, {});
  if (p === '') return j(200, { default_branch: 'main' });
  if (p.startsWith('/git/ref/heads/')) { const s = branches[p.slice(15)]; return s ? j(200, { object: { sha: s } }) : j(404, {}); }
  if (p === '/git/refs') { const o = JSON.parse(b); assert.equal(o.ref, 'refs/heads/data'); branches.data = o.sha; return j(201, {}); }
  const name = p.replace('/contents/', ''), f = files.get(name);
  if (q.method === 'GET') { assert.equal(u.searchParams.get('ref'), 'data'); if (!f) return j(404, {}); if (/raw/.test(q.headers.accept)) return r.end(f.b); return j(200, f.b.length > 1e6 ? { sha: f.sha, content: '', encoding: 'none' } : { sha: f.sha, content: f.b.toString('base64').replace(/(.{60})/g, '$1\n'), encoding: 'base64' }); }
  const o = JSON.parse(b); assert.equal(o.branch, 'data'); if (!branches.data) return j(404, {}); if (f ? o.sha !== f.sha : o.sha) return j(f && !o.sha ? 422 : 409, {});
  const sha = 's' + ++n; files.set(name, { b: Buffer.from(o.content, 'base64'), sha }); j(f ? 200 : 201, { content: { sha } });
});
git.listen(18911, async () => {
  let code = 1; const wait = ms => new Promise(r => setTimeout(r, ms)), id = 'a'.repeat(32), quiet = console.error; console.error = () => { };
  const start = async (extra = {}) => { const m = require('./made.js')({ RENDER_GIT_REPO_SLUG: 'me/server', GITHUB_TOKEN: 'good', GITHUB_API: 'http://127.0.0.1:18911', RETRY: 100, ...extra }, () => ({ Ann: 'owner' })); await wait(200); return m; };
  try {
    let m = await start(); m.login(id, 'Ann'); await wait(200); assert(files.has('state.json'), 'the owner is remembered');
    await m.run({ do: 'rank', name: 'King', color: 'ABCDEF', vip: false });
    const png = Buffer.alloc(1500000, 7); png.writeUInt32BE(0x89504E47, 0); png.write('IHDR', 12); png.writeUInt32BE(80, 16); png.writeUInt32BE(128, 20);
    const c = await m.run({ do: 'cape', name: 'Big', vip: false, frames: 1, png: png.toString('base64') });
    m = await start(); assert.equal(m.list().capes.length, 1, 'still there after a restart'); assert(m.isOwner(id, 'NewName') && !m.isOwner('b'.repeat(32), 'Ann'), 'the account is the owner, not the name');
    assert.equal(crypto.createHash('md5').update(await m.picture(c.id)).digest('hex'), crypto.createHash('md5').update(png).digest('hex'), 'a picture over 1 MB comes back whole');
    // GitHub is out of reach while starting: nothing may be written over what is there.
    down = true; m = await start(); await assert.rejects(m.run({ do: 'rank', name: 'Oops', color: 'ABCDEF', vip: false }), { code: 503 }); down = false; await wait(400); assert.equal(m.list().capes.length, 1, 'it catches up by itself');
    down = true; await assert.rejects(m.run({ do: 'rank', name: 'Oops', color: 'ABCDEF', vip: false }), { code: 502 }); down = false; assert(!m.run({ do: 'state' }).ranks?.some(r => r.name === 'Oops')); 
    const other = await start(); await other.run({ do: 'rank', name: 'Second', color: 'ABCDEF', vip: false }); await assert.rejects(m.run({ do: 'rank', name: 'Late', color: 'ABCDEF', vip: false }), { code: 502 }); await wait(300); await m.run({ do: 'rank', name: 'Late', color: 'ABCDEF', vip: false });
    assert.deepEqual((await m.run({ do: 'state' })).ranks.slice(-3).map(r => r.name), ['King', 'Second', 'Late'], 'two servers at once lose nothing');
    m = await start({ GITHUB_TOKEN: '' }); assert.equal(m.list().capes.length, 1, 'reads without a key'); await assert.rejects(m.run({ do: 'remove', id: c.id }), { code: 503 });
    m = await start({ GITHUB_TOKEN: 'bad' }); await assert.rejects(m.run({ do: 'remove', id: c.id }), { code: 502 }); assert.equal(m.list().capes.length, 1);
    console.log('all GitHub checks passed'); code = 0;
  } catch (e) { console.log('FAIL', e.stack); }
  process.exit(code);
});
