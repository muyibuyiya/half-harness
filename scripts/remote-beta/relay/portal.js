const $ = (s) => document.querySelector(s);
const last = localStorage.getItem('hh-last-v2');
const remembered =
  /^\/read\/[a-zA-Z0-9_-]{43}$/.test(last) && localStorage.getItem('hh-host-v2:' + last);
if (remembered && !new URLSearchParams(location.search).has('pair')) location.replace(last);
const ticket =
  /^\/read\/[a-zA-Z0-9_-]{43}#pin=[a-zA-Z0-9_-]{43}&host=[a-zA-Z0-9_-]{43}&pk=[a-zA-Z0-9_-]{87}$/;
$('main').innerHTML = `<header>Half Harness <small>REMOTE BETA</small></header>
<section id="pairing">
<img src="/icon192.png" width="62" height="62" alt="">
<h1>连接电脑</h1>
<div>在电脑端打开「设置 → 运行环境」，开启远程控制后，扫描配对二维码。</div>
<button id="scan">扫描二维码</button>
<div id="camera" hidden><video muted playsinline></video><button id="cancel">取消扫描</button></div>
<div id="status" role="status"></div>
<details><summary>使用配对链接</summary><form>
<input aria-label="配对链接" placeholder="粘贴电脑上的一次性配对链接" type="url" required autocomplete="off" spellcheck="false">
<button>继续</button></form></details>
<a id="resume" hidden>返回上次连接的电脑</a>
<footer>仅限已登记的测试电脑 · 相机画面在本机识别</footer></section>`;
if (remembered) {
  $('#resume').hidden = false;
  $('#resume').href = last;
}
const video = $('video'),
  status = $('#status');
let generation = 0,
  stream,
  timer;
function stop() {
  generation++;
  clearTimeout(timer);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  $('#scan').hidden = false;
  $('#camera').hidden = true;
}
function connect(text) {
  let url;
  try {
    url = new URL(text.trim());
  } catch {}
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.origin !== location.origin ||
    !ticket.test(url.pathname + url.hash)
  ) {
    status.textContent = '请使用 Half Harness 电脑端生成的 Beta 配对链接。';
    return;
  }
  stop();
  $('input').value = '';
  location.replace(url.origin + url.pathname + url.hash);
}
$('form').onsubmit = (e) => {
  e.preventDefault();
  connect($('input').value);
};
$('#cancel').onclick = stop;
window.addEventListener('pagehide', stop);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
});
$('#scan').onclick = async () => {
  stop();
  const current = generation;
  $('#camera').hidden = false;
  $('#scan').hidden = true;
  status.textContent = '';
  try {
    const media = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    if (generation !== current) {
      media.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = media;
    video.srcObject = stream;
    await video.play();
    const { default: decode } = await import('jsqr');
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    canvas.width = canvas.height = 640;
    function frame() {
      if (current !== generation) return;
      const w = video.videoWidth,
        h = video.videoHeight,
        size = Math.min(w, h);
      if (size) {
        ctx.drawImage(video, (w - size) / 2, (h - size) / 2, size, size, 0, 0, 640, 640);
        const result = decode(ctx.getImageData(0, 0, 640, 640).data, 640, 640, {
          inversionAttempts: 'dontInvert',
        });
        if (result) {
          stop();
          connect(result.data);
          return;
        }
      }
      timer = setTimeout(frame, 180);
    }
    frame();
  } catch {
    if (current !== generation) return;
    stop();
    $('details').open = true;
    status.textContent = '无法使用相机，请粘贴配对链接。';
  }
};
