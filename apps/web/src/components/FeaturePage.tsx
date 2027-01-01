import type { LobbyView, RoomMember, RoomView, SelfUser, UserSettings } from '@lhs/protocol'
import { BEDROOM_CAPACITY, LIVING_ROOM_CAPACITY, NICKNAME_CHANGE_COOLDOWN_MS } from '@lhs/protocol'
import type { FormEvent } from 'react'
import { useEffect, useState } from 'react'
import { api, getErrorMessage } from '../api'
import type { AvatarModelOption } from '../avatar'
import type {
  BrowserNotificationPermission,
  LocalNotificationsController,
  NotificationTone,
} from '../notifications/useLocalNotifications'
import {
  NOTIFICATION_CATEGORY_LABELS,
  NOTIFICATION_TONE_LABELS,
} from '../notifications/useLocalNotifications'
import { LIVING_ROOM_ARTIST } from '../scenes'
import type { VoiceController } from '../voice/useVoice'
import { VOICE_VOLUME_MAX, VOICE_VOLUME_MIN } from '../voice/useVoice'
import { PageShell } from './PageShell'
import { ServerSwitcher } from './ServerSwitcher'

export type FeatureTab = 'profile' | 'avatar' | 'voice' | 'notifications' | 'about'

const FEATURE_TABS: ReadonlyArray<{ id: FeatureTab; label: string; hint: string; glyph: string }> =
  [
    { id: 'profile', label: '个人概览', hint: '账号、好友与隐私', glyph: '我' },
    { id: 'avatar', label: '化身模型', hint: '内置与自定义 Live2D', glyph: '模' },
    { id: 'voice', label: '语音与房间', hint: '连接语音、调节音量', glyph: '声' },
    { id: 'notifications', label: '通知', hint: '提醒偏好与自定义', glyph: '铃' },
    { id: 'about', label: '关于与署名', hint: '官服说明与画师', glyph: '签' },
  ]

const NOTIFICATION_TONES: readonly NotificationTone[] = ['info', 'success', 'warning']

const BROWSER_PERMISSION_TEXT: Record<BrowserNotificationPermission, string> = {
  granted: '浏览器已允许系统通知。页面隐藏时，会自动弹出系统通知。',
  denied: '浏览器已拒绝通知权限，需要在站点设置中重新允许。',
  default: '开启时会请求浏览器通知权限。',
  unsupported: '当前环境不支持系统通知。',
}

interface FeaturePageProps {
  initialTab?: FeatureTab
  user: SelfUser
  lobby: LobbyView | null
  room: RoomView | null
  members: RoomMember[]
  socketConnected: boolean
  voiceEnabled: boolean | null
  voice: VoiceController
  notifications: LocalNotificationsController
  avatarModels: readonly AvatarModelOption[]
  selectedAvatar: AvatarModelOption
  avatarModelsLoading: boolean
  avatarModelsError: string | null
  onRefreshAvatarModels: () => Promise<void>
  onSelectAvatar: (model: AvatarModelOption) => void
  onUserUpdate: (user: SelfUser) => void
  onConnectVoice: () => void
  onDisconnectVoice: () => void
  onToggleMic: () => void
  onResumeAudio: () => void
  onOpenLobby: () => void
  onOpenQuickActions: () => void
  onLogout: () => void
  onClose: () => void
}

interface Feedback {
  kind: 'info' | 'error'
  text: string
}

