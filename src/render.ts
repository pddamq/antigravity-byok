import * as vscode from 'vscode';

const paths = {
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  history: 'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l4 2',
  star: 'M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3ZM19 2v6m-3-3h6',
  plus: 'M12 5v14M5 12h14',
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
      <button id="history">${icon('history')}找回对话</button>
      <button data-page="guide">${icon('book')}使用指南</button>
    </nav>
  </aside>
  <main class="workspace"><div class="wrap">
    <header class="hero">
      <div class="eyebrow">${icon('star')} LULLABY &nbsp; / &nbsp; CONSOLE</div>
      <h1>原生 Agent 网关</h1>
      <p>在当前工作区使用自己的 API。</p>
    </header>
    <section class="updates" aria-label="GitHub 版本更新">
      <div class="row">
        <small id="version">安眠曲</small>
        <button type="button" id="checkUpdate">${icon('refresh')}检查更新</button>
        <button type="button" id="releases">GitHub 发布页 ↗</button>
      </div>
      <small id="updateStatus" role="status"></small>
      <button type="button" class="primary" id="downloadUpdate" hidden>下载新版 VSIX ↗</button>
      <label><input type="checkbox" id="autoUpdate"> 每天自动检查 GitHub 更新</label>
    </section>
    <section class="surface native" id="native">
      <div class="sectionTitle"><h2 id="switchTitle">本次使用自定义 API</h2>
        <button id="gatewaySwitch" type="button" role="switch" aria-checked="false" aria-labelledby="switchTitle" aria-describedby="nativeStatus" disabled></button>
      </div>
      <small id="nativeStatus" role="status">请先保存一个模型</small>
      <button id="recoverOfficial" type="button" title="官方面板空白或缺少消息时，确认后重启扩展宿主">${icon('refresh')}恢复官方服务</button>
      <p id="nativeHint" hidden>勾选模型后打开开关，原生 Agent 面板会刷新。首个勾选的模型也用于辅助任务。</p>
      <div id="nativeList"></div>
      <div id="probeProgress" hidden><small id="probeInfo" role="status"></small><button id="cancelProbe" type="button">取消检测</button></div>
    </section>
    <footer id="status" role="status"></footer>
    <section id="library">
      <div id="catalog" hidden>
        <div class="sectionTitle"><h2>我的模型</h2><button id="add" class="primary">${icon('plus')}添加模型</button></div>
        <p class="probeHint">检测会发送最多两次可能计费的模拟请求。不会执行真实工具或发送项目内容。</p>
        <div id="cards"></div>
      </div>
      <form id="settings" class="surface">
        <div class="sectionTitle"><h2 id="formTitle">连接第一个模型</h2></div>
        <div class="presets">
          <button type="button" id="openai" data-base="https://api.openai.com/v1">OpenAI</button>
          <button type="button" id="openaiResponses" data-protocol="responses" data-base="https://api.openai.com/v1">Responses</button>
          <button type="button" id="anthropic" data-protocol="anthropic" data-base="https://api.anthropic.com/v1">Anthropic</button>
          <button type="button" data-base="https://api.deepseek.com/v1">DeepSeek</button>
          <button type="button" data-base="https://openrouter.ai/api/v1">OpenRouter</button>
          <button type="button" id="ollama" data-base="http://127.0.0.1:11434/v1">Ollama</button>
          <button type="button" data-base="">自定义</button>
        </div>
        <label for="protocol">接口协议 <small>Protocol</small></label>
        <select id="protocol">
          <option value="chat">OpenAI Chat Completions</option>
          <option value="responses">OpenAI Responses API</option>
          <option value="anthropic">Anthropic Messages</option>
        </select>
        <small id="protocolHint"></small>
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
        <div id="limitRow" hidden>
          <label for="limit">最大输出 Token <small>可选</small></label>
          <input id="limit" type="number" min="1" step="1">
        </div>
        <div class="actions"><small>${icon('shield')}密钥由编辑器加密保存</small>
          <button type="button" id="cancel">取消</button>
          <button type="submit" class="primary" id="save">保存并设为默认 ${icon('arrow')}</button></div>
      </form>
    </section>
    <section id="guide" class="surface" hidden>
      <h2>快速上手</h2>
      <h3>01　连接服务</h3><p>按服务商接口选择 Chat Completions、Responses 或 Anthropic Messages。填入包含版本号的 Base URL，例如 https://api.anthropic.com/v1。中转服务请按实际协议选择，不要只看模型名。</p>
      <h3>02　选择模型</h3><p>填写密钥，点击「获取列表」或直接输入模型 ID，保存后勾选要提供给原生 Agent 的模型。默认模型会预先勾选。</p>
      <h3>能力检测</h3><p>「获取列表」只检查目录。「检测能力」会验证流式响应、函数参数和结果回传。通过结果缓存 24 小时，其他结果缓存 10 分钟，可手动重新检测。首包指收到首个正文或工具片段的耗时。平均速率包含请求等待时间，仅在上游返回用量时显示。</p>
      <h3>03　原对话续聊</h3><p>等任务完成后切换。安眠曲会尝试在原生面板重开当前会话。若旧模型不可用，在原对话中选择新模型；若面板为空，点「找回对话」按标题或 ID 选择。继续发送会让新服务收到已有上下文。</p>
      <h3>04　恢复默认</h3><p>关闭开关只恢复原地址一次。代理期间有请求时，建议保存工作并选择「重启扩展宿主并恢复」，让本机官方后端重新读取历史。此操作会中断当前窗口的其他扩展任务。面板空白或缺少消息时，请勿继续发送，点击「恢复官方服务」。</p>
    </section>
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
