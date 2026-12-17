import * as vscode from 'vscode';

const paths = {
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  star: 'M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3ZM19 2v6m-3-3h6',
  plus: 'M12 5v14M5 12h14',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  shield: 'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  refresh: 'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
};
const icon = (name: keyof typeof paths) => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;

function dashboard(logo: string) {
  return `<aside>
    <div class="brand">${logo}<div>安眠曲<small>LULLABY</small></div></div>
    <nav>
      <button data-page="library" aria-current="page">${icon('grid')}模型管理</button>
      <button data-page="guide">${icon('book')}使用指南</button>
    </nav>
    <small class="version">安眠曲 &nbsp; / &nbsp; v0.4.0</small>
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
          <button type="submit" class="primary" id="save">保存并设为默认 ${icon('arrow')}</button></div>
      </form>
    </section>
    <section id="guide" class="surface" hidden>
      <h2>快速上手</h2>
      <h3>01　连接服务</h3><p>选择预设或填写兼容 OpenAI Chat Completions 的 Base URL。远程接口使用 HTTPS，本机 Ollama 可用 http://127.0.0.1:11434/v1。</p>
      <h3>02　选择模型</h3><p>填写密钥，点击「获取列表」或直接输入模型 ID，保存后勾选要提供给原生 Agent 的模型。默认模型会预先勾选。</p>
      <h3>03　使用原生 Agent</h3><p>勾选模型，点击「启动原生窗口」。保持主窗口开启，在新窗口中使用 Antigravity 原生模型选择器。模型需支持流式工具调用。关闭新窗口后网关自动停止。</p>
      <h3>04　更换接口</h3><p>先保存工作并退出原生窗口，再编辑接口并重新启动。点击「停止网关」只会断开转发，不会关闭编辑器。</p>
    </section>
    <footer id="status" role="status"></footer>
  </div></main>`;
}

export function render(web: vscode.Webview, media: vscode.Uri, nonce: string) {
  const uri = (name: string) => web.asWebviewUri(vscode.Uri.joinPath(media, name));
  const logo = `<span class="logo"><img src="${uri('moon.svg')}" alt=""></span>`;
  return `<!doctype html>
<html lang="zh-CN"><head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; img-src ${web.cspSource}; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="${uri('panel.css')}">
  <title>安眠曲</title>
</head>
<body>
  ${dashboard(logo)}
  <script nonce="${nonce}" src="${uri('dashboard.js')}"></script>
</body></html>`;
}
