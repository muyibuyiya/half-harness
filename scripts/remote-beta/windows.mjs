import { setTimeout as sleep } from 'node:timers/promises';
import { broker, credential, clientHash } from './enroll.mjs';

export function deviceBridge(exe, dir, storage, notify) {
  return startBridge(exe, dir, notify, { storage });
}
import { pilotRouter } from './saved.mjs';
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { controls } from './bridge.mjs';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

export async function privateBridge(exe, dir, notify = console.log) {
  return startBridge(exe, dir, notify, null);
}

export async function betaBridge(exe, dir, auth, email, notify = console.log) {
  if (!/^[a-f0-9]{64}$/.test(auth) || !email || !email.includes('@'))
    throw Error('缺少中继凭据或证书邮箱');
  return startBridge(exe, dir, notify, { auth, email });
}

async function startBridge(exe, dir, notify, beta) {
  const hash = createHash('sha256').update(readFileSync(exe)).digest('hex');
  const device = beta?.storage;
  if (device && hash !== clientHash) throw Error('中继客户端校验失败');
  if (!device && hash !== 'abb6538ee38a23353fe5e5a4ba74a9d597ef1ebacdbf147df2e19325ccb8c7e8')
    throw Error('需要 tiann/tunwg v26.08.03+122a6d0 Windows x64 原始发行文件');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const port = device ? 17869 : beta ? 17866 : 17865;
  const env = {};
  for (const name of ['SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA'])
    if (process.env[name]) env[name] = process.env[name];
  Object.assign(env, {
    TUNWG_KEY: device ? 'hh-devices-win' : beta ? 'hh-beta-win' : 'hh-beta-test',
    TUNWG_PATH: join(dir, 'tunwg'),
    TUNWG_API: device ? broker : beta ? 'relay-beta.halfharness.cn' : 'relay-beta.test',
    TUNWG_RELAY: 'true',
    ...(device
      ? {}
      : beta
        ? { TUNWG_AUTH: beta.auth, TUNWG_SSL_EMAIL: beta.email }
        : { TUNWG_TEST_LOCALHOST: 'true' }),
  });
  // Reserve the exact loopback target before connecting. Serve nothing until the origin is known.
  const { createServer } = await import('node:http');
  let app;
  const server = createServer((req, res) => {
    if (!app) return res.writeHead(503).end();
    app.routeRequest(req, res);
  });
  server.requestTimeout = 8000;
  server.headersTimeout = 5000;
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', ok);
  });
  if (device) {
    try {
      env.TUNWG_AUTH = await credential(dir, device);
    } catch (error) {
      server.close();
      throw error;
    }
  }
  const child = spawn(resolve(exe), ['--log_level=0', '--forward=http://127.0.0.1:' + port], {
    env,
    windowsHide: true,
  });
  // A quit can arrive while HTTPS is still provisioning, before settings receives the handle.
  const terminate = () => child.kill();
  process.once('exit', terminate);
  const stop = () => {
    process.off('exit', terminate);
    child.kill();
    server.close();
    server.closeAllConnections();
  };
  child.once('exit', () => {
    process.off('exit', terminate);
    server.close();
    server.closeAllConnections();
  });
  try {
    const origin = await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(Error('等待中继超时')), 40000);
      child.once('error', (err) => {
        clearTimeout(timer);
        fail(err);
      });
      child.once('exit', () => {
        clearTimeout(timer);
        fail(Error('私有中继未连接'));
      });
      for (const stream of [child.stdout, child.stderr]) {
        createInterface({ input: stream }).on('line', (line) => {
          const url = line.match(
            /\burl=(https:\/\/[a-z0-9]+\.(?:devices\.)?relay-beta\.(?:test|halfharness\.cn))$/,
          );
          if (url && new URL(url[1]).hostname.split('.').slice(1).join('.') !== env.TUNWG_API)
            return;
          if (url) {
            clearTimeout(timer);
            ok(url[1]);
          }
        });
      }
    });
    app = pilotRouter({ origin, stateDir: join(dir, 'devices'), notify });
    if (device) {
      // First TLS connection provisions the certificate. Keep workspace data unmounted until ready.
      const deadline = Date.now() + 60000;
      for (;;) {
        if (child.exitCode !== null || child.signalCode) throw Error('中继已退出');
        try {
          const response = await fetch(origin + '/remote', {
            redirect: 'error',
            credentials: 'omit',
            signal: AbortSignal.timeout(15000),
          });
          if (response.status === 503 && (await response.text()).includes('电脑尚未开启共享'))
            break;
        } catch {}
        if (Date.now() >= deadline) throw Error('中继证书或网络尚未就绪');
        await sleep(2000);
      }
    }
    return {
      get app() {
        return app.active;
      },
      router: app,
      origin,
      stop,
      child,
    };
  } catch (e) {
    stop();
    throw e;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lab = await privateBridge(
    process.argv[2],
    join(homedir(), '.hh-remote-beta', 'private-test'),
  );
  console.log(lab.origin, '· 仅限 SSH 隔离测试，不能用手机公网访问');
  const cli = await controls(lab.app);
  cli.on('close', lab.stop);
  lab.child.once('exit', () => cli.close());
  process.once('SIGINT', () => cli.close());
}
