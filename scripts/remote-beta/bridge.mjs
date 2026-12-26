import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createHash, createPublicKey, randomBytes, randomInt, verify } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline';
import { pathToFileURL, fileURLToPath } from 'node:url';

const bundle = new URL('./markdown.bundle.js', import.meta.url);

const token = () => randomBytes(32).toString('base64url');
const digest = (value) => createHash('sha256').update(value).digest('base64url');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const assets = new Map(
  [
    ['/', ['text/html', 'index.html']],
    ['/reader.js', ['text/javascript', 'reader.js']],
    ['/demo.js', ['text/javascript', 'demo.js']],
    ['/app.js', ['text/javascript', 'app.js']],
    ['/style.css', ['text/css', 'style.css']],
    ['/manifest.webmanifest', ['application/manifest+json', 'manifest.webmanifest']],
    ['/icon192.png', ['image/png', 'icon192.png']],
    ['/icon512.png', ['image/png', '../../assets/icon.png']],
  ].map(([path, [type, file]]) => [path, [type, readFileSync(new URL(file, import.meta.url))]]),
);

const markdown = existsSync(bundle) ? readFileSync(bundle) : createRequire(import.meta.url)('esbuild').buildSync({
  entryPoints: [fileURLToPath(new URL('./markdown.js', import.meta.url))],
  format: 'esm',
  bundle: true,
  platform: 'browser',
  write: false,
  minify: true,
}).outputFiles[0].contents;
assets.set('/markdown.js', ['text/javascript', Buffer.from(markdown)]);

export function projectSource(dir, projectId) {
  if (!dir && !projectId)
    return {
      scope: 'demo',
      snapshot: () => ({
        demo: true,
        name: 'Lumen · 示例项目',
        sessions: [
          { title: '离线阅读列表', panes: 3 },
          { title: '同步冲突测试', panes: 2 },
          { title: '精简工具栏', panes: 1 },
        ],
      }),
    };
  if (!dir || !projectId) throw Error('需要同时指定数据目录和项目 ID');
  return {
    scope: digest(JSON.stringify([resolve(dir), projectId])),
    snapshot() {
      const index = read(join(dir, 'sessions-index.json'));
      const project = index.projects.find((p) => p.id === projectId);
      if (!project) throw Error('项目不可用');
      const sessions = [];
      for (const id of index.conversationOrder) {
        if (sessions.length >= 30) break;
        if (typeof id !== 'string' || !/^[\w.-]{1,160}$/.test(id)) continue;
        try {
          const c = read(join(dir, 'conversations', id + '.json'));
          if (c.id === id && c.projectId === projectId && !c.archived)
            sessions.push({
              title: String(c.title).slice(0, 150),
              updated: c.updatedAt,
              panes: c.panes.length,
            });
        } catch {
          /* Skip missing or incomplete records. */
        }
      }
      return {
        name: String(project.name).slice(0, 100),
        sessions: sessions.sort((a, b) => b.updated - a.updated),
      };
    },
  };
}

// The active bridge owns its in-memory grants. Inactive scopes can be managed
// on disk without opening a network connection.
export function grantStore(stateDir, origin, scope) {
  const file = join(stateDir, digest(JSON.stringify([origin, scope])) + '.json');
  return {
    load() {
      try {
        return new Map(read(file));
      } catch (err) {
        if (err.code === 'ENOENT') return new Map();
        throw err;
      }
    },
    commit(next) {
      writeFileSync(file + '.tmp', JSON.stringify([...next]), { mode: 0o600 });
      renameSync(file + '.tmp', file);
    },
  };
}

