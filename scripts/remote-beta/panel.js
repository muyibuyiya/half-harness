const el = (id) => document.getElementById(id);
let expiry;
el('choose').onclick = () => window.pilot.act('catalog');
el('cancel').onclick = () => {
  el('picker').hidden = true;
  el('choose').hidden = false;
};
el('share').onclick = () => window.pilot.act('share', el('choices').selectedIndex - 1);
el('stop').onclick = () => window.pilot.act('stop');
el('choices').onchange = () => (el('share').disabled = el('choices').selectedIndex < 1);
function scope() {
  const all = el('all').checked,
    independent = el('independent').checked;
  const indices = [];
  el('projectChoices')
    .querySelectorAll('input')
    .forEach((box, i) => {
      box.disabled = all;
      if (!all && box.checked) indices.push(i);
    });
  el('workspace').disabled = !all && !independent && !indices.length;
  return { all, independent, indices, access: el('access').value };
}
el('projectScope').onchange = scope;
el('workspace').onclick = () => window.pilot.act('workspace', scope());
window.pilot.onChoices(({ sessions: items, projects, live }) => {
  el('access').hidden = !live;
  el('access').value = 'read';
  el('mode').textContent = live ? '开发版 · 选择项目权限' : '安装版 · 只读同步已保存消息';
  el('all').checked = el('independent').checked = false;
  el('projectChoices').replaceChildren(
    ...projects.map((name) => {
      const row = document.createElement('label'),
        box = document.createElement('input');
      box.type = 'checkbox';
      row.append(box, ' ' + name);
      return row;
    }),
  );
  scope();
  el('choices').replaceChildren(
    new Option(items.length ? '请选择要分享的会话' : '没有可分享的会话'),
    ...items.map((t) => new Option(t)),
  );
  el('choose').hidden = true;
  el('share').disabled = true;
  el('picker').hidden = false;
});
el('confirm').onclick = () => window.pilot.act('approve', el('code').textContent);
el('renew').onclick = () => window.pilot.act('renew');
window.pilot.onState((s) => {
  clearTimeout(expiry);
  el('picker').hidden = true;
  el('choose').hidden = !!s.selected || !!s.error || !!s.code;
  el('stop').hidden = !s.selected;
  el('confirm').textContent = s.selected ? '按上述权限授权设备' : '允许这台设备';
  el('url').textContent = s.address || '';
  el('qr').hidden = !s.image;
  el('confirm').hidden = el('code').hidden = !s.code;
  el('renew').hidden = !!s.error;
  el('info').textContent =
    s.error || s.message || (s.code ? '核对手机上的六位数字' : '扫码连接 · 仅限测试');
  el('tip').textContent = s.selected
    ? '共享中 · ' + s.selected
    : s.code
      ? '请确认数字一致。拒绝时请刷新二维码。'
      : '仅开放 Lumen 模拟项目摘要';
  el('code').textContent = s.code || '';
  el('renew').textContent = s.code ? '拒绝并刷新' : '刷新二维码';
  if (s.image) {
    el('qr').src = s.image;
    expiry = setTimeout(
      () => {
        el('qr').hidden = true;
        el('info').textContent = '二维码已过期，请刷新';
      },
      Math.max(0, s.until - Date.now()),
    );
  }
  el('devices').replaceChildren(
    ...s.devices.map((id) => {
      const b = document.createElement('button');
      b.textContent = '撤销当前范围授权 · ' + id.slice(0, 8);
      b.onclick = () => window.pilot.act('revoke', id);
      return b;
    }),
  );
  if (s.openLab) {
    el('renew').hidden = true;
    window.pilot.act('catalog');
  }
});