function formatCooldown(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) {
    return minutes > 0 ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`
  }
  return `${totalMinutes} 分钟`
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
}

function formatNotificationTime(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function initialOf(nickname: string): string {
  return Array.from(nickname.trim())[0] ?? '客'
}

export function FeaturePage({
  initialTab = 'profile',
  user,
  lobby,
  room,
  members,
  socketConnected,
  voiceEnabled,
  voice,
  notifications,
  avatarModels,
  selectedAvatar,
  avatarModelsLoading,
  avatarModelsError,
  onRefreshAvatarModels,
  onSelectAvatar,
  onUserUpdate,
  onConnectVoice,
  onDisconnectVoice,
  onToggleMic,
  onResumeAudio,
  onOpenLobby,
  onOpenQuickActions,
  onLogout,
  onClose,
}: FeaturePageProps) {
  const [activeTab, setActiveTab] = useState<FeatureTab>(initialTab)
  const [now, setNow] = useState(() => Date.now())
  const [nicknameInput, setNicknameInput] = useState(user.nickname)
  const [savingNickname, setSavingNickname] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  const [nicknameFeedback, setNicknameFeedback] = useState<Feedback | null>(null)
  const [settingsFeedback, setSettingsFeedback] = useState<Feedback | null>(null)
  const [profileFeedback, setProfileFeedback] = useState<Feedback | null>(null)
  const [sendingVerification, setSendingVerification] = useState(false)
  const [copiedFriendCode, setCopiedFriendCode] = useState(false)
  const [notificationFeedback, setNotificationFeedback] = useState<Feedback | null>(null)
  const [browserPermissionBusy, setBrowserPermissionBusy] = useState(false)
  const [customTitle, setCustomTitle] = useState('')
  const [customBody, setCustomBody] = useState('')
  const [customTone, setCustomTone] = useState<NotificationTone>('info')

  const markAllRead = notifications.markAllRead

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setNicknameInput(user.nickname)
  }, [user.nickname])

  useEffect(() => {
    if (!copiedFriendCode) {
      return
    }
    const timer = window.setTimeout(() => setCopiedFriendCode(false), 2200)
    return () => window.clearTimeout(timer)
  }, [copiedFriendCode])

  useEffect(() => {
    if (activeTab === 'notifications' && notifications.unreadCount > 0) {
      markAllRead()
    }
  }, [activeTab, notifications.unreadCount, markAllRead])

  useEffect(() => {
    if (activeTab === 'avatar') {
      void onRefreshAvatarModels()
    }
  }, [activeTab, onRefreshAvatarModels])

  const lastChanged = user.nicknameChangedAt ? Date.parse(user.nicknameChangedAt) : Number.NaN
  const cooldownRemaining = Number.isFinite(lastChanged)
    ? Math.max(0, lastChanged + NICKNAME_CHANGE_COOLDOWN_MS - now)
    : 0

  const trimmedNickname = nicknameInput.trim()
  const canSubmitNickname =
    cooldownRemaining === 0 &&
    !savingNickname &&
    trimmedNickname.length >= 2 &&
    trimmedNickname.length <= 24 &&
    trimmedNickname !== user.nickname

  const handleNicknameSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setNicknameFeedback(null)
    if (!canSubmitNickname) {
      return
    }

    setSavingNickname(true)
    try {
      const updated = await api.updateNickname(trimmedNickname)
      onUserUpdate(updated)
      setNicknameFeedback({ kind: 'info', text: '昵称已更新；24 小时后可以再次修改。' })
    } catch (error) {
      setNicknameFeedback({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setSavingNickname(false)
    }
  }

  const updateSetting = async (patch: Partial<UserSettings>) => {
    setSavingSettings(true)
    setSettingsFeedback(null)
    try {
      const updated = await api.updateSettings(patch)
      onUserUpdate(updated)
      setSettingsFeedback({ kind: 'info', text: '设置已保存。' })
    } catch (error) {
      setSettingsFeedback({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setSavingSettings(false)
    }
  }

  const handleResendVerification = async () => {
    setProfileFeedback(null)
    setSendingVerification(true)
    try {
      await api.resendVerificationEmail()
      setProfileFeedback({ kind: 'info', text: '验证邮件已发送，请查收。' })
    } catch (error) {
      setProfileFeedback({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setSendingVerification(false)
    }
  }

  const handleCopyFriendCode = async () => {
    setProfileFeedback(null)
    try {
      if (!navigator.clipboard) {
        throw new Error('当前浏览器不支持自动复制，请手动选择好友码。')
      }
      await navigator.clipboard.writeText(user.friendCode)
      setCopiedFriendCode(true)
    } catch (error) {
      setProfileFeedback({ kind: 'error', text: getErrorMessage(error) })
    }
  }

  const handleBrowserToggle = async (checked: boolean) => {
    setNotificationFeedback(null)
    if (!checked) {
      notifications.updatePreferences({ browser: false })
      return
    }
    if (notifications.browserPermission === 'denied') {
      notifications.updatePreferences({ browser: false })
      setNotificationFeedback({
        kind: 'error',
        text: '浏览器已拒绝通知权限，请先在站点设置中允许后重试。',
      })
      return
    }

    setBrowserPermissionBusy(true)
    try {
      const permission = await notifications.requestBrowserPermission()
      if (permission === 'granted') {
        notifications.updatePreferences({ browser: true })
        setNotificationFeedback({
          kind: 'info',
          text: '后台系统通知已开启；页面隐藏时会通过系统通知提醒。',
        })
      } else {
        notifications.updatePreferences({ browser: false })
        setNotificationFeedback({
          kind: 'error',
          text:
            permission === 'unsupported'
              ? '当前环境不支持系统通知。'
              : '尚未获得浏览器通知权限，系统通知未开启。',
        })
      }
    } finally {
      setBrowserPermissionBusy(false)
    }
  }

  const handleCustomSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setNotificationFeedback(null)
    const delivered = notifications.notify({
      category: 'custom',
      title: customTitle,
      body: customBody,
      tone: customTone,
    })
    if (!delivered) {
      setNotificationFeedback({ kind: 'error', text: '请填写通知标题和内容。' })
      return
    }
    setCustomTitle('')
    setCustomBody('')
    setNotificationFeedback({
      kind: 'info',
      text: '自定义通知已显示，并记录在下方通知历史中。',
    })
  }

  const handleClearHistory = () => {
    if (notifications.history.length === 0) {
      return
    }
    if (!window.confirm('确定清空当前浏览器里的通知历史吗？')) {
      return
    }
    notifications.clearHistory()
    setNotificationFeedback({ kind: 'info', text: '通知历史已清空。' })
  }

  const handleLogout = () => {
    if (window.confirm('确定退出当前官服账号吗？')) {
      onLogout()
    }
  }

  const memberNames = new Map(members.map((member) => [member.id, member.nickname]))
  const voiceParticipants = voice.participants
  const voiceIdentities = new Set(voiceParticipants.map((participant) => participant.identity))
  const selfInVoice = voice.phase === 'connected'
  const voiceParticipantCount = voiceParticipants.length + (selfInVoice ? 1 : 0)

  const customAvatarCount = avatarModels.filter((model) => model.kind === 'custom').length
  const friendsOnlineCount = lobby?.friends.filter((friend) => friend.online).length ?? 0
  const friendTotal = lobby?.friends.length ?? 0
  const incomingRequestCount = lobby?.friendRequests.incoming.length ?? 0
  const outgoingRequestCount = lobby?.friendRequests.outgoing.length ?? 0

  let voiceStatusLabel = '未连接'
  let voiceStatusMeta = '进入房间后可以连接语音'
  if (voiceEnabled === null) {
    voiceStatusLabel = '检查中'
    voiceStatusMeta = '正在获取语音服务状态'
  } else if (voiceEnabled === false) {
    voiceStatusLabel = '未启用'
    voiceStatusMeta = '服务端尚未配置 LiveKit'
  } else if (voice.phase === 'connecting') {
    voiceStatusLabel = '连接中'
    voiceStatusMeta = '正在加入语音房间'
  } else if (voice.phase === 'connected') {
    voiceStatusLabel = '已连接'
    voiceStatusMeta = `麦克风${voice.micEnabled ? '已开启' : '未开启'} · ${voiceParticipantCount} 人在语音`
  }

  let voiceIdleReason: string | null = null
  if (!room) {
    voiceIdleReason = '先进入房间后才能连接语音。'
  } else if (voiceEnabled === false) {
    voiceIdleReason = '官服尚未配置语音服务，暂时无法连接。'
  } else if (voiceEnabled === null) {
    voiceIdleReason = '正在检查语音服务状态…'
  } else if (!socketConnected) {
    voiceIdleReason = '官服实时连接已断开，恢复后才能连接语音。'
  }

  const browserActive =
    notifications.preferences.browser && notifications.browserPermission === 'granted'
  const canSendCustomNotification = customTitle.trim().length > 0 && customBody.trim().length > 0

  return (
    <PageShell
      eyebrow="账户与体验"
      title="个人中心"
      description="账号、化身模型、语音、通知与署名集中在这里；主页面只保留菜单和快捷操作入口。"
      className="feature-page"
      onClose={onClose}
    >
      <div className="feature-layout">
        <nav className="feature-nav" aria-label="个人中心分类">
          {FEATURE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`feature-tab${activeTab === tab.id ? ' is-active' : ''}`}
              aria-current={activeTab === tab.id ? 'page' : undefined}
              onClick={() => setActiveTab(tab.id)}
            >
              <span className="feature-tab-glyph" aria-hidden="true">
                {tab.glyph}
              </span>
              <span className="feature-tab-copy">
                <strong>{tab.label}</strong>
                <small>{tab.hint}</small>
              </span>
            </button>
          ))}
          <div className="feature-nav-note">
            <span>快捷操作页</span>
            <small>大厅、聊天、房间与语音控制。</small>
            <button type="button" className="small-button" onClick={onOpenQuickActions}>
              打开快捷操作
            </button>
          </div>
        </nav>

        <div className="feature-content">
          {activeTab === 'profile' ? (
            <div className="feature-stack">
              <section
                className="feature-card profile-hero-card"
                aria-labelledby="feature-profile-heading"
              >
                <div className="profile-hero">
                  <span className="profile-avatar" aria-hidden="true">
                    {initialOf(user.nickname)}
                  </span>
                  <div className="profile-main">
                    <p className="feature-eyebrow">当前官服账号</p>
                    <h3 id="feature-profile-heading" className="profile-name">
                      {user.nickname}
                    </h3>
                    <p className="profile-email">{user.email}</p>
                    {user.emailVerifiedAt ? null : (
                      <div className="profile-verify-row">
                        <span>邮箱尚未验证。</span>
                        <button
                          type="button"
                          className="small-button"
                          disabled={sendingVerification}
                          onClick={() => void handleResendVerification()}
                        >
                          {sendingVerification ? '发送中…' : '重新发送验证邮件'}
                        </button>
                      </div>
                    )}
                    <div className="profile-badges">
                      <span
                        className={`status-pill ${socketConnected ? 'status-pill-online' : 'status-pill-offline'}`}
                      >
                        <span className="status-dot" aria-hidden="true" />
                        {socketConnected ? '实时连接正常' : '实时连接中断'}
                      </span>
                      <span
                        className={`status-pill ${user.emailVerifiedAt ? 'status-pill-online' : 'status-pill-muted'}`}
                      >
                        {user.emailVerifiedAt ? '邮箱已验证' : '邮箱未验证'}
                      </span>
                      <span className="status-pill status-pill-muted">
                        {room ? room.displayName : '未进入房间'}
                      </span>
                      {lobby ? (
                        <span className="status-pill status-pill-muted">
                          {lobby.livingRooms.length} 间客厅 · {lobby.bedroomSummary.total} 间卧室
                        </span>
                      ) : null}
                    </div>
                    <span className="profile-joined">加入于 {formatDate(user.createdAt)}</span>
                  </div>
                  <button
                    type="button"
                    className="small-button profile-copy-button"
                    onClick={() => void handleCopyFriendCode()}
                  >
                    {copiedFriendCode ? '已复制' : '复制好友码'}
                  </button>
                </div>

                <div className="profile-code-row">
                  <span>好友码</span>
                  <code>{user.friendCode}</code>
                  <span className="profile-code-hint">
                    好友申请时使用；账号与好友只在官服生效。
                  </span>
                </div>

                {profileFeedback ? (
                  <p
                    className={`settings-feedback${profileFeedback.kind === 'error' ? ' is-error' : ''}`}
                    role={profileFeedback.kind === 'error' ? 'alert' : 'status'}
                  >
                    {profileFeedback.text}
                  </p>
                ) : null}

                <div className="feature-stat-grid">
                  <div className="feature-stat">
                    <span className="feature-stat-label">好友</span>
                    <strong className="feature-stat-value">
                      {lobby ? `${friendsOnlineCount} / ${friendTotal}` : '—'}
                    </strong>
                    <span className="feature-stat-meta">
                      {lobby
                        ? `${friendsOnlineCount} 位在线，共 ${friendTotal} 位好友`
                        : '等待大厅数据'}
                    </span>
                  </div>
                  <div className="feature-stat">
                    <span className="feature-stat-label">好友申请</span>
                    <strong className="feature-stat-value">
                      {lobby ? incomingRequestCount : '—'}
                    </strong>
                    <span className="feature-stat-meta">
                      {lobby
                        ? `还有 ${outgoingRequestCount} 条已发出，等待对方回应`
                        : '等待大厅数据'}
                    </span>
                  </div>
                  <div className="feature-stat">
                    <span className="feature-stat-label">当前房间</span>
                    <strong className="feature-stat-value is-small">
                      {room ? room.displayName : '未进入'}
                    </strong>
                    <span className="feature-stat-meta">
                      {room
                        ? `${members.length} / ${room.capacity} 人 · ${room.type === 'living' ? '客厅' : '卧室'}`
                        : '可在快捷操作页中进入'}
                    </span>
                  </div>
                  <div className="feature-stat">
                    <span className="feature-stat-label">语音</span>
                    <strong className="feature-stat-value is-small">{voiceStatusLabel}</strong>
                    <span className="feature-stat-meta">{voiceStatusMeta}</span>
                  </div>
                </div>
              </section>

              <section
                className="feature-card settings-section"
                aria-labelledby="feature-nickname-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">房间中显示的名字</p>
                    <h3 id="feature-nickname-heading" className="settings-section-title">
                      昵称
                    </h3>
                  </div>
                  <span className="feature-card-chip">每 24 小时可改一次</span>
                </div>
                <form className="nickname-form" onSubmit={handleNicknameSubmit}>
                  <label className="settings-field" htmlFor="feature-nickname-input">
                    <span className="settings-label">昵称</span>
                    <div className="nickname-input-row">
                      <input
                        id="feature-nickname-input"
                        className="settings-input"
                        type="text"
                        value={nicknameInput}
                        minLength={2}
                        maxLength={24}
                        autoComplete="nickname"
                        disabled={cooldownRemaining > 0 || savingNickname}
                        onChange={(event) => setNicknameInput(event.target.value)}
                      />
                      <button type="submit" className="small-button" disabled={!canSubmitNickname}>
                        {savingNickname ? '保存中…' : '保存昵称'}
                      </button>
                    </div>
                  </label>
                  <p className="settings-hint">
                    {cooldownRemaining > 0
                      ? `24 小时内只能修改一次昵称，还需等待 ${formatCooldown(cooldownRemaining)}。`
                      : '修改后立即在房间成员与聊天中生效；每 24 小时只能修改一次。'}
                  </p>
                </form>
                {nicknameFeedback ? (
                  <p
                    className={`settings-feedback${nicknameFeedback.kind === 'error' ? ' is-error' : ''}`}
                    role={nicknameFeedback.kind === 'error' ? 'alert' : 'status'}
                  >
                    {nicknameFeedback.text}
                  </p>
                ) : null}
              </section>

              <section
                className="feature-card settings-section"
                aria-labelledby="feature-privacy-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">谁能找到你</p>
                    <h3 id="feature-privacy-heading" className="settings-section-title">
                      隐私与好友访问
                    </h3>
                  </div>
                </div>
                <label className="settings-switch-row">
                  <input
                    type="checkbox"
                    checked={user.settings.invisible}
                    disabled={savingSettings}
                    onChange={(event) => void updateSetting({ invisible: event.target.checked })}
                  />
                  <span>
                    <strong>隐身模式</strong>
                    <small>好友看不到你在线，也看不到你所在的房间。</small>
                  </span>
                </label>
                <label className="settings-switch-row">
                  <input
                    type="checkbox"
                    checked={user.settings.allowFriendJoin}
                    disabled={savingSettings}
                    onChange={(event) =>
                      void updateSetting({ allowFriendJoin: event.target.checked })
                    }
                  />
                  <span>
                    <strong>允许好友加入我的卧室</strong>
                    <small>好友可以从好友列表进入你当前所在的卧室。</small>
                  </span>
                </label>
                {settingsFeedback ? (
                  <p
                    className={`settings-feedback${settingsFeedback.kind === 'error' ? ' is-error' : ''}`}
                    role={settingsFeedback.kind === 'error' ? 'alert' : 'status'}
                  >
                    {settingsFeedback.text}
                  </p>
                ) : null}
              </section>
            </div>
          ) : null}

          {activeTab === 'avatar' ? (
            <div className="feature-stack">
              <section
                className="feature-card settings-section"
                aria-labelledby="feature-avatar-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">舞台外观</p>
                    <h3 id="feature-avatar-heading" className="settings-section-title">
                      化身模型
                    </h3>
                  </div>
                  <span className="feature-card-chip">{customAvatarCount} 个自定义</span>
                </div>
                <p className="settings-hint">
                  把 Live2D 模型文件夹放到服务器的 content/avatars/custom 目录（每个文件夹包含
                  model3.json 或
                  *.model3.json），再刷新列表。切换只保存在当前浏览器，不会同步给房间里的其他人。
                </p>
                {avatarModelsError ? (
                  <p className="settings-feedback is-error" role="alert">
                    {avatarModelsError}
                  </p>
                ) : null}
                <ul className="avatar-model-list">
                  {avatarModels.map((model) => {
                    const isActive =
                      model.kind === selectedAvatar.kind && model.id === selectedAvatar.id
                    return (
                      <li className="avatar-model-row" key={`${model.kind}:${model.id}`}>
                        <div className="avatar-model-copy">
                          <strong>{model.name}</strong>
                          <small>{model.kind === 'builtin' ? '内置模型' : '自定义模型'}</small>
                        </div>
                        <button
                          type="button"
                          className={`small-button${isActive ? ' is-live' : ''}`}
                          style={{ flexShrink: 0 }}
                          disabled={isActive}
                          onClick={() => onSelectAvatar(model)}
                        >
                          {isActive ? '当前使用' : '使用'}
                        </button>
                      </li>
                    )
                  })}
                </ul>
                <div className="feature-actions">
                  <button
                    type="button"
                    className="small-button"
                    disabled={avatarModelsLoading}
                    onClick={() => void onRefreshAvatarModels()}
                  >
                    {avatarModelsLoading ? '读取中…' : '刷新模型列表'}
                  </button>
                  <span className="voice-reason">
                    {customAvatarCount > 0
                      ? `已读取 ${customAvatarCount} 个自定义模型`
                      : '当前只有内置模型'}
                  </span>
                </div>
                <p className="settings-hint">
                  自定义模型的表情和动作按钮仍使用内置模型的项目名称；模型里没有的项目会被忽略。切换不会上传模型文件，也不会同步给房间里的其他人。
                </p>
              </section>
            </div>
          ) : null}

          {activeTab === 'voice' ? (
            <div className="feature-stack">
              <section
                className="feature-card settings-section"
                aria-labelledby="feature-voice-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">语音串流</p>
                    <h3 id="feature-voice-heading" className="settings-section-title">
                      房间语音
                    </h3>
                  </div>
                  <span
                    className={`feature-card-chip${voice.phase === 'connected' ? ' is-live' : ''}`}
                  >
                    {voiceStatusLabel}
                  </span>
                </div>
                <p className="settings-hint">
                  进入房间后可以连接语音。语音由 LiveKit 提供，麦克风默认开启，也可以只听不说。
                </p>
                <div className="voice-summary-grid">
                  <div className="voice-summary-item">
                    <span className="voice-summary-label">当前房间</span>
                    <strong>{room ? room.displayName : '尚未进入房间'}</strong>
                    <small>
                      {room ? `${members.length} / ${room.capacity} 人` : '先进入一个房间'}
                    </small>
                  </div>
                  <div className="voice-summary-item">
                    <span className="voice-summary-label">语音服务</span>
                    <strong>
                      {voiceEnabled === null ? '检查中' : voiceEnabled ? '已启用' : '未启用'}
                    </strong>
                    <small>
                      {voiceEnabled === false ? '服务端尚未配置 LiveKit' : '官服 LiveKit 端点'}
                    </small>
                  </div>
                  <div className="voice-summary-item">
                    <span className="voice-summary-label">麦克风</span>
                    <strong>
                      {voice.phase === 'connected' ? (voice.micEnabled ? '已开启' : '未开启') : '—'}
                    </strong>
                    <small>
                      {voice.phase === 'connected' ? '可在下方或房间控制条开关' : '连接后可控制'}
                    </small>
                  </div>
                  <div className="voice-summary-item">
                    <span className="voice-summary-label">语音成员</span>
                    <strong>
                      {voice.phase === 'connected' ? `${voiceParticipantCount} 人` : '—'}
                    </strong>
                    <small>{voice.phase === 'connected' ? '包含你自己' : '连接后统计'}</small>
                  </div>
                </div>

                <div className="feature-actions">
                  {!room ? (
                    <button type="button" className="primary-button" onClick={onOpenLobby}>
                      前往官方大厅
                    </button>
                  ) : voice.phase === 'connected' ? (
                    <>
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
                      {!voice.canPlayAudio ? (
                        <button type="button" className="small-button" onClick={onResumeAudio}>
                          开启声音
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="primary-button"
                      disabled={Boolean(voiceIdleReason) || voice.phase === 'connecting'}
                      onClick={onConnectVoice}
                    >
                      {voice.phase === 'connecting' ? '正在连接语音…' : '连接房间语音'}
                    </button>
                  )}
                  <span className="voice-reason">
                    {voice.phase === 'connected'
                      ? voice.micEnabled
                        ? '麦克风已开启'
                        : '只听模式'
                      : (voiceIdleReason ?? '连接后自动加入当前房间的语音')}
                  </span>
                </div>

                {voice.phase === 'connected' && !voice.canPlayAudio ? (
                  <p className="settings-hint voice-playback-hint">
                    浏览器阻止了自动播放音频，请点击“开启声音”后再收听。
                  </p>
                ) : null}
              </section>

              <section
                className="feature-card settings-section"
                aria-labelledby="feature-volume-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">只影响你听到的声音</p>
                    <h3 id="feature-volume-heading" className="settings-section-title">
                      同房间成员语音音量
                    </h3>
                  </div>
                </div>
                {voiceEnabled === false ? (
                  <p className="settings-hint">
                    官服尚未配置语音服务，连接语音后这里会列出可调节的成员。
                  </p>
                ) : voice.phase !== 'connected' ? (
                  <p className="settings-hint">
                    连接房间语音后，可以在这里分别调低或提高每位成员的声音。
                  </p>
                ) : voiceParticipants.length === 0 ? (
                  <p className="settings-hint">语音已连接，但房间里还没有其他语音成员。</p>
                ) : (
                  <>
                    <ul className="volume-list">
                      {voiceParticipants.map((participant) => {
                        const name = memberNames.get(participant.identity) ?? participant.name
                        const output = participant.volume === 0 ? '静音' : `${participant.volume}%`
                        return (
                          <li className="volume-row" key={participant.identity}>
                            <div className="volume-row-heading">
                              <span className="volume-name">{name}</span>
                              <span className="volume-value">{output}</span>
                            </div>
                            <div className="volume-controls">
                              <input
                                type="range"
                                className="volume-slider"
                                min={VOICE_VOLUME_MIN}
                                max={VOICE_VOLUME_MAX}
                                step={5}
                                value={participant.volume}
                                aria-label={`调整 ${name} 的语音音量`}
                                onChange={(event) =>
                                  voice.setUserVolume(
                                    participant.identity,
                                    Number(event.target.value),
                                  )
                                }
                              />
                              <button
                                type="button"
                                className="text-button"
                                disabled={participant.volume === 100}
                                onClick={() => voice.setUserVolume(participant.identity, 100)}
                              >
                                重置
                              </button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                    <p className="settings-hint">
                      0% 为静音，100% 为原始音量，最高可调到
                      200%。音量只保存在当前浏览器，只影响你听到的声音。
                    </p>
                  </>
                )}
              </section>

              <section
                className="feature-card settings-section"
                aria-labelledby="feature-room-members-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">当前房间</p>
                    <h3 id="feature-room-members-heading" className="settings-section-title">
                      房间成员
                    </h3>
                  </div>
                  {room ? <span className="feature-card-chip">{room.displayName}</span> : null}
                </div>
                {room ? (
                  <ul className="member-chips">
                    {members.map((member) => {
                      const inVoice =
                        selfInVoice && (member.id === user.id || voiceIdentities.has(member.id))
                      return (
                        <li
                          className={`member-chip${member.id === user.id ? ' is-self' : ''}`}
                          key={member.id}
                        >
                          {member.nickname}
                          {member.id === user.id ? '（你）' : ''}
                          {inVoice ? (
                            <span className="member-voice-badge" title="已在语音中">
                              语音
                            </span>
                          ) : null}
                        </li>
                      )
                    })}
                    {members.length === 0 ? (
                      <li className="member-empty">正在等成员信息…</li>
                    ) : null}
                  </ul>
                ) : (
                  <p className="settings-hint">进入房间后，这里会列出当前成员和语音状态。</p>
                )}
              </section>
            </div>
          ) : null}

          {activeTab === 'notifications' ? (
            <div className="feature-stack">
              <section
                className="feature-card settings-section"
                aria-labelledby="feature-notification-preferences-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">提醒偏好</p>
                    <h3
                      id="feature-notification-preferences-heading"
                      className="settings-section-title"
                    >
                      通知设置
                    </h3>
                  </div>
                  <span className="feature-card-chip">{notifications.history.length} 条记录</span>
                </div>
                <p className="settings-hint">
                  通知偏好和历史只保存在当前浏览器；自定义通知会立即显示，并留在最近记录中。
                </p>
                <label className="settings-switch-row">
                  <input
                    type="checkbox"
                    checked={notifications.preferences.inApp}
                    onChange={(event) =>
                      notifications.updatePreferences({ inApp: event.target.checked })
                    }
                  />
                  <span>
                    <strong>应用内弹窗</strong>
                    <small>页面可见时，用页面上的弹出卡片提醒新的房间和好友事件。</small>
                  </span>
                </label>
                <label className="settings-switch-row">
                  <input
                    type="checkbox"
                    checked={browserActive}
                    disabled={
                      browserPermissionBusy || notifications.browserPermission === 'unsupported'
                    }
                    onChange={(event) => void handleBrowserToggle(event.target.checked)}
                  />
                  <span>
                    <strong>后台系统通知</strong>
                    <small>{BROWSER_PERMISSION_TEXT[notifications.browserPermission]}</small>
                  </span>
                </label>
                <label className="settings-switch-row">
                  <input
                    type="checkbox"
                    checked={notifications.preferences.chat}
                    onChange={(event) =>
                      notifications.updatePreferences({ chat: event.target.checked })
                    }
                  />
                  <span>
                    <strong>房间消息</strong>
                    <small>聊天面板关闭或页面在后台时，提醒新的聊天消息。</small>
                  </span>
                </label>
                <label className="settings-switch-row">
                  <input
                    type="checkbox"
                    checked={notifications.preferences.friendRequests}
                    onChange={(event) =>
                      notifications.updatePreferences({ friendRequests: event.target.checked })
                    }
                  />
                  <span>
                    <strong>好友申请</strong>
                    <small>收到新的好友申请时提醒。</small>
                  </span>
                </label>
                <label className="settings-switch-row">
                  <input
                    type="checkbox"
                    checked={notifications.preferences.friendOnline}
                    onChange={(event) =>
                      notifications.updatePreferences({ friendOnline: event.target.checked })
                    }
                  />
                  <span>
                    <strong>好友上线</strong>
                    <small>好友从离线变为在线时提醒。</small>
                  </span>
                </label>
                <p className="settings-hint">
                  系统通知只在页面隐藏时使用；如果浏览器没有授予权限，就只保留应用内提醒和通知历史。
                </p>
              </section>

              <section
                className="feature-card settings-section"
                aria-labelledby="feature-custom-notification-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">只在本机显示</p>
                    <h3 id="feature-custom-notification-heading" className="settings-section-title">
                      自定义通知
                    </h3>
                  </div>
                </div>
                <p className="settings-hint">
                  写一条提醒自己的通知，用来测试提醒样式或留下一条短消息。它不会发送给其他玩家。
                </p>
                <form className="custom-notification-form" onSubmit={handleCustomSubmit}>
                  <div className="custom-notification-row">
                    <label className="settings-field" htmlFor="custom-notification-title">
                      <span className="settings-label">标题</span>
                      <input
                        id="custom-notification-title"
                        className="settings-input"
                        type="text"
                        value={customTitle}
                        maxLength={40}
                        placeholder="例如：该休息一下啦"
                        onChange={(event) => setCustomTitle(event.target.value)}
                      />
                    </label>
                    <label className="settings-field" htmlFor="custom-notification-tone">
                      <span className="settings-label">提醒语气</span>
                      <select
                        id="custom-notification-tone"
                        className="settings-input custom-notification-select"
                        value={customTone}
                        onChange={(event) => setCustomTone(event.target.value as NotificationTone)}
                      >
                        {NOTIFICATION_TONES.map((tone) => (
                          <option key={tone} value={tone}>
                            {NOTIFICATION_TONE_LABELS[tone]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="settings-field" htmlFor="custom-notification-body">
                    <span className="settings-label">通知内容</span>
                    <textarea
                      id="custom-notification-body"
                      className="settings-input custom-notification-textarea"
                      rows={3}
                      maxLength={160}
                      value={customBody}
                      placeholder="想对自己说什么？"
                      onChange={(event) => setCustomBody(event.target.value)}
                    />
                  </label>
                  <div className="custom-notification-actions">
                    <p className="settings-hint">
                      自定义通知不受消息类别开关影响，会立即显示在页面上，并记录到通知历史。
                    </p>
                    <button
                      type="submit"
                      className="small-button"
                      disabled={!canSendCustomNotification}
                    >
                      显示通知
                    </button>
                  </div>
                </form>
                {notificationFeedback ? (
                  <p
                    className={`settings-feedback${notificationFeedback.kind === 'error' ? ' is-error' : ''}`}
                    role={notificationFeedback.kind === 'error' ? 'alert' : 'status'}
                  >
                    {notificationFeedback.text}
                  </p>
                ) : null}
              </section>

              <section
                className="feature-card settings-section"
                aria-labelledby="feature-notification-history-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">保存在当前浏览器</p>
                    <h3
                      id="feature-notification-history-heading"
                      className="settings-section-title"
                    >
                      通知历史
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    disabled={notifications.history.length === 0}
                    onClick={handleClearHistory}
                  >
                    清空历史
                  </button>
                </div>
                {notifications.history.length === 0 ? (
                  <p className="settings-hint">
                    还没有通知记录。新消息、好友事件或自定义通知会出现在这里。
                  </p>
                ) : (
                  <ul className="notification-history-list">
                    {notifications.history.map((notification) => (
                      <li
                        key={notification.id}
                        className={`notification-history-item tone-${notification.tone}`}
                      >
                        <div className="notification-history-head">
                          <span className="notification-history-category">
                            {NOTIFICATION_CATEGORY_LABELS[notification.category]}
                          </span>
                          <time dateTime={new Date(notification.createdAt).toISOString()}>
                            {formatNotificationTime(notification.createdAt)}
                          </time>
                        </div>
                        <strong>{notification.title}</strong>
                        <p>{notification.body}</p>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="settings-hint">
                  最多保留最近 30 条通知记录；打开这个分类时会将它们标为已读，清空历史操作不可恢复。
                </p>
              </section>
            </div>
          ) : null}

          {activeTab === 'about' ? (
            <div className="feature-stack">
              <section
                className="feature-card settings-section"
                aria-labelledby="feature-server-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">连接</p>
                    <h3 id="feature-server-heading" className="settings-section-title">
                      服务器
                    </h3>
                  </div>
                </div>
                <p className="settings-hint">
                  当前页面连接的是下面这个服务器。切换后需要重新登录，账号与房间状态不会跟随。
                </p>
                <ServerSwitcher />
              </section>

              <section
                className="feature-card settings-section"
                aria-labelledby="feature-about-heading"
              >
                <div className="feature-card-heading">
                  <div>
                    <p className="feature-eyebrow">LiveHouseStage 官服</p>
                    <h3 id="feature-about-heading" className="settings-section-title">
                      项目与署名
                    </h3>
                  </div>
                </div>
                <div className="about-credit">
                  <span className="about-credit-label">客厅背景 · 合作画师</span>
                  <strong>{LIVING_ROOM_ARTIST}</strong>
                  <small>
                    客厅的四张背景作品——白昼、晚霞、深夜暖光、深夜——均由画师 {LIVING_ROOM_ARTIST}{' '}
                    提供。
                  </small>
                </div>
                <dl className="about-facts">
                  <div>
                    <dt>房间容量</dt>
                    <dd>
                      客厅 {LIVING_ROOM_CAPACITY} 人 · 卧室 {BEDROOM_CAPACITY} 人
                    </dd>
                  </div>
                  <div>
                    <dt>房间数量</dt>
                    <dd>
                      {lobby
                        ? `${lobby.livingRooms.length} 间客厅 · ${lobby.bedroomSummary.total} 间卧室`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>语音串流</dt>
                    <dd>
                      {voiceEnabled === false ? '当前未启用（服务端未配置 LiveKit）' : 'LiveKit'}
                    </dd>
                  </div>
                  <div>
                    <dt>实时连接</dt>
                    <dd>WebSocket + MessagePack</dd>
                  </div>
                  <div>
                    <dt>数据存储</dt>
                    <dd>首版官服使用内存存储；服务重启后账号、好友与房间状态会清空。</dd>
                  </div>
                  <div>
                    <dt>通知与音量</dt>
                    <dd>只保存在当前浏览器，不会同步到其他设备，也不会影响其他玩家。</dd>
                  </div>
                </dl>
                <p className="settings-hint">
                  账号与好友只在官服生效；更多快捷操作请前往快捷操作页。
                </p>
                <div className="feature-actions">
                  <button type="button" className="small-button" onClick={onOpenQuickActions}>
                    打开快捷操作
                  </button>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </div>

      <footer className="feature-footer">
        <p className="feature-credit">客厅背景：{LIVING_ROOM_ARTIST}（合作画师）</p>
        <button type="button" className="danger-button" onClick={handleLogout}>
          退出登录
        </button>
      </footer>
    </PageShell>
  )
}
