import type { LobbyView, RoomMember, RoomView, SelfUser } from '@lhs/protocol'
import type { VoiceController } from '../voice/useVoice'
import type { FeatureTab } from './FeaturePage'
import { PageShell } from './PageShell'

interface QuickActionsPageProps {
  user: SelfUser
  lobby: LobbyView | null
  room: RoomView | null
  members: RoomMember[]
  socketConnected: boolean
  voiceEnabled: boolean | null
  voice: VoiceController
  chatOpen: boolean
  unreadNotifications: number
  onJoinLivingAuto: () => void
  onJoinBedroomEmpty: () => void
  onLeaveRoom: () => void
  onOpenLobby: () => void
  onToggleChat: () => void
  onConnectVoice: () => void
  onDisconnectVoice: () => void
  onToggleMic: () => void
  onResumeAudio: () => void
  onOpenFeature: (tab: FeatureTab) => void
  onClose: () => void
}

interface QuickActionProps {
  glyph: string
  title: string
  description: string
  meta?: string
  badge?: string
  disabled?: boolean
  isLive?: boolean
  onClick: () => void
}

function QuickAction({
  glyph,
  title,
  description,
  meta,
  badge,
  disabled = false,
  isLive = false,
  onClick,
}: QuickActionProps) {
  return (
    <button
      type="button"
      className={`quick-action${isLive ? ' is-live' : ''}`}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="quick-action-glyph" aria-hidden="true">
        {glyph}
      </span>
      <span className="quick-action-copy">
        <strong className="quick-action-title">
          {title}
          {badge ? <span className="quick-action-badge">{badge}</span> : null}
        </strong>
        <span className="quick-action-description">{description}</span>
        {meta ? <span className="quick-action-meta">{meta}</span> : null}
      </span>
      <svg
        viewBox="0 0 20 20"
        width="15"
        height="15"
        aria-hidden="true"
        className="quick-action-arrow"
      >
        <path
          d="m7.5 4.5 5.5 5.5-5.5 5.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}

export function QuickActionsPage({
  user,
  lobby,
  room,
  members,
  socketConnected,
  voiceEnabled,
  voice,
  chatOpen,
  unreadNotifications,
  onJoinLivingAuto,
  onJoinBedroomEmpty,
  onLeaveRoom,
  onOpenLobby,
  onToggleChat,
  onConnectVoice,
  onDisconnectVoice,
  onToggleMic,
  onResumeAudio,
  onOpenFeature,
  onClose,
}: QuickActionsPageProps) {
  const friendsOnlineCount = lobby?.friends.filter((friend) => friend.online).length ?? 0
  const friendTotal = lobby?.friends.length ?? 0
  const pendingFriendRequests = lobby?.friendRequests.incoming.length ?? 0
  const emptyBedrooms = lobby?.bedroomSummary.empty ?? 0

  let voiceStatusLabel = '未连接'
  if (voiceEnabled === null) {
    voiceStatusLabel = '检查中'
  } else if (voiceEnabled === false) {
    voiceStatusLabel = '未启用'
  } else if (voice.phase === 'connecting') {
    voiceStatusLabel = '连接中'
  } else if (voice.phase === 'connected') {
    voiceStatusLabel = '已连接'
  }

  let connectVoiceDisabled = false
  let connectVoiceMeta = '连接后可加入当前房间的语音'
  if (!socketConnected) {
    connectVoiceDisabled = true
    connectVoiceMeta = '实时连接已断开'
  } else if (!room) {
    connectVoiceDisabled = true
    connectVoiceMeta = '先进入一个房间'
  } else if (voiceEnabled === null) {
    connectVoiceDisabled = true
    connectVoiceMeta = '正在检查语音服务状态'
  } else if (voiceEnabled === false) {
    connectVoiceDisabled = true
    connectVoiceMeta = '服务端未配置 LiveKit'
  } else if (voice.phase === 'connecting') {
    connectVoiceDisabled = true
    connectVoiceMeta = '正在连接语音，请稍候'
  }

  let joinLivingAutoMeta = '自动匹配一个未满的客厅'
  if (!socketConnected) {
    joinLivingAutoMeta = '实时连接已断开'
  } else if (room) {
    joinLivingAutoMeta = '先离开当前房间'
  } else if (!lobby) {
    joinLivingAutoMeta = '等待大厅数据'
  }

  let joinBedroomMeta = emptyBedrooms > 0 ? `${emptyBedrooms} 间空卧室可进入` : '当前没有空卧室'
  if (!socketConnected) {
    joinBedroomMeta = '实时连接已断开'
  } else if (room) {
    joinBedroomMeta = '先离开当前房间'
  } else if (!lobby) {
    joinBedroomMeta = '等待大厅数据'
  }

  return (
    <PageShell
      eyebrow="常用入口"
      title="快捷操作"
      description={`当前账号：${user.nickname}。大厅、房间、聊天、语音与通知的常用入口都集中在这里。`}
      className="quick-actions-page"
      onClose={onClose}
    >
      <div className="quick-status-strip">
        <div className="quick-status-item">
          <span>当前房间</span>
          <strong>{room ? room.displayName : '未进入房间'}</strong>
          <small>
            {room
              ? `${members.length} / ${room.capacity} 人 · ${room.type === 'living' ? '客厅' : '卧室'}`
              : '从下方进入官方大厅或空房间'}
          </small>
        </div>
        <div className="quick-status-item">
          <span>大厅</span>
          <strong>{lobby ? `${friendsOnlineCount} 位好友在线` : '正在加载…'}</strong>
          <small>
            {lobby
              ? `${lobby.livingRooms.length} 间客厅 · ${lobby.bedroomSummary.total} 间卧室`
              : '等待大厅数据'}
          </small>
        </div>
        <div className="quick-status-item">
          <span>语音</span>
          <strong>{voiceStatusLabel}</strong>
          <small>
            {voice.phase === 'connected'
              ? voice.micEnabled
                ? '麦克风已开启'
                : '当前为只听模式'
              : voiceEnabled === false
                ? '官服未配置 LiveKit'
                : '连接后可调节每位成员音量'}
          </small>
        </div>
      </div>

      <div className="quick-groups">
        <section className="feature-card settings-section" aria-labelledby="quick-rooms-heading">
          <div className="feature-card-heading">
            <div>
              <p className="feature-eyebrow">位置</p>
              <h3 id="quick-rooms-heading" className="settings-section-title">
                大厅与房间
              </h3>
            </div>
          </div>
          <div className="quick-actions-grid">
            <QuickAction
              glyph="厅"
              title="官方大厅"
              description="查看官方客厅、卧室和好友列表。"
              meta={
                lobby
                  ? `${lobby.livingRooms.length} 间客厅 · ${pendingFriendRequests} 条好友申请待处理`
                  : '等待大厅数据'
              }
              badge={pendingFriendRequests > 0 ? `${pendingFriendRequests} 申请` : undefined}
              onClick={onOpenLobby}
            />
            <QuickAction
              glyph="客"
              title="自动进入客厅"
              description="自动加入人数最多且未满的客厅。"
              meta={joinLivingAutoMeta}
              disabled={!socketConnected || room !== null || !lobby}
              onClick={onJoinLivingAuto}
            />
            <QuickAction
              glyph="卧"
              title="进入空卧室"
              description="只进入空的卧室；没有空房时可去大厅或好友卧室。"
              meta={joinBedroomMeta}
              badge={lobby && emptyBedrooms > 0 ? `${emptyBedrooms} 空` : undefined}
              disabled={
                !socketConnected || room !== null || !lobby || lobby.bedroomSummary.empty === 0
              }
              onClick={onJoinBedroomEmpty}
            />
            <QuickAction
              glyph="离"
              title="离开当前房间"
              description={room ? `离开 ${room.displayName}，回到大厅。` : '当前不在任何房间。'}
              meta={room ? '离开后会退出房间语音' : '进入房间后可用'}
              disabled={!socketConnected || !room}
              onClick={onLeaveRoom}
            />
          </div>
        </section>

        <section className="feature-card settings-section" aria-labelledby="quick-talk-heading">
          <div className="feature-card-heading">
            <div>
              <p className="feature-eyebrow">沟通</p>
              <h3 id="quick-talk-heading" className="settings-section-title">
                聊天与语音
              </h3>
            </div>
          </div>
          <div className="quick-actions-grid">
            <QuickAction
              glyph="聊"
              title={chatOpen ? '收起聊天面板' : '打开聊天面板'}
              description={
                chatOpen ? '回到主舞台并收起消息面板。' : '查看房间消息，或发一条新消息。'
              }
              meta={room ? '房间聊天' : '先进入一个房间'}
              disabled={!room}
              onClick={onToggleChat}
            />
            {voice.phase === 'connected' ? (
              <QuickAction
                glyph="麦"
                title={voice.micEnabled ? '静音麦克风' : '开启麦克风'}
                description="语音连接中，可以随时切换麦克风。"
                meta={voice.micEnabled ? '当前麦克风已开启' : '当前为只听模式'}
                isLive={voice.micEnabled}
                onClick={onToggleMic}
              />
            ) : (
              <QuickAction
                glyph="声"
                title={voice.phase === 'connecting' ? '正在连接语音…' : '连接房间语音'}
                description="使用 LiveKit 连接当前房间的语音。"
                meta={connectVoiceMeta}
                disabled={connectVoiceDisabled}
                onClick={onConnectVoice}
              />
            )}
            {voice.phase === 'connected' ? (
              <QuickAction
                glyph="断"
                title="断开语音"
                description="断开当前房间语音，麦克风也会同时关闭。"
                meta="之后再连接需要重新获取语音凭证"
                onClick={onDisconnectVoice}
              />
            ) : null}
            {voice.phase === 'connected' && !voice.canPlayAudio ? (
              <QuickAction
                glyph="响"
                title="开启声音"
                description="浏览器阻止了自动播放音频。"
                meta="点击后恢复收听语音"
                isLive
                onClick={onResumeAudio}
              />
            ) : null}
            <QuickAction
              glyph="量"
              title="同房间成员音量"
              description="分别调低或提高每位语音成员的声音。"
              meta="0% 静音 · 100% 原始 · 最高 200%"
              onClick={() => onOpenFeature('voice')}
            />
          </div>
        </section>

        <section className="feature-card settings-section" aria-labelledby="quick-personal-heading">
          <div className="feature-card-heading">
            <div>
              <p className="feature-eyebrow">个人</p>
              <h3 id="quick-personal-heading" className="settings-section-title">
                通知与设置
              </h3>
            </div>
          </div>
          <div className="quick-actions-grid">
            <QuickAction
              glyph="铃"
              title="通知"
              description="提醒偏好、自定义通知和最近通知历史。"
              meta="只在当前浏览器生效"
              badge={unreadNotifications > 0 ? `${unreadNotifications} 条未读` : undefined}
              onClick={() => onOpenFeature('notifications')}
            />
            <QuickAction
              glyph="我"
              title="个人中心"
              description="账号概览、化身模型、好友、隐私、语音与房间状态。"
              meta={`当前昵称：${user.nickname}`}
              onClick={() => onOpenFeature('profile')}
            />
            <QuickAction
              glyph="签"
              title="关于与署名"
              description="查看官服说明、房间规则和客厅背景画师。"
              meta="LiveHouseStage · 2.5D 虚拟社交空间"
              onClick={() => onOpenFeature('about')}
            />
            <QuickAction
              glyph="音"
              title="语音与房间"
              description="查看语音连接状态和当前房间成员。"
              meta={`${friendsOnlineCount} / ${friendTotal} 位好友在线`}
              onClick={() => onOpenFeature('voice')}
            />
          </div>
        </section>
      </div>

      <footer className="quick-actions-footer">
        <p className="feature-credit">主页面只保留菜单和聊天入口；更多快捷动作都在这里。</p>
        <button type="button" className="small-button" onClick={onClose}>
          返回主页面
        </button>
      </footer>
    </PageShell>
  )
}
