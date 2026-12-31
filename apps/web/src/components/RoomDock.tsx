import type { RoomMember, RoomView } from '@lhs/protocol'
import { findScene, LIVING_ROOM_ARTIST } from '../scenes'
import type { VoiceController } from '../voice/useVoice'

interface RoomDockProps {
  room: RoomView
  members: RoomMember[]
  selfId: string
  socketConnected: boolean
  voiceEnabled: boolean | null
  voice: VoiceController
  onConnectVoice: () => void
  onDisconnectVoice: () => void
  onToggleMic: () => void
  onResumeAudio: () => void
  onOpenSettings: () => void
  onLeave: () => void
}

export function RoomDock({
  room,
  members,
  selfId,
  socketConnected,
  voiceEnabled,
  voice,
  onConnectVoice,
  onDisconnectVoice,
  onToggleMic,
  onResumeAudio,
  onOpenSettings,
  onLeave,
}: RoomDockProps) {
  const scene = findScene(room.sceneKey)
  const voiceIdentities = new Set(voice.participants.map((participant) => participant.identity))
  const voiceCount = voice.participants.length + 1

  const voiceUnavailableReason =
    voiceEnabled === false
      ? '语音服务尚未配置。管理员配置 LiveKit 后即可使用。'
      : voiceEnabled === null
        ? '正在检查语音服务…'
        : !socketConnected
          ? '与官服的连接恢复后才能加入语音。'
          : null

  return (
    <section className="room-dock" aria-label={`房间控制台：${room.displayName}`}>
      <header className="room-dock-header">
        <div>
          <p className="room-dock-eyebrow">
            {room.type === 'living' ? '官方客厅' : '官方卧室'}
            {scene ? ` · ${scene.label}` : ''}
          </p>
          <h2 className="room-dock-title">{room.displayName}</h2>
          {room.type === 'living' ? (
            <p className="room-credit">客厅背景：{LIVING_ROOM_ARTIST}</p>
          ) : null}
        </div>
        <span className="room-dock-occupancy">
          {members.length} / {room.capacity} 人
        </span>
      </header>

      <section className="room-dock-section" aria-label="房间语音">
        <div className="room-dock-section-heading">
          <h3>房间语音</h3>
          {voice.phase === 'connected' ? (
            <span className="voice-state">已连接 · {voiceCount} 人</span>
          ) : null}
        </div>

        {voice.phase === 'idle' ? (
          <div className="voice-actions">
            <button
              type="button"
              className="small-button"
              disabled={voiceUnavailableReason !== null}
              onClick={onConnectVoice}
            >
              连接语音
            </button>
            {voiceUnavailableReason ? (
              <span className="voice-reason">{voiceUnavailableReason}</span>
            ) : (
              <span className="voice-reason">连接后默认开启麦克风，可在下面静音。</span>
            )}
          </div>
        ) : null}

        {voice.phase === 'connecting' ? (
          <div className="voice-actions">
            <button type="button" className="small-button" disabled>
              正在连接语音…
            </button>
            <span className="voice-reason">正在向语音房间申请通行证。</span>
          </div>
        ) : null}

        {voice.phase === 'connected' ? (
          <>
            <div className="voice-actions">
              <button
                type="button"
                className={`small-button${voice.micEnabled ? ' is-live' : ''}`}
                onClick={onToggleMic}
              >
                {voice.micEnabled ? '静音麦克风' : '开启麦克风'}
              </button>
              <button type="button" className="small-button" onClick={onDisconnectVoice}>
                断开语音
              </button>
              <button type="button" className="text-button" onClick={onOpenSettings}>
                调节成员音量
              </button>
              <span className="voice-reason">{voice.micEnabled ? '麦克风已开启' : '只听模式'}</span>
            </div>
            {!voice.canPlayAudio ? (
              <div className="voice-warning-row">
                <span>浏览器阻止了自动播放音频。</span>
                <button type="button" className="small-button" onClick={onResumeAudio}>
                  开启声音
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      <section className="room-dock-section" aria-label="房间成员">
        <h3>房间成员</h3>
        <ul className="member-chips">
          {members.map((member) => {
            const inVoice = voiceIdentities.has(member.id)
            return (
              <li
                className={`member-chip${member.id === selfId ? ' is-self' : ''}`}
                key={member.id}
              >
                {member.nickname}
                {member.id === selfId ? '（你）' : ''}
                {inVoice ? (
                  <span className="member-voice-badge" title="已在语音中">
                    语音
                  </span>
                ) : null}
              </li>
            )
          })}
          {members.length === 0 ? <li className="member-empty">正在等成员信息…</li> : null}
        </ul>
      </section>

      <footer className="room-dock-footer">
        <button
          type="button"
          className="text-button danger-text"
          disabled={!socketConnected}
          onClick={onLeave}
        >
          离开房间
        </button>
      </footer>
    </section>
  )
}
