function activityLabels(tools) {
  const names = { read_file:'读取文件', read_document:'读取文档', grep_files:'检索代码', edit_file:'编辑文件',
    write_file:'写入文件', list_dir:'浏览目录', web_search:'网页搜索', fetch_url:'抓取网页' };
  const lines = [];
  for (let i=0; i<tools.length;) {
    const t = tools[i];
    let j = i + 1;
    const label = Object.hasOwn(names, t.name) && names[t.name];
    if (label && t.status === 'done') {
      while (j < tools.length && tools[j].name === t.name && tools[j].status === 'done') j++;
      if (j-i > 1) lines.push(label + ' × ' + (j-i));
    }
    i = j;
  }
  return lines;
}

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
        if (m.added) {
          const note = document.createElement('div');
          note.className = 'addedInstruction';
          note.textContent = m.answer ? '已回答' : '已追加到本轮';
          el.append(note);
        }
      } else {
        el.className = 'markdown';
        render(el, m.content);
        const activity = m.activity;
        if (activity && (activity.tools.length || activity.files.length)) {
          const details = document.createElement('details');
          const title = document.createElement('summary');
          const failures = activity.tools.filter(t => ['error','rejected'].includes(t.status)).length;
          const batches = activityLabels(activity.tools);
          title.textContent = [
            batches[0] || (activity.tools.length && activity.tools.length + ' 次工具调用'),
            failures && failures + ' 项异常',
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
    row('status', record.waiting || record.running, (el) => {
      el.className = 'liveState';
      el.textContent = record.running ? (record.waiting || '正在生成…') : '暂无可显示的文字';
    });
  for (const el of old.values()) el.remove();
  if (follow) page.scrollTop = page.scrollHeight;
}
