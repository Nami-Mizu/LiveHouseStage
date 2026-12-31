import { useRef, useState } from 'react'
import { DEFAULT_EXPRESSION_ID } from './avatar'
import { type ChatMessage, INITIAL_MESSAGES } from './chat'
import { ChatPanel } from './components/ChatPanel'
import { ScenePicker } from './components/ScenePicker'
import { DEFAULT_SCENE, type SceneDefinition } from './scenes'
import { type StageMotion, type StageSpeech, StageView } from './stage/StageView'

function readInitialChatOpen(): boolean {
  return window.matchMedia('(min-width: 1040px)').matches
}

export default function App() {
  const [scene, setScene] = useState<SceneDefinition>(DEFAULT_SCENE)
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES)
  const [speech, setSpeech] = useState<StageSpeech | null>(null)
  const [expressionId, setExpressionId] = useState(DEFAULT_EXPRESSION_ID)
  const [motion, setMotion] = useState<StageMotion | null>(null)
  const [chatOpen, setChatOpen] = useState(readInitialChatOpen)
  const speechSequence = useRef(0)
  const motionSequence = useRef(0)

  const handleSceneSelect = (nextScene: SceneDefinition) => {
    setScene(nextScene)
  }

  const handleSend = (text: string) => {
    const id = ++speechSequence.current
    setMessages((current) => [...current, { id: `self-${id}`, kind: 'self', author: '你', text }])
    setSpeech({ id, text })
  }

  const handleMotion = (id: string) => {
    const sequence = ++motionSequence.current
    setMotion({ id, sequence })
  }

  return (
    <main className="app" data-room-scene={scene.id}>
      <StageView scene={scene} speech={speech} expressionId={expressionId} motion={motion} />
      <div className="stage-vignette" aria-hidden="true" />

      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src="/favicon.svg" width="42" height="42" alt="" />
          <div>
            <h1>
              LiveHouse<span>Stage</span>
            </h1>
            <p>2.5D 虚拟社交空间 · 本地骨架</p>
          </div>
        </div>

        <div className="topbar-status">
          <span className="status-pill">
            <span className="status-dot" aria-hidden="true" />
            本地原型
          </span>
          <span className="status-pill status-pill-muted">在线 1</span>
          <button
            type="button"
            className="chat-toggle"
            aria-expanded={chatOpen}
            aria-controls="room-chat"
            onClick={() => setChatOpen((open) => !open)}
          >
            <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
              <title>聊天</title>
              <path
                d="M4.2 4.8h11.6v8.4H9.2L6 16v-2.8H4.2z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            {chatOpen ? '收起聊天' : '打开聊天'}
          </button>
        </div>
      </header>

      <ScenePicker currentSceneId={scene.id} onSelect={handleSceneSelect} />

      <div className="stage-hint" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15">
          <title>点击地面移动</title>
          <path
            d="M6 3.5 18.6 11l-5.2 1.3L10 18.5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
        </svg>
        点击地板移动 · 移动鼠标改变视角
      </div>

      {chatOpen ? (
        <ChatPanel
          roomName={scene.roomName}
          messages={messages}
          expressionId={expressionId}
          onExpressionSelect={setExpressionId}
          onMotion={handleMotion}
          onSend={handleSend}
          onClose={() => setChatOpen(false)}
        />
      ) : null}
    </main>
  )
}
