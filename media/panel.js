'use strict';
const api = acquireVsCodeApi();
const $ = id => document.getElementById(id);
const post = (type, fields = {}) => api.postMessage({ type, ...fields });
let profile, busy, reply, pendingText = '';

function status(text = '', error = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', error);
}

$('config').onclick = $('connect').onclick = () => post('dashboard');
$('new').onclick = () => { $('question').value = ''; post('clear'); };
$('switcher').onchange = () => post('select', { id: $('switcher').value });
for (const prompt of $('prompts').querySelectorAll('button')) {
  prompt.onclick = () => {
    $('question').value = prompt.textContent + '：\n' + $('question').value;
    $('question').focus();
  };
}

function bubble(role, text) {
  $('empty').hidden = true;
  const container = document.createElement('article');
  container.className = role;
  const byline = document.createElement('div');
  byline.className = 'byline';
  byline.textContent = role === 'user' ? '你' : profile.model;
  const content = document.createElement('div');
  content.className = 'content';
  content.textContent = text;
  const copy = document.createElement('button');
  copy.textContent = '复制';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(content.textContent);
      copy.textContent = '已复制';
      setTimeout(() => { copy.textContent = '复制'; }, 1300);
    } catch { status('请选中文字并按 Ctrl+C 复制。'); }
  };
  byline.append(copy);
  container.append(byline, content);
  $('log').append(container);
  $('log').scrollTop = $('log').scrollHeight;
  return content;
}

function setBusy(mode) {
  busy = mode;
  $('switcher').disabled = !profile || !!mode;
  $('new').disabled = !!mode;
  $('send').disabled = !profile || (!!mode && mode !== 'send');
  $('send').classList.toggle('stop', mode === 'send');
  $('send').title = mode === 'send' ? '停止' : '发送';
  $('send').setAttribute('aria-label', $('send').title);
  if (mode === 'send') status('正在等待回复…');
  if (!mode) { pendingText = ''; reply = undefined; }
}

$('question').onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!busy) $('composer').requestSubmit();
  }
};
$('composer').onsubmit = event => {
  event.preventDefault();
  if (busy === 'send') return post('stop');
  const text = $('question').value.trim();
  if (!profile || busy || !text) return;
  pendingText = text;
  $('question').value = '';
  bubble('user', text);
  reply = bubble('assistant', '');
  setBusy('send');
  post('send', { text, id: profile.id });
};

window.addEventListener('message', ({ data: { type, data } }) => {
  switch (type) {
    case 'state': {
      profile = data.profiles.find(item => item.id === data.active);
      const options = data.profiles.map(item => {
        const option = new Option(item.model, item.id);
        option.title = item.base;
        return option;
      });
      $('switcher').replaceChildren(...(profile ? options : [new Option('未配置模型', '')]));
      $('switcher').value = profile?.id || '';
      $('switcher').title = profile ? profile.base + ' · 切换会清空对话' : '请先连接模型';
      $('connect').hidden = !!profile;
      $('prompts').hidden = !profile;
      $('welcome').textContent = profile ? '今晚想聊点什么？' : '欢迎使用安眠曲';
      $('intro').textContent = profile ? '选中代码后右键引用，或从下方开始。' : '连接一个本地或远程模型，开始对话。';
      $('log').replaceChildren();
      $('empty').hidden = false;
      for (const m of data.messages) bubble(m.role, m.content);
      status();
      setBusy(busy);
      break;
    }
    case 'selection':
      $('question').value += ($('question').value ? '\n' : '') + data;
      $('question').focus();
      break;
    case 'busy': setBusy(data); break;
    case 'token': {
      if (!reply) break;
      status();
      const log = $('log');
      const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 50;
      reply.append(data);
      if (follow) log.scrollTop = log.scrollHeight;
      break;
    }
    case 'error':
      if (reply) {
        reply.append('\n[本轮未加入上下文]');
        if (!$('question').value) $('question').value = pendingText;
      }
      $('switcher').value = profile?.id || '';
      status(data, true);
      break;
  }
});
post('ready');
