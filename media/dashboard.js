'use strict';
const api = acquireVsCodeApi();
const $ = id => document.getElementById(id);
const post = (type, fields = {}) => api.postMessage({ type, ...fields });
const protocols = {
  chat: ['Chat Completions', '/chat/completions', 'Bearer'],
  responses: ['Responses', '/responses', 'Bearer'],
  anthropic: ['Messages', '/messages', 'x-api-key']
};
let profiles = [], active, editing, busy;
let results = {}, probing;
const verdict = { agent: 'Agent 可用', text: '仅返回文本', partial: '工具验证未通过', error: '检测异常' };
let native = { running: false, starting: false, ids: [], info: '未启动', requests: 0 };
// Set preserves click order, unlike querySelectorAll(':checked') which follows DOM order.
let selected = new Set();

function renderNative() {
  const locked = native.running || native.starting || native.stopping;
  const toggle = $('gatewaySwitch');
  $('recoverOfficial').hidden = !!locked;
  $('recoverOfficial').disabled = !!busy;
  $('history').disabled = !!native.starting || !!native.stopping;
  const editingProfile = !$('settings').hidden;
  toggle.disabled = !!native.stopping || (!locked && (!!busy || !selected.size || editingProfile));
  toggle.setAttribute('aria-checked', String(!!(native.running || native.starting)));
  toggle.title = native.starting ? '取消启动' : native.running ? '关闭自定义 API' : '启用自定义 API';
  $('nativeHint').hidden = locked || !profiles.length || editingProfile;
  $('nativeList').hidden = !locked && (!profiles.length || editingProfile);
  $('nativeStatus').textContent = native.stopping ? '正在恢复原设置…' : native.starting ? '正在连接本机服务…' :
    native.running ? `${native.info} · ${native.requests} 次转发` :
    !profiles.length ? '请先保存一个模型' : editingProfile ? '请先保存或取消编辑' :
    !selected.size ? '请选择至少一个模型' : native.info;
  const first = selected.values().next().value;
  for (const input of $('nativeList').querySelectorAll('input')) {
    input.disabled = !!busy || locked;
    input.parentElement.querySelector('.tier').hidden = input.value !== first;
  }
  for (const control of $('library').querySelectorAll('button, input, select')) control.disabled = !!busy || locked;
  $('key').disabled = !!busy || locked || $('forget').checked;
  $('probeProgress').hidden = !probing;
  $('probeInfo').textContent = probing ? `检测中 · ${profiles.find(p => p.id === probing)?.model ?? ''}` : '';
}

function renderProbes() {
  for (const el of document.querySelectorAll('[data-probe]')) {
    const id = el.dataset.probe;
    const result = results[id];
    const expired = result && Date.now() - result.checkedAt >= (result.status === 'agent' ? 86400000 : 600000);
    const kind = probing === id ? 'testing' : expired ? 'expired' : result?.status;
    el.dataset.kind = kind || 'unknown';
    const label = kind === 'testing' ? '检测中…' : expired ? '已过期' : verdict[kind] || '未检测';
    const details = [];
    if (result && !expired && kind !== 'testing') {
      details.push(result.detail);
      if (result.status !== 'error') details.push(result.stream ? 'SSE' : '未确认 SSE');
      if (result.firstMs != null) details.push(`首包 ${result.firstMs} ms`);
      if (result.tokensPerSecond != null) details.push(`平均 ${result.tokensPerSecond} tok/s`);
      details.push(new Date(result.checkedAt).toLocaleString());
    }
    el.title = details.join(' · ');
    el.textContent = el.classList.contains('probeDetails') ? el.title : label;
    if (el.tagName === 'BUTTON') el.textContent = result ? '重新检测' : '检测能力';
  }
}

function indicator(entry, tag = 'span', className = 'probeBadge') {
  const el = node(tag, '', className);
  el.dataset.probe = entry.id;
  return el;
}

// Only age existing badges; never make background requests on a timer.
setInterval(renderProbes, 60000);

