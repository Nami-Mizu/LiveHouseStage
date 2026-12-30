export interface ChatMessage {
  id: string
  kind: 'system' | 'self'
  author: string
  text: string
}

export const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: 'welcome',
    kind: 'system',
    author: 'LiveHouseStage',
    text: '舞台已点亮。点一下地板走两步，或者在这里发条消息，让气泡从头顶冒出来。',
  },
]
