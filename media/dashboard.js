'use strict';
const api = acquireVsCodeApi();
const $ = id => document.getElementById(id);
const post = (type, fields = {}) => api.postMessage({ type, ...fields });
let profiles = [], active, editing, busy;
let native = { running: false, starting: false, ids: [], info: '未启动', requests: 0 };
// Set preserves click order, unlike querySelectorAll(':checked') which follows DOM order.
let selected = new Set();

function renderNative() {
  const locked = native.running || native.starting;
  $('native').hidden = profiles.length === 0;
  $('nativeBadge').hidden = !native.running;
  $('nativeStart').hidden = locked;
  $('nativeStop').hidden = !locked;
  $('nativeStop').textContent = native.starting ? '取消启动' : '停止网关';
  $('nativeStart').disabled = !!busy || locked || !selected.size;
  $('nativeStatus').textContent = native.starting ? '准备启动…' : native.info +
    (native.running ? ` · ${native.requests} 次转发 · 请保持主窗口开启` : '');
  const first = selected.values().next().value;
  for (const input of $('nativeList').querySelectorAll('input')) {
    input.disabled = locked;
    input.parentElement.querySelector('.tier').hidden = input.value !== first;
  }
  for (const control of $('library').querySelectorAll('button, input, select')) control.disabled = !!busy || locked;
  $('key').disabled = !!busy || locked || $('forget').checked;
}

function nativeList(preserve = false) {
  $('nativeList').replaceChildren();
  if (native.running) selected = new Set(native.ids);
  else if (!preserve) selected = new Set(active ? [active] : []);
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
    label.append(input, node('strong', item.model), node('span', '辅助任务', 'tier'), node('small', item.base));
    $('nativeList').append(label);
  }
  renderNative();
}

$('nativeStart').onclick = () => { status(); post('nativeStart', { ids: [...selected] }); };
$('nativeStop').onclick = () => post('nativeStop');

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
    status();
  };
}
$('toChat').onclick = () => post('chat');

function keyHint() {
  const reuse = editing?.hasKey && $('base').value.trim() === editing.base;
  $('forgetRow').hidden = !reuse;
  $('key').placeholder = reuse ? '留空保留已存密钥' : '无需鉴权时留空';
  $('key').disabled = $('forget').checked || !!busy;
  $('models').hidden = true;
  const presets = [...document.querySelectorAll('[data-base]')];
  const selected = presets.find(el => el.dataset.base === $('base').value)?.dataset.base || '';
  for (const button of presets) button.setAttribute('aria-pressed', String(button.dataset.base === selected));
}

function showForm(show, entry) {
  editing = entry;
  $('catalog').hidden = show;
  $('settings').hidden = !show;
  $('cancel').hidden = !profiles.length;
  $('formTitle').textContent = entry ? '编辑模型' : profiles.length ? '添加模型' : '连接第一个模型';
  $('base').value = entry?.base || '';
  $('model').value = entry?.model || '';
  $('key').value = '';
  $('forget').checked = false;
  keyHint();
  status();
}

for (const preset of document.querySelectorAll('[data-base]')) {
  preset.onclick = () => {
    $('base').value = preset.dataset.base;
    $('model').value = '';
    $('base').dispatchEvent(new Event('input'));
    $(preset.dataset.base ? 'key' : 'base').focus();
  };
}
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
    profile: { base: $('base').value, model: $('model').value, key: $('key').value },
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
    name.append(node('strong', entry.model), node('small', entry.base));
    const edit = node('button', '编辑');
    edit.onclick = () => showForm(true, entry);
    const remove = node('button', '删除', 'remove');
    remove.onclick = () => {
      if (remove.dataset.confirm) return post('remove', { id: entry.id });
      remove.textContent = '确认删除';
      remove.dataset.confirm = '1';
      setTimeout(() => { remove.textContent = '删除'; delete remove.dataset.confirm; }, 3500);
    };
    const use = node(selected ? 'span' : 'button', selected ? '使用中' : '切换', selected ? 'active' : 'primary');
    if (!selected) use.onclick = () => post('select', { id: entry.id });
    row.append(node('div', entry.model.slice(0, 1).toUpperCase(), 'avatar'), name, edit, remove, use);
    $('cards').append(row);
  }
}

function stats(data) {
  $('count').textContent = profiles.length;
  $('requests').textContent = data.requests;
  $('tokens').textContent = data.reports ? data.tokens.toLocaleString() : '—';
  $('latency').textContent = data.completed ? Math.round(data.firstMs / data.completed) + ' ms' : '—';
  $('completed').textContent = data.completed;
  $('reports').textContent = data.reports;
}

window.addEventListener('message', ({ data: { type, data } }) => {
  switch (type) {
    case 'state': {
      const keepForm = busy === 'select' && !$('settings').hidden;
      profiles = data.profiles;
      active = data.active;
      stats(data.stats);
      showCards();
      if (!keepForm) showForm(!profiles.length);
      nativeList(busy === 'select' && [...selected].every(id => profiles.some(p => p.id === id)));
      if (busy === 'save') status('已保存，点击「启动原生窗口」接入 Antigravity。');
      break;
    }
    case 'native': {
      const rebuild = data.running && !native.running;
      native = data;
      if (rebuild) nativeList();
      else renderNative();
      break;
    }
    case 'stats': stats(data); break;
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
      status(`模型列表可用 · ${data.elapsed} ms · 共 ${data.ids.length} 个模型`);
      break;
    }
    case 'error': status(data, true); break;
  }
});
post('ready');
