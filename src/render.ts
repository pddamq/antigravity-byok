import * as vscode from 'vscode';

const paths = {
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  chart: 'M4 20V11M12 20V4M20 20V8',
  chat: 'M6 4h12q3 0 3 3v9q0 3-3 3H9l-6 3V7q0-3 3-3ZM8 10h8m-8 4h5',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  star: 'M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3ZM19 2v6m-3-3h6',
  plus: 'M12 5v14M5 12h14',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  cube: 'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  shield: 'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  refresh: 'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
  up: 'M12 20V4M5 11l7-7 7 7',
  code: 'm7 6-6 6 6 6m10-12 6 6-6 6m-3-15-4 18',
  check: 'm4 12 5 5L20 6'
};
const icon = (name: keyof typeof paths) => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;

function dashboard(logo: string) {
  return `<aside>
    <div class="brand">${logo}<div>安眠曲<small>LULLABY</small></div></div>
    <nav>
      <button data-page="library" aria-current="page">${icon('grid')}模型管理</button>
      <button data-page="usage">${icon('chart')}使用统计</button>
      <button data-page="guide">${icon('book')}使用指南</button>
    </nav>
    <button class="toChat" id="toChat">${icon('chat')}独立聊天${icon('arrow')}</button>
    <small class="version">安眠曲 &nbsp; / &nbsp; v0.3.1</small>
  </aside>
  <main class="workspace"><div class="wrap">
    <header class="hero">
      <div class="eyebrow">${icon('star')} LULLABY &nbsp; / &nbsp; CONSOLE</div>
      <h1>原生 Agent 网关</h1>
      <p>选择模型，用自己的 API 启动反重力。</p>
    </header>
    <section class="surface native" id="native" hidden>
      <div class="sectionTitle"><h2>Antigravity 原生窗口</h2><span class="active" id="nativeBadge" hidden>运行中</span></div>
      <p>勾选要出现在新窗口里的模型。第一个勾选的模型也用于辅助任务。</p>
      <div id="nativeList"></div>
      <div class="actions"><small id="nativeStatus" role="status">未启动</small>
        <button id="nativeStart" class="primary">${icon('bolt')}启动原生窗口</button>
        <button id="nativeStop" hidden>停止网关</button>
      </div>
    </section>
    <h3>独立聊天统计</h3>
    <section class="metrics" aria-label="独立聊天统计">
      <div>${icon('cube')}<span>已存模型</span><strong id="count">0</strong></div>
      <div>${icon('chat')}<span>对话请求</span><strong id="requests">0</strong></div>
      <div>${icon('bolt')}<span>累计 Token</span><strong id="tokens">—</strong></div>
      <div>${icon('clock')}<span>平均首字</span><strong id="latency">—</strong></div>
    </section>
    <section id="library">
      <div id="catalog" hidden>
        <div class="sectionTitle"><h2>我的模型</h2><button id="add" class="primary">${icon('plus')}添加模型</button></div>
        <div id="cards"></div>
      </div>
      <form id="settings" class="surface">
        <div class="sectionTitle"><h2 id="formTitle">连接第一个模型</h2><small>Chat Completions</small></div>
        <div class="presets">
          <button type="button" id="openai" data-base="https://api.openai.com/v1">OpenAI</button>
          <button type="button" data-base="https://api.deepseek.com/v1">DeepSeek</button>
          <button type="button" data-base="https://openrouter.ai/api/v1">OpenRouter</button>
          <button type="button" id="ollama" data-base="http://127.0.0.1:11434/v1">Ollama</button>
          <button type="button" data-base="">自定义</button>
        </div>
        <div class="fields">
          <div><label for="base">接口地址 <small>Base URL</small></label>
            <input id="base" type="url" autocomplete="off" placeholder="https://api.example.com/v1" required></div>
          <div><label for="key">访问密钥 <small>API Key</small></label>
            <input type="password" id="key" autocomplete="off" placeholder="无需鉴权时留空">
            <label id="forgetRow" hidden><input id="forget" type="checkbox"> 删除已保存的密钥</label></div>
        </div>
        <label for="model">模型名称 <small>Model ID</small></label>
        <div class="row"><input id="model" placeholder="手动输入，或获取模型列表" required>
          <button type="button" id="fetch">${icon('refresh')}获取列表</button></div>
        <select id="models" aria-label="可用模型列表" hidden></select>
        <div class="actions"><small>${icon('shield')}密钥由编辑器加密保存</small>
          <button type="button" id="cancel">取消</button>
          <button type="submit" class="primary" id="save">保存并使用 ${icon('arrow')}</button></div>
      </form>
    </section>
    <section id="usage" class="surface" hidden>
      <h2>独立聊天用量</h2><p>仅统计安眠曲侧栏，不含原生窗口。重载窗口后清零。</p>
      <dl><dt>成功完成</dt><dd id="completed"></dd><dt>包含 Token 数据的回复</dt><dd id="reports"></dd></dl>
      <p>累计 Token 仅汇总接口返回的 usage.total_tokens，未上报时显示「—」。平均首字为成功请求到首段正文的平均耗时。</p>
    </section>
    <section id="guide" class="surface" hidden>
      <h2>快速上手</h2>
      <h3>01　连接服务</h3><p>选择预设或填写兼容 OpenAI Chat Completions 的 Base URL。远程接口使用 HTTPS，本机 Ollama 可用 http://127.0.0.1:11434/v1。</p>
      <h3>02　选择模型</h3><p>填写密钥，点击「获取列表」测试 /models 接口，或直接输入模型 ID。保存或切换模型会清空对话上下文。</p>
      <h3>03　使用原生 Agent</h3><p>勾选模型，点击「启动原生窗口」。保持主窗口开启，在新窗口中使用 Antigravity 原生模型选择器。模型需支持流式工具调用。关闭新窗口后网关自动停止。</p>
      <h3>04　独立聊天</h3><p>点击「独立聊天」，或选中代码后右键选择「安眠曲: 引用选中代码提问」。这条路径不使用原生 Agent。</p>
    </section>
    <footer id="status" role="status"></footer>
  </div></main>`;
}

