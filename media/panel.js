// media/panel.js
const vscode = acquireVsCodeApi();
const codeEl = document.getElementById('code');
const statusEl = document.getElementById('status');
const explanationEl = document.getElementById('explanation');
const followupEl = document.getElementById('followup');
const retryEl = document.getElementById('retry');
const inputEl = document.getElementById('question');
const askBtn = document.getElementById('ask');

window.addEventListener('message', (event) => {
  const msg = event.data;
  switch (msg.type) {
    case 'code':
      codeEl.textContent = msg.code;
      explanationEl.innerHTML = '';
      followupEl.style.display = 'none';
      retryEl.style.display = 'none';
      break;
    case 'start':
      statusEl.textContent = '思考中…';
      statusEl.className = 'status';
      retryEl.style.display = 'none';
      break;
    case 'render':
      statusEl.textContent = '';
      explanationEl.innerHTML = msg.html;
      break;
    case 'done':
      statusEl.textContent = '';
      followupEl.style.display = 'block';
      break;
    case 'needConfig':
      statusEl.textContent = msg.message;
      statusEl.className = 'error';
      explanationEl.innerHTML = '<button id="openSettings">去设置</button>';
      document.getElementById('openSettings').onclick = () => vscode.postMessage({ type: 'openSettings' });
      break;
    case 'error':
      statusEl.textContent = msg.message;
      statusEl.className = 'error';
      retryEl.style.display = 'inline-block';
      break;
  }
});

askBtn.onclick = () => {
  const q = inputEl.value.trim();
  if (q) { vscode.postMessage({ type: 'followup', question: q }); inputEl.value = ''; }
};

retryEl.onclick = () => vscode.postMessage({ type: 'retry' });
