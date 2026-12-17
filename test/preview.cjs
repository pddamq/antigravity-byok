// Local visual smoke test: the same markup, scripts and styles, with no API or SecretStorage access.
const http = require('node:http');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const load = Module._load;
Module._load = function(name, ...args) {
  return name === 'vscode' ? { Uri: { joinPath: (base, child) => base + '/' + child } } : load.call(this, name, ...args);
};
const { render } = require('../out/render');
Module._load = load;
const web = { cspSource: "'self'", asWebviewUri: uri => uri };
const mock = `<script nonce="preview">const acquireVsCodeApi = () => ({ postMessage({type}) {
  if(type === 'ready') window.postMessage({type:'state',data:{profiles:[],messages:[],stats:{requests:0,completed:0,reports:0}}},location.origin);
  else if(type === 'chat') location.href='/chat';
  else if(type === 'dashboard') location.href='/';
  else window.postMessage({type:'error',data:'仅预览界面，请在插件内操作。'},location.origin);
} });</script>`;
const serve = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/chat') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(render(web, '/media', 'preview', req.url === '/').replace('<script nonce=', mock + '<script nonce='));
  }
  if (/^\/media\/(panel\.css|panel\.js|dashboard\.js|moon\.svg|night\.svg)$/.test(req.url)) {
    const types = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
    res.setHeader('Content-Type', types[req.url.split('.').pop()]);
    return res.end(readFileSync(__dirname + '/..' + req.url));
  }
  res.writeHead(404).end();
});
serve.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + serve.address().port));
setTimeout(() => serve.close(), 300000).unref();
