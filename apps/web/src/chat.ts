export type ChatMessageKind = 'system' | 'self' | 'other'

export interface ChatMessage {
  id: string
  kind: ChatMessageKind
  author: string
  text: string
}

export function createRoomWelcomeMessage(roomName: string): ChatMessage {
  return {
    id: 'room-welcome',
    kind: 'system',
    author: 'LiveHouseStage',
    text: `已进入${roomName}。房间里的消息会实时显示在这里，试着打个招呼吧。`,
  }
}
