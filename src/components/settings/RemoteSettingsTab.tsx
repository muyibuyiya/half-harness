import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, RefreshCw, Smartphone } from 'lucide-react';
import type { Grant, RemoteCommand, RemoteState } from '../../../shared/remoteSettings';

export function RemoteSettingsTab() {
  const [state, setState] = useState<RemoteState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState<string>();
  const invitation = useRef<HTMLInputElement>(null);
  const prompt = useRef<HTMLDialogElement>(null);
  const revokeDialog = useRef<HTMLDialogElement>(null);
  const [browser, setBrowser] = useState('');
  const [access, setAccess] = useState<Grant>('read');
  const serial = useRef(0);
  const working = useRef(false);
  async function run(cmd: RemoteCommand) {
    const poll = cmd.kind === 'state';
    if (working.current) return;
    if (!poll) {
      working.current = true;
      setBusy(true);
    }
    const turn = ++serial.current;
    try {
      const next = await window.halfHarness.remoteSettings(cmd);
      if (turn !== serial.current) return;
      setState(next);
      setError('');
      if (cmd.kind === 'rename' && !next.error) setName(undefined);
    } catch {
      if (turn === serial.current) setError('远程服务暂不可用，请重启客户端后重试。');
    } finally {
      if (!poll) {
        working.current = false;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    void run({ kind: 'state' });
    const timer = setInterval(() => void run({ kind: 'state' }), 1500);
    return () => {
      clearInterval(timer);
      serial.current++;
    };
  }, []);
  const enabled = !!state?.enabled;
  const browsers = state?.browsers ?? state?.devices.map((id) => ({ id, permissions: [] })) ?? [];
  const unified = typeof state?.needsEnrollment === 'boolean';
  const step = state?.needsEnrollment ? 0 : !enabled ? 1 : state?.devices.length ? 3 : 2;
  const remaining = Math.max(0, Math.ceil(((state?.until ?? 0) - Date.now()) / 1000));
  const muted = { color: 'var(--hh-fg-muted)' };
  const line = { borderColor: 'var(--hh-border)' };
  const accent = { color: 'var(--hh-accent)' };
  const field = 'w-full rounded-xl border px-3 py-2 text-[13px] outline-none focus:ring-2';
  const surface = { ...line, background: 'var(--hh-accent-soft)' };

  return (
    <div className="space-y-7 text-[13px]" style={{ color: 'var(--hh-fg)' }}>
      <header>
        <h2 className="text-[18px] font-semibold">运行环境</h2>
        <p className="mt-1" style={muted}>
          管理这台电脑的远程访问和已配对设备。
        </p>
      </header>
      <section>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-medium">
          远程控制{' '}
          <small
            className="rounded-full px-2 py-0.5 font-semibold"
            style={{
              ...accent,
              background: 'color-mix(in srgb,var(--hh-accent) 10%, transparent)',
            }}
          >
            Beta
          </small>
        </h3>
        {unified && step < 3 && (
          <ol
            aria-label="首次连接"
            className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs"
          >
            {['登记电脑', '选择权限', '手机配对'].map((title, i) => (
              <li
                key={title}
                aria-current={step === i ? 'step' : undefined}
                className="flex items-center gap-1.5 font-medium"
                style={step === i ? accent : muted}
              >
                <span
                  className="inline-flex size-5 items-center justify-center rounded-full border"
                  style={i <= step ? { ...surface, ...accent } : line}
                >
                  {step > i ? <Check size={13} aria-label="已完成" /> : i + 1}
                </span>
                {title}
              </li>
            ))}
          </ol>
        )}
        <div className="overflow-hidden rounded-2xl border" style={line}>
          {state?.needsEnrollment && (
            <form
              className="space-y-2 border-b p-4"
              style={line}
              onSubmit={(e) => {
                e.preventDefault();
                const input = invitation.current;
                if (!input || busy || !input.value.trim()) return;
                const value = input.value.trim();
                input.value = '';
                void run({ kind: 'enroll', value });
              }}
            >
              <label htmlFor="remote-invitation" className="text-sm font-medium">
                登记这台电脑
              </label>
              <p className="text-xs" style={muted} id="invite-description">
                请在电脑上输入测试管理员提供的一次性邀请码。每台电脑只需登记一次，登记后不会自动共享项目。
              </p>
              <div className="flex items-center gap-3">
                <input
                  ref={invitation}
                  id="remote-invitation"
                  type="password"
                  autoComplete="off"
                  aria-describedby="invite-description"
                  placeholder="输入 HH2- 开头的 Beta 邀请码"
                  required
                  disabled={busy}
                  maxLength={64}
                  className={field}
                  style={surface}
                />
                <button
                  type="submit"
                  className="shrink-0 font-medium disabled:opacity-50"
                  disabled={busy}
                  style={accent}
                >
                  {busy ? '处理中…' : '登记'}
                </button>
              </div>
            </form>
          )}
          <div className="flex items-center justify-between gap-4 p-4">
            <div>
              <strong className="text-sm font-medium">启用远程控制</strong>
              <p className="mt-1 text-xs" style={muted}>
                {busy
                  ? '正在处理，请稍候…'
                  : state?.reconnecting
                    ? '连接已中断，正在自动重连…'
                    : state?.needsEnrollment
                      ? '登记后可开启共享。首次使用建议选择「仅查看」。'
                      : enabled
                        ? '请保持电脑在线并运行 Half Harness。关闭此开关即可停止共享。'
                        : '通过手机查看全部项目和独立对话，开启时选择操作权限。'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="启用远程控制"
              aria-checked={enabled}
              disabled={busy || !state || state.needsEnrollment}
              className="flex h-6 w-11 shrink-0 items-center rounded-full px-1 transition-colors disabled:opacity-50"
              style={{ background: enabled ? 'var(--hh-accent)' : 'var(--hh-border-strong)' }}
              onClick={() => {
                if (enabled) return void run({ kind: 'stop' });
                setAccess('read');
                prompt.current?.showModal();
              }}
            >
              <span
                className="h-4 w-4 rounded-full bg-white shadow-sm transition-transform"
                style={{ transform: enabled ? 'translateX(20px)' : 'none' }}
              />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-5 border-t p-4" style={line}>
            <div className="min-w-0 flex-1 space-y-2">
              <label htmlFor="remote-name" className="block font-medium">
                设备名称
              </label>
              <div className="flex items-center gap-3">
                <input
                  id="remote-name"
                  maxLength={40}
                  disabled={busy || !state}
                  className={field}
                  style={surface}
                  value={name ?? state?.device ?? ''}
                  onChange={(e) => setName(e.target.value)}
                />
                {name !== undefined && (
                  <button
                    type="button"
                    className="shrink-0"
                    style={accent}
                    disabled={busy || !name.trim()}
                    onClick={() => void run({ kind: 'rename', value: name })}
                  >
                    保存
                  </button>
                )}
              </div>
              {enabled ? (
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {state?.image && (
                    <button
                      type="button"
                      disabled={busy}
                      className="flex items-center gap-1"
                      style={accent}
                      onClick={() => void run({ kind: 'copy' })}
                    >
                      <Copy size={13} />
                      复制配对链接
                    </button>
                  )}
                  {
                    <button
                      type="button"
                      disabled={busy}
                      className="flex items-center gap-1"
                      style={accent}
                      onClick={() => void run({ kind: 'renew' })}
                    >
                      <RefreshCw size={13} />
                      {state?.image ? '刷新配对码' : '生成配对码'}
                    </button>
                  }
                </div>
              ) : (
                <p className="text-xs" style={muted}>
                  配对后，手机端设置会显示此名称。
                </p>
              )}
              {state?.image && (
                <p className="text-xs" style={muted}>
                  {unified
                    ? '用手机相机扫码，或在手机浏览器打开下方固定地址扫码，再输入六位配对码。'
                    : '手机扫码后输入下方配对码。'}
                  请勿转发二维码或配对码。
                </p>
              )}
            </div>
            {state?.image && (
              <img
                className="rounded-xl border bg-white"
                style={line}
                width={132}
                height={132}
                src={state.image}
                alt="手机配对二维码"
              />
            )}
          </div>
          {unified && enabled && step === 2 && !state?.image && !busy && !state?.reconnecting && (
            <p className="border-t px-4 py-3 text-xs" style={{ ...line, ...muted }}>
              当前没有有效的配对码。点击「生成配对码」后再用手机扫码。
            </p>
          )}
          {state?.code && (
            <div className="flex items-center justify-between border-t px-4 py-3" style={line}>
              <span>
                手机配对码
                {state.until && (
                  <small className="ml-2 tabular-nums" style={muted}>
                    {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')} 后失效
                  </small>
                )}
              </span>
              <strong
                className="text-2xl font-semibold tracking-[0.22em] tabular-nums select-text"
                style={accent}
              >
                {state.code}
              </strong>
            </div>
          )}
        </div>
        <p
          role="status"
          className="mt-2 text-xs"
          style={error || state?.error ? { color: 'var(--hh-danger,#cc4444)' } : muted}
        >
          {error || state?.error || state?.message}
        </p>
      </section>
      <dialog
        ref={prompt}
        aria-labelledby="remote-confirm-title"
        className="m-auto w-[440px] max-w-[92vw] rounded-3xl border p-6 backdrop:bg-black/30 backdrop:backdrop-blur-sm"
        style={{
          ...line,
          color: 'var(--hh-fg)',
          background: 'var(--hh-popover)',
          backdropFilter: 'var(--hh-popover-blur)',
          boxShadow: 'var(--hh-popover-shadow)',
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 id="remote-confirm-title" className="text-lg font-semibold">
          允许手机访问所有项目？
        </h2>
        <p className="my-3 text-[13px] leading-5" style={muted}>
          共享范围包括现在和以后创建的全部项目与独立对话。会话正文和允许查看的文件差异可能包含敏感信息。相同权限下已授权的设备可直接重连。
        </p>
        <fieldset className="space-y-2">
          <legend className="sr-only">手机权限</legend>
          {(
            [
              ['read', '仅查看', '阅读会话、工具状态和变更文件名。'],
              ['chat', '对话控制', '还可新建对话、切换模型、调节思考程度、发送或追加指令、停止任务。'],
              ['review', '对话控制与文件审批', '还可查看文件差异，逐次批准符合条件的写入。'],
            ] as const
          ).map(([id, title, desc]) => (
            <label
              key={id}
              className="flex cursor-pointer items-start gap-3 rounded-2xl border p-3"
              style={access === id ? { ...surface, borderColor: 'var(--hh-accent)' } : line}
            >
              <input
                className="mt-1"
                type="radio"
                name="remote-access"
                value={id}
                checked={access === id}
                onChange={() => setAccess(id)}
                style={{ accentColor: 'var(--hh-accent)' }}
              />
              <span>
                <strong className="block text-sm font-medium">{title}</strong>
                <span className="text-xs" style={muted}>
                  {desc}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        {access !== 'read' && (
          <p className="mt-3 text-xs leading-5" style={muted}>
            切换模型后，后续请求会将会话上下文发送给所选服务商。任务可按权限修改文件，费用按服务商规则计算。停止共享不会取消已提交的任务。
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-xl border px-4 py-2"
            style={line}
            onClick={() => prompt.current?.close()}
          >
            取消
          </button>
          <button
            type="button"
            id="remote-confirm"
            className="rounded-xl px-4 py-2 font-medium text-white"
            style={{ background: 'var(--hh-accent)' }}
            onClick={() => {
              prompt.current?.close();
              void run({ kind: 'start', confirmedScope: 'all-projects-and-independent', access });
            }}
          >
            {access === 'read' ? '允许查看' : '允许远程控制'}
          </button>
        </div>
      </dialog>
      {enabled && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">固定访问地址</h3>
          <div className="flex items-center gap-3 rounded-xl border px-3 py-2" style={line}>
            <span className="select-text break-all text-xs">{state?.address}</span>
            <button
              type="button"
              className="ml-auto shrink-0"
              style={accent}
              onClick={() => void run({ kind: 'copyAddress' })}
            >
              复制地址
            </button>
          </div>
          <p className="text-xs" style={muted}>
            配对后用同一浏览器打开此地址，无需重新扫码。{state?.scope}
          </p>
        </section>
      )}
      {(enabled || browsers.length > 0 || state?.grantError) && (
        <section>
          <h3 className="mb-3 text-sm font-medium">已授权浏览器 · {browsers.length}</h3>
          <div className="rounded-2xl border px-4 py-2" style={line}>
            {state?.grantError ? (
              <p role="alert">无法读取完整的授权列表。请停止共享并检查本机授权文件。</p>
            ) : (
              !browsers.length && (
                <p className="py-2" style={muted}>
                  尚未授权任何浏览器。
                </p>
              )
            )}
            {browsers.map(({ id, permissions }) => (
              <div key={id} className="flex flex-wrap items-center gap-3 py-2">
                <Smartphone size={16} />
                <div className="mr-auto">
                  浏览器 · {id.slice(0, 8)}
                  {permissions.length > 0 && (
                    <p className="mt-1 text-xs" style={muted}>
                      {permissions.join(' · ')}
                    </p>
                  )}
                </div>
                {state?.devices.includes(id) && (
                  <button
                    type="button"
                    disabled={busy}
                    style={accent}
                    onClick={() => void run({ kind: 'revoke', value: id })}
                  >
                    撤销当前授权
                  </button>
                )}
                {state?.browsers && (
                  <button
                    type="button"
                    disabled={busy}
                    style={{ color: 'var(--hh-danger,#cc4444)' }}
                    onClick={() => {
                      setBrowser(id);
                      revokeDialog.current?.showModal();
                    }}
                  >
                    撤销全部权限
                  </button>
                )}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs" style={muted}>
            {state?.browsers
              ? '停止共享会保留配对。设备丢失时，请撤销对应浏览器的全部权限。'
              : '相同范围和权限下，已授权设备可直接重连。其他范围的授权单独管理。'}
          </p>
        </section>
      )}
      <dialog
        ref={revokeDialog}
        aria-labelledby="revoke-title"
        className="m-auto w-[420px] max-w-[92vw] rounded-3xl border p-6 backdrop:bg-black/30 backdrop:backdrop-blur-sm"
        style={{
          ...line,
          color: 'var(--hh-fg)',
          background: 'var(--hh-popover)',
          backdropFilter: 'var(--hh-popover-blur)',
          boxShadow: 'var(--hh-popover-shadow)',
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold" id="revoke-title">
          撤销此浏览器的全部权限？
        </h2>
        <p className="my-3 text-[13px] leading-5" style={muted}>
          浏览器 · {browser.slice(0, 8)}{' '}
          将需要重新配对。当前配对码也将失效。其他浏览器的授权和已提交的任务不受影响。
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-xl border px-4 py-2"
            style={line}
            onClick={() => revokeDialog.current?.close()}
          >
            取消
          </button>
          <button
            type="button"
            id="revoke-confirm"
            className="rounded-xl px-4 py-2 font-medium text-white"
            style={{ background: 'var(--hh-danger,#bc3333)' }}
            disabled={busy || !state?.browsers?.some((b) => b.id === browser)}
            onClick={() => {
              revokeDialog.current?.close();
              void run({ kind: 'revokeBrowser', value: browser, confirmed: true });
            }}
          >
            确认撤销
          </button>
        </div>
      </dialog>
    </div>
  );
}