export function bridge({
  source,
  stateDir,
  origin,
  now = Date.now,
  notify = console.log,
  enabled = () => true,
}) {
  if (source.localOnly && !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))
    throw Error('仅支持本机回环');
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const grants = grantStore(stateDir, origin, source.scope);
  let trusted = grants.load();
  const pending = new Map(),
    challenges = new Map();
  let invite;
  function issue() {
    invite = { value: token(), until: now() + 300000 };
    pending.clear();
    return origin + '/#pair=' + invite.value;
  }
  // The fragment carries only the random invitation. The PIN stays on the desktop.
  function issuePin(done) {
    const url = issue().replace('#pair=', '#pin=');
    const pin = String(randomInt(100000, 1000000));
    Object.assign(invite, { pin, remaining: 5, done });
    return { url, pin };
  }
  function commit(next) {
    grants.commit(next);
    trusted = next;
  }
  function clean() {
    for (const cache of [pending, challenges])
      for (const [key, item] of cache) if (now() >= item.until) cache.delete(key);
  }
  function approve(code) {
    clean();
    const item = pending.get(code);
    if (!item || trusted.size >= 12) return false;
    commit(new Map(trusted).set(item.id, item.key));
    pending.delete(code);
    return true;
  }
  function revoke(id) {
    const next = new Map(trusted);
    if (!next.delete(id)) return false;
    commit(next);
    challenges.clear();
    return true;
  }
  async function api(path, body) {
    if (!enabled()) return [403];
    clean();
    if (path === '/pair') {
      if (!invite || invite.until <= now() || body.invite !== invite.value) return [410];
      if (pending.size >= 8 || typeof body.key !== 'string') return [429];
      const raw = Buffer.from(body.key, 'base64');
      const pk = createPublicKey({ key: raw, type: 'spki', format: 'der' });
      if (pk.asymmetricKeyType !== 'ec' || pk.asymmetricKeyDetails.namedCurve !== 'prime256v1')
        return [400];
      const id = digest(raw);
      if (trusted.has(id)) return [409];
      if (invite.pin) {
        if (body.pin !== invite.pin) {
          if (--invite.remaining > 0) return [422];
          const { done } = invite;
          invite = undefined;
          done(false);
          return [410];
        }
        if (trusted.size >= 12) return [429];
        commit(new Map(trusted).set(id, body.key));
        const { done } = invite;
        invite = undefined;
        done(true);
        return [200, { paired: true }];
      }
      for (const [code, p] of pending) if (p.id === id) return [200, { code }];
      let code;
      do {
        code = String(randomInt(100000, 1000000));
      } while (pending.has(code));
      pending.set(code, { id, key: body.key, until: now() + 300000 });
      invite = undefined;
      notify('核对手机上的配对码，确认一致后在电脑输入 approve ' + code);
      return [200, { code }];
    }
    const { id, nonce, signature } = body;
    if (!trusted.has(id)) return [403];
    if (path === '/challenge') {
      if (challenges.size >= 128) return [429];
      const value = token();
      challenges.set(value, { id, until: now() + 30000 });
      return [200, { nonce: value }];
    }
    const control = path === '/action' && typeof source.action === 'function';
    if ((!control && path !== '/view') || challenges.get(nonce)?.id !== id) return [403];
    const signed = control
      ? JSON.stringify(['hh-action-v1', origin, source.scope, nonce, body.command])
      : 'hh-view-v1|' + origin + '|' + nonce;
    challenges.delete(nonce);
    const key = Buffer.from(trusted.get(id), 'base64');
    if (
      !verify(
        'sha256',
        Buffer.from(signed),
        { key, type: 'spki', format: 'der', dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64'),
      )
    )
      return [403];
    try {
      if (control) {
        const result = await source.action(body.command, id);
        if (!enabled() || !trusted.has(id)) return [403];
        return result ? [200, result] : [409];
      }
      const view = source.view
        ? await source.view(body.version, body.thread, id)
        : source.snapshot(body.version, body.thread);
      if (!enabled() || !trusted.has(id)) return [403];
      return [200, view];
    } catch {
      return [503];
    }
  }
  const server = createServer({ requestTimeout: 8000, headersTimeout: 5000 }, async (req, res) => {
    const reply = (status, data = {}) =>
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (source.localOnly && req.socket.remoteAddress !== '127.0.0.1') return reply(403);
    if (req.headers.host !== new URL(origin).host) return reply(403);
    if (req.method === 'GET' && assets.has(req.url)) {
      const [type, data] = assets.get(req.url);
      return res
        .writeHead(200, {
          'Content-Type': type.startsWith('image/') ? type : type + '; charset=utf-8',
        })
        .end(data);
    }
    if (
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      req.headers['content-type'] !== 'application/json'
    )
      return reply(403);
    try {
      req.setEncoding('utf8');
      let data = '';
      for await (const chunk of req) {
        data += chunk;
        if (data.length > (req.url === '/action' ? 12288 : 2048)) return reply(413);
      }
      return reply(...(await api(req.url, JSON.parse(data))));
    } catch {
      return reply(400);
    }
  });
  return {
    server,
    async dispatch(path, body) {
      if (!['/pair','/challenge','/view','/action'].includes(path)) return [404];
      try {
        if (JSON.stringify(body).length > (path === '/action' ? 12288 : 2048)) return [413];
        return await api(path, body);
      } catch { return [400]; }
    },
    issue,
    issuePin,
    approve,
    revoke,
    cancelInvite() {
      invite = undefined;
      pending.clear();
    },
    list: () => [...trusted.keys()],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = 17862,
    origin = 'http://127.0.0.1:' + port;
  const source = projectSource(...process.argv.slice(2));
  console.log('只读范围', source.snapshot().name);
  const app = bridge({ source, origin, stateDir: join(homedir(), '.hh-remote-beta') });
  app.server.listen(port, '127.0.0.1', () => console.log(origin, '| 本机验证模式'));
  const cli = await controls(app);
  cli.on('close', () => app.server.close());
}

export async function controls(app) {
  const qr = (await import('qrcode')).default;
  console.log('pair 生成一次性链接 | list / approve 配对码 / revoke 设备ID / Ctrl+C 退出');
  return createInterface({ input: process.stdin }).on('line', (line) => {
    const [cmd, arg] = line.trim().split(/\s+/);
    if (cmd === 'list') console.log(app.list());
    else if (cmd === 'pair') {
      const link = app.issue();
      qr.toString(link, { type: 'terminal', small: true }).then((rendered) =>
        console.log(rendered, link),
      );
    } else if (cmd === 'approve' || cmd === 'revoke')
      console.log(app[cmd](arg) ? '已完成' : '未生效');
  });
}