function chat(logo: string) {
  return `<header class="bar">${logo}<strong>安眠曲</strong>
    <button id="config" title="打开模型控制台">${icon('grid')}控制台</button>
    <button id="new" title="清空对话" aria-label="新对话">${icon('plus')}</button>
  </header>
  <main id="chat">
    <div id="log" role="log"></div>
    <div id="empty">
      <div class="sky"></div>
      <h2 id="welcome">欢迎使用安眠曲</h2>
      <p id="intro">连接一个本地或远程模型，开始对话。</p>
      <button class="primary" id="connect">${icon('plus')}连接模型</button>
      <div id="prompts" hidden>
        <button>${icon('code')}解释这段代码</button><button>${icon('check')}编写单元测试</button>
      </div>
    </div>
    <footer id="status" role="status"></footer>
    <form id="composer">
      <textarea id="question" rows="4" aria-label="问题" placeholder="输入问题，Shift + Enter 换行"></textarea>
      <div class="row"><select id="switcher" aria-label="切换模型并清空对话"></select>
        <button id="send" class="primary" aria-label="发送" title="发送">${icon('up')}</button></div>
    </form>
  </main>`;
}

export function render(web: vscode.Webview, media: vscode.Uri, nonce: string, isDashboard: boolean) {
  const uri = (name: string) => web.asWebviewUri(vscode.Uri.joinPath(media, name));
  const logo = `<span class="logo"><img src="${uri('moon.svg')}" alt=""></span>`;
  const page = isDashboard ? 'dashboard' : 'panel';
  return `<!doctype html>
<html lang="zh-CN"><head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; img-src ${web.cspSource}; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="${uri('panel.css')}">
  <title>安眠曲</title>
</head>
<body data-view="${page}">
  ${isDashboard ? dashboard(logo) : chat(logo)}
  <script nonce="${nonce}" src="${uri(page + '.js')}"></script>
</body></html>`;
}