function nativeList() {
  $('nativeList').replaceChildren();
  if (native.running) selected = new Set(native.ids);
  else selected = new Set(active ? [active] : []);
  const ordered = [...profiles].sort((a, b) => Number(b.id === active) - Number(a.id === active));
  for (const item of ordered) {
    const label = node('label', '');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = item.id;
    input.checked = selected.has(item.id);
    input.onchange = () => {
      if (input.checked) selected.add(item.id);
      else selected.delete(item.id);
      renderNative();
    };
    label.append(input, node('strong', item.model), node('span', '辅助任务', 'tier'), indicator(item), node('small', `${protocols[item.protocol][0]} · ${item.base}`));
    $('nativeList').append(label);
  }
  renderNative();
  renderProbes();
}

$('cancelProbe').onclick = () => post('cancelProbe');
$('history').onclick = () => post('history');
$('recoverOfficial').onclick = () => { status(); post('recoverOfficial'); };
$('checkUpdate').onclick = () => post('checkUpdate');
$('releases').onclick = () => post('releases');
$('downloadUpdate').onclick = () => post('downloadUpdate');
$('autoUpdate').onchange = () => post('autoUpdate', { enabled: $('autoUpdate').checked });

function renderUpdate(data) {
  $('version').textContent = `安眠曲 v${data.current}`;
  $('autoUpdate').checked = data.auto;
  $('checkUpdate').disabled = data.checking;
  $('checkUpdate').classList.toggle('spin', data.checking);
  $('updateStatus').textContent = data.checking ? '正在检查 GitHub…' : data.message || '';
  $('updateStatus').className = data.error ? 'error' : data.available ? 'available' : '';
  $('downloadUpdate').hidden = data.checking || !data.canDownload;
}
$('gatewaySwitch').onclick = () => {
  status();
  if (native.running || native.starting) post('nativeStop');
  else post('nativeStart', { ids: [...selected] });
};

function status(text = '', error = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', error);
}

for (const tab of document.querySelectorAll('[data-page]')) {
  tab.onclick = () => {
    for (const button of document.querySelectorAll('[data-page]')) {
      button.setAttribute('aria-current', button === tab ? 'page' : 'false');
      $(button.dataset.page).hidden = button !== tab;
    }
    renderNative();
    status();
  };
}

function keyHint() {
  const reuse = editing?.hasKey && $('base').value.trim() === editing.base;
  $('forgetRow').hidden = !reuse;
  $('key').placeholder = reuse ? '留空保留已存密钥' : '无需鉴权时留空';
  $('key').disabled = $('forget').checked || !!busy;
  $('models').hidden = true;
  const presets = [...document.querySelectorAll('[data-base]')];
  const protocol = $('protocol').value;
  const preset = presets.find(el => el.dataset.base === $('base').value && (el.dataset.protocol || 'chat') === protocol);
  for (const button of presets) button.setAttribute('aria-pressed', String(preset ? button === preset : !button.dataset.base));
  const [, path, auth] = protocols[protocol];
  $('protocolHint').textContent = `POST ${path} · ${auth}`;
  $('limitRow').hidden = protocol === 'chat';
  $('limit').placeholder = protocol === 'anthropic' ? '默认上限 8192' : '默认跟随 Agent 请求';
  $('base').placeholder = protocol === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1';
}

function showForm(show, entry) {
  editing = entry;
  $('catalog').hidden = show;
  $('settings').hidden = !show;
  $('cancel').hidden = !profiles.length;
  $('formTitle').textContent = entry ? '编辑模型' : profiles.length ? '添加模型' : '连接第一个模型';
  $('base').value = entry?.base || '';
  $('protocol').value = entry?.protocol || 'chat';
  $('limit').value = entry?.maxOutputTokens ?? '';
  $('model').value = entry?.model || '';
  $('key').value = '';
  $('forget').checked = false;
  keyHint();
  renderNative();
  status();
}

