// Patch only changed rows so an incoming response doesn't reset other panes.
export function updatePage(p, record, render) {
  const { page } = p;
  const follow = !page.childElementCount || page.scrollHeight - page.scrollTop - page.clientHeight < 36;
  const old = new Map([...page.children].map((el) => [el.dataset.key, el]));
  let index = 0;
  function row(key, signature, build) {
    let el = old.get(key);
    old.delete(key);
    if (!el || el.signature !== signature) {
      const next = document.createElement('div');
      next.dataset.key = key;
      next.signature = signature;
      build(next);
      if (el?.querySelector('details[open]') && next.querySelector('details'))
        next.querySelector('details').open = true;
      if (el) el.replaceWith(next);
      el = next;
    }
    if (page.children[index] !== el) page.insertBefore(el, page.children[index] || null);
    index++;
  }
  if (record.older) row('older', '', (el) => (el.textContent = '仅显示最近的消息'));
  for (const m of record.messages) {
    row(m.key, JSON.stringify(m), (el) => {
      if (m.role === 'user') {
        const bubble = document.createElement('p');
        bubble.className = 'mine';
        bubble.textContent = m.content;
        el.append(bubble);
      } else {
        el.className = 'markdown';
        render(el, m.content);
        const activity = m.activity;
        if (activity && (activity.tools.length || activity.files.length)) {
          const details = document.createElement('details');
          const title = document.createElement('summary');
          title.textContent = [
            activity.tools.length && activity.tools.length + ' 次工具调用',
            activity.files.length && activity.files.length + ' 个文件变更',
          ]
            .filter(Boolean)
            .join(' · ');
          details.append(title);
          const labels = {
            pending_approval: '待审批',
            running: '运行中',
            done: '完成',
            error: '失败',
            rejected: '已拒绝',
          };
          const lines = [
            ...activity.tools.map((t) => t.name + ' · ' + (labels[t.status] || '未知')),
            ...activity.files.map((f) => f.name + '  +' + f.plus + ' −' + f.minus),
          ];
          const body = document.createElement('div');
          body.textContent = lines.join('\n');
          details.append(body);
          el.append(details);
        }
      }
      if (m.truncated) {
        const note = document.createElement('small');
        note.textContent = '此消息仅展示开头部分';
        el.append(note);
      }
    });
  }
  if (record.running || !record.messages.length)
    row('status', record.running, (el) => {
      el.className = 'liveState';
      el.textContent = record.running ? '正在生成…' : '暂无可显示的文字';
    });
  for (const el of old.values()) el.remove();
  if (follow) page.scrollTop = page.scrollHeight;
}
