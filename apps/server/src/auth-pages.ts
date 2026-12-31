function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export const PASSWORD_RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,512}$/

function baseStyles(): string {
  return `
    :root { color-scheme: light; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f5f1ea; color: #2f2b26; }
    .card { width: min(420px, calc(100vw - 32px)); padding: 32px; border-radius: 20px; background: #fffdf9; box-shadow: 0 18px 50px rgba(54, 43, 32, 0.12); box-sizing: border-box; }
    h1 { margin: 0 0 12px; font-size: 24px; }
    p { line-height: 1.65; margin: 0 0 18px; }
    label { display: block; margin: 14px 0 6px; font-size: 14px; color: #62574b; }
    input { width: 100%; box-sizing: border-box; padding: 11px 13px; border: 1px solid #d7cdc0; border-radius: 9px; font: inherit; background: #fff; }
    button, .button { display: inline-block; margin-top: 18px; padding: 11px 17px; border: 0; border-radius: 999px; background: #4b3f31; color: #fff; font: inherit; text-decoration: none; cursor: pointer; }
    .error { min-height: 22px; margin-top: 12px; color: #b23a2b; font-size: 14px; }
    .muted { color: #817467; font-size: 14px; }
  `
}

export function renderAuthMessagePage(options: {
  publicWebUrl: string
  title: string
  message: string
  success: boolean
}): string {
  const link = escapeHtml(options.publicWebUrl)
  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(options.title)}</title><style>${baseStyles()}</style></head>
<body>
  <main class="card">
    <h1>${escapeHtml(options.title)}</h1>
    <p>${escapeHtml(options.message)}</p>
    <p class="muted">${options.success ? '现在可以返回 LiveHouseStage 继续使用。' : '请返回 LiveHouseStage 重新发起操作。'}</p>
    <a class="button" href="${link}">返回 LiveHouseStage</a>
  </main>
</body>
</html>`
}

export function renderPasswordResetPage(publicWebUrl: string, token: string): string {
  const link = escapeHtml(publicWebUrl)
  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>重置密码 · LiveHouseStage</title><style>${baseStyles()}</style></head>
<body>
  <main class="card">
    <h1>重置密码</h1>
    <p>请设置一个新的登录密码。密码至少 8 位，最多 128 位。</p>
    <form id="reset-form">
      <label for="password">新密码</label>
      <input id="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required>
      <label for="confirm">确认新密码</label>
      <input id="confirm" type="password" minlength="8" maxlength="128" autocomplete="new-password" required>
      <div id="error" class="error" role="alert"></div>
      <button type="submit">重置密码</button>
    </form>
    <div id="done" hidden>
      <p>密码已重置。其他设备上的登录会话已经失效，请使用新密码重新登录。</p>
      <a class="button" href="${link}">返回登录</a>
    </div>
    <p class="muted"><a href="${link}">返回 LiveHouseStage</a></p>
  </main>
  <script>
    const token = ${JSON.stringify(token)};
    const form = document.getElementById('reset-form');
    const error = document.getElementById('error');
    const done = document.getElementById('done');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.textContent = '';
      const password = document.getElementById('password').value;
      const confirm = document.getElementById('confirm').value;
      if (password.length < 8) { error.textContent = '密码至少 8 位'; return; }
      if (password !== confirm) { error.textContent = '两次输入的密码不一致'; return; }
      try {
        const response = await fetch('/api/auth/password/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ token, password }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          error.textContent = (payload && payload.error && payload.error.message) || '重置失败，请稍后重试';
          return;
        }
        form.hidden = true;
        done.hidden = false;
      } catch {
        error.textContent = '无法连接服务器，请稍后重试';
      }
    });
  </script>
</body>
</html>`
}