for (const preset of document.querySelectorAll('[data-base]')) {
  preset.onclick = () => {
    $('protocol').value = preset.dataset.protocol || 'chat';
    $('limit').value = '';
    $('base').value = preset.dataset.base;
    $('model').value = '';
    $('base').dispatchEvent(new Event('input'));
    $(preset.dataset.base ? 'key' : 'base').focus();
  };
}
$('protocol').onchange = () => {
  $('limit').value = '';
  keyHint();
  status();
};
$('base').oninput = () => {
  $('key').value = '';
  $('forget').checked = false;
  keyHint();
  status();
};
$('forget').onchange = () => { $('key').value = ''; keyHint(); };
$('key').oninput = () => { $('models').hidden = true; status(); };
$('add').onclick = () => showForm(true);
$('cancel').onclick = () => showForm(false);

function submitProfile(type) {
  if (busy || !$('base').reportValidity()) return;
  post(type, {
    id: editing?.id,
    profile: { base: $('base').value, model: $('model').value, key: $('key').value,
      protocol: $('protocol').value, maxOutputTokens: $('limit').value ? Number($('limit').value) : undefined },
    forget: $('forget').checked
  });
}
$('fetch').onclick = () => submitProfile('models');
$('settings').onsubmit = event => { event.preventDefault(); submitProfile('save'); };
$('models').onchange = () => { $('model').value = $('models').value; };

function node(tag, text, className = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

function showCards() {
  $('cards').replaceChildren();
  for (const entry of profiles) {
    const selected = active === entry.id;
    const row = node('article', '', 'surface card' + (selected ? ' selected' : ''));
    const name = node('div', '', 'identity');
    name.append(node('strong', entry.model), node('small', `${protocols[entry.protocol][0]} · ${entry.base}`),
      indicator(entry), indicator(entry, 'small', 'probeDetails'));
    const probe = indicator(entry, 'button', 'probe');
    probe.onclick = () => { status(); post('probe', { id: entry.id }); };
    const edit = node('button', '编辑');
    edit.onclick = () => showForm(true, entry);
    const remove = node('button', '删除', 'remove');
    remove.onclick = () => {
      if (remove.dataset.confirm) return post('remove', { id: entry.id });
      remove.textContent = '确认删除';
      remove.dataset.confirm = '1';
      setTimeout(() => { remove.textContent = '删除'; delete remove.dataset.confirm; }, 3500);
    };
    const use = node(selected ? 'span' : 'button', selected ? '默认模型' : '设为默认', selected ? 'active' : 'primary');
    if (!selected) use.onclick = () => post('select', { id: entry.id });
    row.append(node('div', entry.model.slice(0, 1).toUpperCase(), 'avatar'), name, edit, probe, remove, use);
    $('cards').append(row);
  }
}

window.addEventListener('message', ({ data: { type, data } }) => {
  switch (type) {
    case 'update': renderUpdate(data); break;
    case 'state': {
      profiles = data.profiles;
      active = data.active;
      results = data.results || {};
      probing = data.probing;
      showCards();
      showForm(!profiles.length);
      nativeList();
      if (busy === 'save') {
        status('已保存。打开上方开关即可在当前工作区使用。');
        $('native').scrollIntoView?.({ block: 'nearest' });
      }
      break;
    }
    case 'probes':
      results = data.results;
      probing = data.probing;
      renderProbes();
      renderNative();
      break;
    case 'native': {
      const rebuild = data.running && !native.running;
      native = data;
      if (rebuild) nativeList();
      else renderNative();
      break;
    }
    case 'busy':
      busy = data;
      renderNative();
      $('fetch').classList.toggle('spin', busy === 'models');
      if (busy === 'models') status('正在获取模型列表…');
      break;
    case 'models': {
      const picker = $('models');
      picker.replaceChildren(...data.ids.map(id => new Option(id, id)));
      picker.hidden = false;
      if (data.ids.includes($('model').value)) picker.value = $('model').value;
      else $('model').value = picker.value;
      status(`目录可用 · ${data.elapsed} ms · ${data.ids.length} 个模型。工具能力需另行检测。`);
      break;
    }
    case 'error': status(data, true); break;
  }
});
post('ready');
