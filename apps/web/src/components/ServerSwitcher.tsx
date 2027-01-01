import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Modal } from './Modal'

function normalizeServerAddress(value: string): string | null {
  const input = value.trim()
  if (input === '') return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `http://${input}`
  try {
    const url = new URL(withScheme)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username !== '' || url.password !== '') return null
    return url.origin
  } catch {
    return null
  }
}

function isElectronUserAgent(): boolean {
  return /Electron/i.test(navigator.userAgent)
}

interface ServerSwitcherProps {
  className?: string
}

export function ServerSwitcher({ className }: ServerSwitcherProps) {
  const [modalOpen, setModalOpen] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const serverUrl = window.location.origin

  const openSwitcher = () => {
    setError(null)
    const bridge = window.lhsDesktop
    if (bridge) {
      setOpening(true)
      bridge
        .openServerChooser()
        .catch(() => {
          setError('无法打开桌面端服务器切换窗口，请重启应用后再试。')
        })
        .finally(() => setOpening(false))
      return
    }
    if (isElectronUserAgent()) {
      setError('无法打开桌面端服务器切换窗口，请重启应用后再试。')
      return
    }
    setModalOpen(true)
  }

  return (
    <>
      <div className={`server-switcher${className ? ` ${className}` : ''}`}>
        <div className="server-switcher-copy">
          <span className="server-switcher-label">当前服务器</span>
          <code className="server-switcher-url" title={serverUrl}>
            {serverUrl}
          </code>
        </div>
        <button
          type="button"
          className="small-button server-switch-button"
          onClick={openSwitcher}
          disabled={opening}
        >
          {opening ? '正在打开…' : '切换服务器'}
        </button>
        {error ? (
          <p className="form-error server-switcher-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {modalOpen ? <ServerSwitchModal onClose={() => setModalOpen(false)} /> : null}
    </>
  )
}

function ServerSwitchModal({ onClose }: { onClose: () => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // Runs after Modal's focus effect, so the address field is ready to type in.
    inputRef.current?.focus()
  }, [])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const origin = normalizeServerAddress(value)
    if (origin === null) {
      setError('请输入正确的服务器 IP 或地址，例如 192.168.1.20 或 https://live.example.com。')
      return
    }
    if (origin === window.location.origin) {
      onClose()
      return
    }
    window.location.assign(origin)
  }

  return (
    <Modal title="切换服务器" eyebrow="服务器地址" onClose={onClose}>
      <form className="server-switch-form" onSubmit={handleSubmit}>
        <p className="settings-hint">
          输入其他服务器的 IP
          或完整地址。切换后页面会重新加载，并需要在新的服务器重新登录；当前账号、房间与聊天不会转移过去。
        </p>
        <label className="settings-field" htmlFor="server-switch-input">
          <span className="settings-label">服务器 IP 或地址</span>
          <input
            id="server-switch-input"
            className="settings-input"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={300}
            placeholder="192.168.1.20 或 https://live.example.com"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            ref={inputRef}
          />
        </label>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="feature-actions">
          <button type="submit" className="primary-button">
            连接
          </button>
          <button type="button" className="small-button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </Modal>
  )
}
