import { type FormEvent, useEffect, useRef, useState } from 'react'
import { AVATAR_EXPRESSIONS, AVATAR_MOTIONS } from '../avatar'
import type { ChatMessage } from '../chat'

// Mirrors CHAT_MAX_LENGTH in packages/protocol; kept local so the web bundle
// does not pull the server-side zod schemas into the browser.
const CHAT_MAX_LENGTH = 300

interface ChatPanelProps {
  roomName: string
  onlineCount: number
  connected: boolean
  messages: ChatMessage[]
  expressionId: string
  onExpressionSelect: (id: string) => void
  onMotion: (id: string) => void
  onSend: (text: string) => boolean
  onClose: () => void
}

export function ChatPanel({
  roomName,
  onlineCount,
  connected,
  messages,
  expressionId,
  onExpressionSelect,
  onMotion,
  onSend,
  onClose,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: messages is the scroll trigger
  useEffect(() => {
    const list = listRef.current
    if (list) {
      list.scrollTop = list.scrollHeight
    }
  }, [messages])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = draft.trim()
    if (!text || !connected) {
      return
    }
    if (onSend(text)) {
      setDraft('')
    }
  }

  return (
    <aside id="room-chat" className="chat-panel" aria-label="房间聊天">
      <header className="chat-header">
        <div>
          <div className="chat-title-row">
            <h2 className="chat-title">房间聊天</h2>
            <span className={`chat-badge${connected ? '' : ' is-offline'}`}>
              {connected ? '官服' : '重连中'}
            </span>
          </div>
          <p className="chat-subtitle">
            {roomName} · {onlineCount} 人在线
          </p>
        </div>
        <button type="button" className="icon-button" aria-label="收起聊天" onClick={onClose}>
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <title>收起聊天</title>
            <path
              d="M5 5l10 10M15 5L5 15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </header>

      <div className="expression-bar">
        <span className="expression-label">化身表情</span>
        <fieldset className="expression-options" aria-label="切换化身表情">
          {AVATAR_EXPRESSIONS.map((expression) => (
            <button
              key={expression.id}
              type="button"
              className={`expression-chip${expression.id === expressionId ? ' is-active' : ''}`}
              aria-pressed={expression.id === expressionId}
              onClick={() => onExpressionSelect(expression.id)}
            >
              {expression.label}
            </button>
          ))}
        </fieldset>
      </div>

      {AVATAR_MOTIONS.length > 0 ? (
        <div className="expression-bar">
          <span className="expression-label">化身动作</span>
          <fieldset className="expression-options" aria-label="播放化身动作">
            {AVATAR_MOTIONS.map((motion) => (
              <button
                key={motion.id}
                type="button"
                className="expression-chip"
                data-motion={motion.id}
                onClick={() => onMotion(motion.id)}
              >
                {motion.label}
              </button>
            ))}
          </fieldset>
        </div>
      ) : null}

      <div className="chat-messages" ref={listRef} role="log" aria-live="polite">
        {messages.map((message) => {
          if (message.kind === 'system') {
            return (
              <div className="system-message" key={message.id}>
                <span className="system-dot" aria-hidden="true" />
                <p>{message.text}</p>
              </div>
            )
          }
          if (message.kind === 'self') {
            return (
              <div className="self-message" key={message.id}>
                <span className="self-author">{message.author}</span>
                <p className="self-bubble">{message.text}</p>
              </div>
            )
          }
          return (
            <div className="other-message" key={message.id}>
              <span className="other-author">{message.author}</span>
              <p className="other-bubble">{message.text}</p>
            </div>
          )
        })}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="chat-input">
          发一条消息
        </label>
        <input
          id="chat-input"
          className="chat-input"
          type="text"
          value={draft}
          maxLength={CHAT_MAX_LENGTH}
          autoComplete="off"
          disabled={!connected}
          placeholder={connected ? '说点什么…' : '连接断开，暂时无法发送'}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="submit"
          className="send-button"
          disabled={!connected || !draft.trim()}
          aria-label="发送消息"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <title>发送消息</title>
            <path
              d="M5 12h13M13 6l6 6-6 6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </form>
      <p className="chat-footnote">
        {connected ? '房间聊天 · 消息会广播给当前房间成员' : '与官服的连接已断开，暂时无法发送'}
      </p>
    </aside>
  )
}
