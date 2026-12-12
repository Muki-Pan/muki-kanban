/** Minimal Owner Console — credentials + pending approvals (02A / 02C D-6). No full dashboard. */
export function ownerConsoleHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Waterfall · Owner</title>
  <style>
    :root {
      --bg: #0f1419;
      --panel: #1a222c;
      --text: #e7ecf1;
      --muted: #8b9aab;
      --accent: #3d9a7a;
      --danger: #c45c5c;
      --line: #2a3542;
      --warn: #c9a227;
      font-family: "IBM Plex Sans", "Source Sans 3", "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: radial-gradient(1200px 600px at 10% -10%, #1c2e28 0%, transparent 55%),
        radial-gradient(900px 500px at 100% 0%, #1a2433 0%, transparent 50%),
        var(--bg);
      color: var(--text);
      padding: 2rem 1.25rem 3rem;
    }
    main { max-width: 920px; margin: 0 auto; }
    h1 { font-size: 1.65rem; font-weight: 650; letter-spacing: -0.02em; margin: 0 0 0.35rem; }
    .sub { color: var(--muted); margin: 0 0 1.75rem; font-size: 0.95rem; }
    section {
      background: color-mix(in srgb, var(--panel) 92%, transparent);
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 1.1rem 1.2rem;
      margin-bottom: 1.25rem;
    }
    h2 { font-size: 1rem; margin: 0 0 0.85rem; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
    th, td { text-align: left; padding: 0.55rem 0.4rem; border-bottom: 1px solid var(--line); vertical-align: top; }
    th { color: var(--muted); font-weight: 550; }
    .scopes { color: var(--muted); font-size: 0.78rem; max-width: 220px; word-break: break-word; }
    .status-active { color: var(--accent); }
    .status-revoked { color: var(--danger); }
    .row-actions { display: flex; flex-wrap: wrap; gap: 0.35rem; }
    button, .btn {
      appearance: none; border: 1px solid var(--line); background: #243040; color: var(--text);
      border-radius: 6px; padding: 0.4rem 0.7rem; font: inherit; font-size: 0.82rem; cursor: pointer;
    }
    button:hover { border-color: #3d5166; }
    button.primary { background: var(--accent); border-color: transparent; color: #04140f; font-weight: 600; }
    button.danger { background: transparent; border-color: var(--danger); color: #e8a0a0; }
    form.mint { display: grid; gap: 0.65rem; grid-template-columns: 1fr 1fr; }
    form.mint label { display: grid; gap: 0.25rem; font-size: 0.8rem; color: var(--muted); }
    form.mint label.full { grid-column: 1 / -1; }
    input, select {
      background: #121820; border: 1px solid var(--line); color: var(--text);
      border-radius: 6px; padding: 0.45rem 0.55rem; font: inherit;
    }
    .err { color: #e8a0a0; font-size: 0.85rem; margin-top: 0.5rem; }
    .ok { color: var(--accent); font-size: 0.85rem; }
    dialog {
      border: 1px solid var(--line); border-radius: 12px; background: var(--panel); color: var(--text);
      padding: 1.25rem; max-width: 520px; width: calc(100% - 2rem);
    }
    dialog::backdrop { background: rgba(0,0,0,0.55); }
    .token-box {
      font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 0.78rem;
      background: #0c1015; border: 1px solid var(--warn); border-radius: 8px;
      padding: 0.75rem; word-break: break-all; margin: 0.75rem 0;
    }
    .warn { color: var(--warn); font-size: 0.85rem; }
    .whoami { font-size: 0.8rem; color: var(--muted); margin-bottom: 1rem; }
  </style>
</head>
<body>
  <main>
    <h1>Owner · Credentials & Approvals</h1>
    <p class="sub">签发 / 列表 / 轮换 / 撤销；待审批极简列表。明文仅在签发或轮换时展示一次；请立即存入密码管理器。</p>
    <p class="whoami" id="whoami">正在确认 Owner 身份…</p>

    <section>
      <h2>待审批</h2>
      <div id="pendingErr" class="err" hidden></div>
      <div style="overflow-x:auto">
        <table>
          <thead>
            <tr>
              <th>任务</th>
              <th>风险</th>
              <th>请求方</th>
              <th>备注</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="pendingBody"></tbody>
        </table>
      </div>
      <p style="margin:0.75rem 0 0"><button type="button" id="refreshPendingBtn">刷新待审批</button></p>
    </section>

    <section>
      <h2>签发</h2>
      <form class="mint" id="mintForm">
        <label>名称 <input name="name" required placeholder="Cursor Worker Live" /></label>
        <label>模板
          <select name="template">
            <option value="executor">executor（Cursor / Codex）</option>
            <option value="readonly">readonly（GPT）</option>
          </select>
        </label>
        <label class="full">可选 ID（留空自动生成；重签可用 agent_cursor_live 等）
          <input name="id" pattern="[A-Za-z0-9_-]{3,64}" placeholder="agent_cursor_live" />
        </label>
        <label class="full"><button type="submit" class="primary">签发</button></label>
      </form>
      <div id="mintErr" class="err" hidden></div>
    </section>

    <section>
      <h2>凭证列表</h2>
      <div id="listErr" class="err" hidden></div>
      <div style="overflow-x:auto">
        <table>
          <thead>
            <tr>
              <th>身份</th>
              <th>权限</th>
              <th>创建</th>
              <th>最近使用</th>
              <th>状态</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="tbody"></tbody>
        </table>
      </div>
      <p style="margin:0.75rem 0 0"><button type="button" id="refreshBtn">刷新</button></p>
    </section>
  </main>

  <dialog id="tokenDialog">
    <h2 style="margin-top:0">明文仅此一次</h2>
    <p class="warn">关闭后无法再查看。请复制并保存到密码管理器。不要粘贴到 Git、聊天或日志。</p>
    <div class="token-box" id="tokenValue"></div>
    <div class="row-actions">
      <button type="button" class="primary" id="copyBtn">复制</button>
      <button type="button" id="savedBtn">我已保存到密码管理器</button>
    </div>
  </dialog>

  <script>
    const CRED = '/owner/api/credentials';
    const PENDING = '/owner/api/approvals/pending';
    function ownerHeaders(method) {
      const h = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (method !== 'GET') h['X-Waterfall-Owner'] = '1';
      const t = sessionStorage.getItem('wf_owner_bearer');
      if (t) h.Authorization = 'Bearer ' + t;
      return h;
    }
    const api = (method, path, body) =>
      fetch(path, {
        method,
        credentials: 'same-origin',
        headers: ownerHeaders(method),
        body: body ? JSON.stringify(body) : undefined,
      }).then(async (res) => ({ status: res.status, data: await res.json().catch(() => ({})) }));

    function showTokenOnce(token) {
      document.getElementById('tokenValue').textContent = token;
      document.getElementById('tokenDialog').showModal();
    }

    async function loadMe() {
      // Identity under Access-gated /owner/api/me — not unprotected /v1/me
      const r = await api('GET', '/owner/api/me');
      const el = document.getElementById('whoami');
      if (r.status === 200 && r.data.actor?.kind === 'owner') {
        const auth = r.data.actor.auth || '';
        el.textContent = 'Owner: ' + (r.data.actor.name || r.data.actor.id) + ' · auth=' + auth;
        if (auth !== 'cloudflare_access' && auth !== 'owner_dev_token') {
          el.className = 'whoami err';
          return false;
        }
        el.className = 'whoami ok';
        return true;
      }
      el.innerHTML = '未认证为 Owner。请经 Cloudflare Access 打开 /owner（身份接口为 /owner/api/me）。本地需 WATERFALL_ENV=local + sessionStorage.wf_owner_bearer。';
      el.className = 'whoami err';
      return false;
    }

    async function loadPending() {
      const err = document.getElementById('pendingErr');
      err.hidden = true;
      const r = await api('GET', PENDING);
      if (r.status !== 200) {
        err.hidden = false;
        err.textContent = (r.data && r.data.error) || ('HTTP ' + r.status);
        return;
      }
      const tb = document.getElementById('pendingBody');
      tb.innerHTML = '';
      const rows = r.data.approvals || [];
      if (!rows.length) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="5" style="color:var(--muted)">暂无待审批</td>';
        tb.appendChild(tr);
        return;
      }
      for (const a of rows) {
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td><strong>' + escapeHtml(a.taskTitle || a.subjectId) + '</strong><br><code>' +
          escapeHtml(a.subjectId) + '</code></td>' +
          '<td>' + escapeHtml(a.taskRisk || '—') + '</td>' +
          '<td>' + escapeHtml(a.requestedBy || '—') + '</td>' +
          '<td>' + escapeHtml(a.note || '—') + '</td>' +
          '<td class="row-actions"></td>';
        const actions = tr.querySelector('.row-actions');
        const okBtn = document.createElement('button');
        okBtn.textContent = '批准';
        okBtn.className = 'primary';
        okBtn.onclick = () => decide(a.id, 'approve');
        const noBtn = document.createElement('button');
        noBtn.textContent = '拒绝';
        noBtn.className = 'danger';
        noBtn.onclick = () => decide(a.id, 'reject');
        actions.append(okBtn, noBtn);
        tb.appendChild(tr);
      }
    }

    async function decide(id, verb) {
      const r = await api('POST', '/v1/approvals/' + encodeURIComponent(id) + '/' + verb, { note: verb });
      if (r.status !== 200) {
        alert((r.data && r.data.error) || 'decide failed');
        return;
      }
      await loadPending();
    }

    async function loadList() {
      const err = document.getElementById('listErr');
      err.hidden = true;
      const r = await api('GET', CRED);
      if (r.status !== 200) {
        err.hidden = false;
        err.textContent = (r.data && r.data.error) || ('HTTP ' + r.status);
        return;
      }
      const tb = document.getElementById('tbody');
      tb.innerHTML = '';
      for (const c of r.data.credentials || []) {
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td><strong>' + escapeHtml(c.name) + '</strong><br><code>' + escapeHtml(c.id) + '</code></td>' +
          '<td class="scopes">' + escapeHtml((c.scopes || []).join(', ')) + '</td>' +
          '<td>' + escapeHtml(c.createdAt || '—') + '</td>' +
          '<td>' + escapeHtml(c.lastUsedAt || '—') + '</td>' +
          '<td class="status-' + (c.status === 'active' ? 'active' : 'revoked') + '">' + escapeHtml(c.status) + '</td>' +
          '<td class="row-actions"></td>';
        const actions = tr.querySelector('.row-actions');
        const rot = document.createElement('button');
        rot.textContent = '轮换';
        rot.onclick = () => doRotate(c.id);
        const rev = document.createElement('button');
        rev.textContent = '撤销';
        rev.className = 'danger';
        rev.disabled = c.status !== 'active';
        rev.onclick = () => doRevoke(c.id);
        actions.append(rot, rev);
        tb.appendChild(tr);
      }
    }

    function escapeHtml(s) {
      return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    async function doRotate(id) {
      if (!confirm('轮换 ' + id + '？旧明文将立即失效。')) return;
      const r = await api('POST', CRED + '/' + encodeURIComponent(id) + '/rotate', {});
      if (r.status !== 200 || !r.data.token) {
        alert((r.data && r.data.error) || 'rotate failed');
        return;
      }
      showTokenOnce(r.data.token);
      await loadList();
    }

    async function doRevoke(id) {
      if (!confirm('撤销 ' + id + '？')) return;
      const r = await api('POST', CRED + '/' + encodeURIComponent(id) + '/revoke', {});
      if (r.status !== 200) {
        alert((r.data && r.data.error) || 'revoke failed');
        return;
      }
      await loadList();
    }

    document.getElementById('mintForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('mintErr');
      err.hidden = true;
      const fd = new FormData(e.target);
      const body = { name: fd.get('name'), template: fd.get('template') };
      const id = String(fd.get('id') || '').trim();
      if (id) body.id = id;
      const r = await api('POST', CRED, body);
      if (r.status !== 200 || !r.data.token) {
        err.hidden = false;
        err.textContent = (r.data && r.data.error) || ('HTTP ' + r.status);
        return;
      }
      e.target.reset();
      showTokenOnce(r.data.token);
      await loadList();
    });

    document.getElementById('copyBtn').onclick = async () => {
      const t = document.getElementById('tokenValue').textContent;
      try { await navigator.clipboard.writeText(t); } catch (_) {}
    };
    document.getElementById('savedBtn').onclick = () => {
      document.getElementById('tokenValue').textContent = '';
      document.getElementById('tokenDialog').close();
    };
    document.getElementById('refreshBtn').onclick = () => loadList();
    document.getElementById('refreshPendingBtn').onclick = () => loadPending();

    (async () => {
      const ok = await loadMe();
      if (ok) {
        await loadPending();
        await loadList();
      }
    })();
  </script>
</body>
</html>`;
}
