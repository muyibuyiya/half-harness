import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import qr from 'qrcode';
import { workspaceSource, hostScope, workspaceScope } from './saved.mjs';
import { grantStore } from './bridge.mjs';

export function createRemoteSettings({
  profile,
  getStore,
  dispatch,
  models,
  connect,
  enrollment,
  copy,
  changed = () => {},
}) {
  const file = join(profile, 'remote-device.txt');
  let device = '我的电脑';
  try {
    device = readFileSync(file, 'utf8').trim().slice(0, 40) || device;
  } catch {}
  let needsEnrollment = enrollment && !enrollment.registered();
  let relay,
    scope,
    invite,
    image,
    until,
    code,
    error,
    message,
    starting = false,
    epoch = 0,
    timer;
  function expire() {
    clearTimeout(timer);
    until = Date.now() + 299000;
    timer = setTimeout(clearInvite, 299000);
    timer.unref();
  }
  const permissions = new Map([
    ['read', '仅查看'],
    ['chat', '对话控制'],
    ['review', '对话控制及文件审批'],
  ]);
  function clearInvite() {
    clearTimeout(timer);
    invite = image = until = code = undefined;
    relay?.app.cancelInvite();
    if (relay) changed(true, false);
  }
  function stop() {
    epoch++;
    clearInvite();
    const previous = relay;
    relay = scope = message = error = undefined;
    previous?.router.stop();
    previous?.stop();
    changed(false, false);
  }
  // V2 has one independent grant store per permission. Only the desktop derives their paths.
  function browserList(remove) {
    if (needsEnrollment || !enrollment?.grantContext) return;
    const { stateDir, origin, hostId } = enrollment.grantContext();
    const browsers = new Map();
    for (const [access, label] of permissions) {
      const scope = workspaceScope({
        dir: profile,
        all: true,
        independent: true,
        getStore,
        access,
      });
      const store = grantStore(stateDir, origin, hostScope(hostId, scope));
      const grants = store.load();
      if (remove && grants.delete(remove)) store.commit(grants);
      for (const id of grants.keys()) {
        if (!browsers.has(id)) browsers.set(id, { id, permissions: [] });
        browsers.get(id).permissions.push(label);
      }
    }
    return [...browsers.values()];
  }
  function state() {
    let browsers, grantError;
    try {
      browsers = browserList();
    } catch {
      grantError = true;
    }
    if (until && Date.now() >= until) clearInvite();
    return {
      device,
      enabled: !!relay,
      reconnecting: relay?.online === false,
      needsEnrollment,
      scope,
      address: relay?.address ?? (relay?.origin ? relay.origin + '/remote' : undefined),
      image,
      until,
      code,
      error,
      message,
      devices: relay?.app.list() || [],
      browsers,
      grantError,
    };
  }
  async function renew() {
    clearInvite();
    message = undefined;
    const { url, pin } = relay.app.issuePin((ok) => {
      clearInvite();
      message = ok
        ? '手机已配对，可在手机浏览器中收藏当前页面。'
        : '连续输错 5 次，邀请已失效。请重新生成配对码。';
    });
    code = pin;
    const link = url.replace('/#pin=', relay.app.route + '#pin=');
    const ticket = relay.invitation?.(link) ?? link;
    invite = ticket;
    expire();
    const data = await qr.toDataURL(ticket, { width: 360, margin: 4 });
    if (ticket === invite) image = data;
  }
  async function start(cmd) {
    if (starting || relay) return;
    if (needsEnrollment) {
      error = '请先使用 Beta 邀请码登记这台电脑。';
      return;
    }
    const { access } = cmd;
    if (!permissions.has(access) || cmd.confirmedScope !== 'all-projects-and-independent')
      throw Error();
    const label = permissions.get(access) + ' · 全部项目与独立对话（含未来新增）';
    const source = workspaceSource({
      access,
      all: true,
      independent: true,
      dir: profile,
      getStore,
      dispatch,
      models,
      deviceName: () => device,
    });
    const turn = ++epoch;
    starting = true;
    try {
      const session = await connect(() => {});
      if (turn !== epoch) {
        session.stop();
        return;
      }
      relay = session;
      session.onDenied?.(() => {
        if (turn !== epoch) return;
        stop();
        error = '电脑登记已失效，远程共享已停止。请联系测试管理员。';
      });
      session.child?.once('exit', () => {
        if (turn !== epoch) return;
        stop();
        error = '中继连接已断开，请重新启用。';
      });
      relay.router.share(source);
      scope = label;
      await renew();
    } catch (cause) {
      if (turn === epoch) {
        stop();
        error =
          cause?.message === 'Registration denied'
            ? '电脑登记已失效，请联系测试管理员。'
            : cause?.message === 'Enrollment limited'
              ? '今日设备注册名额已用完，请稍后重试。'
              : '连接失败，请检查网络、中继服务和本机端口。';
      }
    } finally {
      starting = false;
    }
  }
  async function command(cmd) {
    if (cmd.kind === 'state') return state();
    error = message = undefined;
    state();
    try {
      if (cmd.kind === 'enroll' && needsEnrollment) {
        const result = await enrollment.redeem(cmd.value);
        if (result === 'ok') {
          needsEnrollment = false;
          message = '电脑已登记。开启远程控制后即可配对手机。';
        } else if (result === 'limited') error = '操作过于频繁，请稍后再试。';
        else if (result === 'invalid')
          error = '邀请码无效、已使用或已过期，也可能已达到测试名额上限。';
        else error = '登记失败，请检查网络和系统加密存储，再用原邀请码重试。';
      } else if (cmd.kind === 'rename') {
        const name = String(cmd.value || '')
          .trim()
          .slice(0, 40);
        if (!name || /[\x00-\x1f]/.test(name)) throw Error();
        writeFileSync(file, name);
        device = name;
      } else if (cmd.kind === 'revokeBrowser') {
        if (
          !enrollment?.grantContext ||
          needsEnrollment ||
          cmd.confirmed !== true ||
          typeof cmd.value !== 'string' ||
          !/^[\w-]{43}$/.test(cmd.value)
        )
          throw Error();
        try {
          // Invalidate the live session before editing any inactive scope.
          clearInvite();
          relay?.app.revoke(cmd.value);
          browserList(cmd.value);
          message = '已撤销此浏览器的全部权限。再次访问需要重新配对。';
        } catch {
          stop();
          error = '无法确认已撤销全部权限。共享已停止，请检查本机授权文件后重试。';
        }
      } else if (cmd.kind === 'stop') stop();
      else if (cmd.kind === 'start') await start(cmd);
      else if (relay) {
        if (cmd.kind === 'renew') await renew();
        if (cmd.kind === 'copyAddress' && relay.origin) {
          copy(relay.address ?? relay.origin + '/remote');
          message = '已复制固定访问地址，首次连接仍需配对。';
        }
        if (cmd.kind === 'copy' && invite) {
          copy(invite);
          message = '已复制一次性配对链接';
        }
        if (cmd.kind === 'revoke' && relay.app.revoke(cmd.value))
          message = '已撤销当前范围的设备授权。';
      }
    } catch {
      error = '操作失败，请检查所选范围或重新生成配对码。';
    }
    return state();
  }
  return {
    command,
    stop,
    resume() {
      relay?.reconnect?.();
    },
    event(e) {
      try {
        relay?.app.event?.(e);
      } catch {
        stop();
        error = '同步异常，已停止共享。';
      }
    },
  };
}
