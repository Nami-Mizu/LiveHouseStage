import type { SelfUser } from '@lhs/protocol'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { api, getErrorMessage } from '../api'
import { Brand } from './Brand'
import { ServerSwitcher } from './ServerSwitcher'

interface AuthScreenProps {
  notice?: string | null
  onAuthenticated: (user: SelfUser) => void
}

type AuthMode = 'login' | 'register' | 'forgot'

export function AuthScreen({ notice, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [nickname, setNickname] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode)
    setError(null)
    setSuccess(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)

    const trimmedEmail = email.trim()
    const trimmedNickname = nickname.trim()
    if (!trimmedEmail || (mode !== 'forgot' && !password)) {
      setError(mode === 'forgot' ? '请输入邮箱' : '请输入邮箱和密码')
      return
    }
    if (mode === 'register' && (trimmedNickname.length < 2 || trimmedNickname.length > 24)) {
      setError('昵称需要 2～24 个字符')
      return
    }

    setBusy(true)
    try {
      if (mode === 'forgot') {
        await api.requestPasswordReset(trimmedEmail)
        setSuccess('如果该邮箱已注册，我们已经发送了密码重置邮件，请查收。')
        return
      }
      const user =
        mode === 'login'
          ? await api.login({ email: trimmedEmail, password })
          : await api.register({
              email: trimmedEmail,
              password,
              nickname: trimmedNickname,
            })
      onAuthenticated(user)
    } catch (submitError) {
      setError(getErrorMessage(submitError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-brand">
        <Brand subtitle="2.5D 虚拟社交空间 · 官服" />
      </div>

      <section className="auth-card" aria-labelledby="auth-heading">
        <div className="auth-tabs" role="tablist" aria-label="官服账号">
          <button
            type="button"
            role="tab"
            aria-selected={mode !== 'register'}
            className={`auth-tab${mode !== 'register' ? ' is-active' : ''}`}
            onClick={() => switchMode('login')}
          >
            登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`auth-tab${mode === 'register' ? ' is-active' : ''}`}
            onClick={() => switchMode('register')}
          >
            注册
          </button>
        </div>

        <div className="auth-heading">
          <p className="eyebrow">官服入口</p>
          <h2 id="auth-heading" className="auth-title">
            {mode === 'login' ? '欢迎回来' : mode === 'register' ? '创建你的账号' : '找回密码'}
          </h2>
          <p className="auth-subtitle">
            {mode === 'login'
              ? '登录后进入官方客厅或卧室，和房间里的成员聊天、语音。'
              : mode === 'register'
                ? '注册一个官服账号。昵称可在账号设置中修改，每 24 小时一次。'
                : '输入注册邮箱，我们会发送一封密码重置邮件。'}
          </p>
        </div>

        {notice ? (
          <p className="auth-notice" role="status">
            {notice}
          </p>
        ) : null}
        {success ? (
          <p className="auth-notice" role="status">
            {success}
          </p>
        ) : null}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="settings-field" htmlFor="auth-email">
            <span className="settings-label">邮箱</span>
            <input
              id="auth-email"
              className="settings-input"
              type="email"
              value={email}
              required
              maxLength={254}
              autoComplete="email"
              placeholder="name@example.com"
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>

          {mode !== 'forgot' ? (
            <label className="settings-field" htmlFor="auth-password">
              <span className="settings-label">密码</span>
              <input
                id="auth-password"
                className="settings-input"
                type="password"
                value={password}
                required
                minLength={mode === 'register' ? 8 : 1}
                maxLength={128}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder={mode === 'register' ? '至少 8 位' : '请输入密码'}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
          ) : null}

          {mode === 'register' ? (
            <label className="settings-field" htmlFor="auth-nickname">
              <span className="settings-label">昵称</span>
              <input
                id="auth-nickname"
                className="settings-input"
                type="text"
                value={nickname}
                required
                minLength={2}
                maxLength={24}
                autoComplete="nickname"
                placeholder="2～24 个字符，方便在房间里辨认"
                onChange={(event) => setNickname(event.target.value)}
              />
            </label>
          ) : null}

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <button type="submit" className="primary-button auth-submit" disabled={busy}>
            {busy
              ? '请稍候…'
              : mode === 'login'
                ? '登录并进入官服'
                : mode === 'register'
                  ? '注册并进入官服'
                  : '发送重置邮件'}
          </button>
        </form>

        {mode === 'login' ? (
          <button type="button" className="auth-link" onClick={() => switchMode('forgot')}>
            忘记密码？
          </button>
        ) : mode === 'forgot' ? (
          <button type="button" className="auth-link" onClick={() => switchMode('login')}>
            返回登录
          </button>
        ) : null}

        <p className="auth-note">官服账号与好友只在官服生效，社区服可以沿用这套系统或自行关闭。</p>
        <div className="auth-server">
          <ServerSwitcher />
        </div>
      </section>
    </div>
  )
}
