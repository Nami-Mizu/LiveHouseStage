import type {
  ClientMessage,
  LobbyJoin,
  LobbyView,
  RoomMember,
  RoomView,
  SelfUser,
  ChatMessage as ServerChatMessage,
  ServerMessage,
} from '@lhs/protocol'
import { STAGE_SYNC_INTERVAL_MS, WS_PROTOCOL_VERSION } from '@lhs/protocol'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, api, getErrorMessage } from './api'
import {
  type AvatarModelOption,
  type AvatarSelection,
  BUILTIN_AVATAR_MODEL,
  customAvatarModelOption,
  DEFAULT_EXPRESSION_ID,
  readAvatarSelection,
  writeAvatarSelection,
} from './avatar'
import { type ChatMessage, createRoomWelcomeMessage } from './chat'
import { AccountMenu } from './components/AccountMenu'
import { AuthScreen } from './components/AuthScreen'
import { Brand } from './components/Brand'
import { ChatPanel } from './components/ChatPanel'
import { FeaturePage, type FeatureTab } from './components/FeaturePage'
import { LobbyPanel } from './components/LobbyPanel'
import { QuickActionsPage } from './components/QuickActionsPage'
import { RoomDock } from './components/RoomDock'
import { LobbySocket, type LobbySocketStatus } from './net/lobbySocket'
import {
  type LocalNotification,
  useLocalNotifications,
} from './notifications/useLocalNotifications'
import { DEFAULT_SCENE, findScene } from './scenes'
import {
  type StageMotion,
  type StageSpeech,
  StageView,
  type StageViewHandle,
} from './stage/StageView'
import { useVoice } from './voice/useVoice'

type AppPanel = 'lobby' | 'feature' | 'quick-actions'

interface Notice {
  id: number
  tone: 'info' | 'success' | 'warning' | 'error'
  title: string | null
  text: string
}

const TOAST_DURATION_MS = 4_000

function readInitialChatOpen(): boolean {
  return window.matchMedia('(min-width: 1040px)').matches
}

function toJoinMessage(join: LobbyJoin): ClientMessage {
  switch (join.option) {
    case 'living-auto':
      return { v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' }
    case 'living-specific':
      return {
        v: WS_PROTOCOL_VERSION,
        t: 'lobby.join',
        option: 'living-specific',
        roomId: join.roomId,
      }
    case 'bedroom-empty':
      return { v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'bedroom-empty' }
    case 'bedroom-friend':
      return {
        v: WS_PROTOCOL_VERSION,
        t: 'lobby.join',
        option: 'bedroom-friend',
        friendId: join.friendId,
      }
  }
}

function toChatMessage(message: ServerChatMessage, selfId: string | null): ChatMessage {
  return {
    id: message.id,
    kind: message.userId === selfId ? 'self' : 'other',
    author: message.nickname,
    text: message.text,
  }
}

export default function App() {
  const [session, setSession] = useState<SelfUser | null | undefined>(undefined)
  const [authNotice, setAuthNotice] = useState<string | null>(null)
  const [lobby, setLobby] = useState<LobbyView | null>(null)
  const [currentRoom, setCurrentRoom] = useState<RoomView | null>(null)
  const [members, setMembers] = useState<RoomMember[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [socketStatus, setSocketStatus] = useState<LobbySocketStatus>('disconnected')
  const [panel, setPanel] = useState<AppPanel | null>(null)
  const [featureTab, setFeatureTab] = useState<FeatureTab>('profile')
  const [chatOpen, setChatOpen] = useState(readInitialChatOpen)
  const [voiceEnabled, setVoiceEnabled] = useState<boolean | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [speech, setSpeech] = useState<StageSpeech | null>(null)
  const [expressionId, setExpressionId] = useState(DEFAULT_EXPRESSION_ID)
  const [motion, setMotion] = useState<StageMotion | null>(null)
  const [stageSyncReady, setStageSyncReady] = useState(false)
  const [customAvatarModels, setCustomAvatarModels] = useState<AvatarModelOption[]>([])
  const [avatarSelection, setAvatarSelection] = useState<AvatarSelection>(() =>
    readAvatarSelection(),
  )
  const [avatarModelsLoading, setAvatarModelsLoading] = useState(false)
  const [avatarModelsError, setAvatarModelsError] = useState<string | null>(null)

  const socketRef = useRef<LobbySocket | null>(null)
  const roomIdRef = useRef<string | null>(null)
  const panelRef = useRef<AppPanel | null>(null)
  const chatOpenRef = useRef(chatOpen)
  const knownIncomingRequestIdsRef = useRef<Set<string> | null>(null)
  const friendPresenceRef = useRef<Map<string, boolean> | null>(null)
  const noticeSequence = useRef(0)
  const speechSequence = useRef(0)
  const motionSequence = useRef(0)
  const lobbyAutoOpened = useRef(false)
  const stageApiRef = useRef<StageViewHandle | null>(null)
  const avatarModelsRequestRef = useRef(0)
  const avatarSelectionRef = useRef<AvatarSelection>(avatarSelection)
  const voice = useVoice()

  const sessionId = session?.id ?? null
  const currentRoomId = currentRoom?.id ?? null

  const showNotice = useCallback((tone: Notice['tone'], text: string, title?: string) => {
    noticeSequence.current += 1
    setNotice({ id: noticeSequence.current, tone, title: title ?? null, text })
  }, [])

  const handleInAppNotification = useCallback(
    (notification: LocalNotification) => {
      showNotice(notification.tone, notification.body, notification.title)
    },
    [showNotice],
  )

  const notifications = useLocalNotifications(handleInAppNotification)
  const notify = notifications.notify

  const setAppPanel = useCallback((next: AppPanel | null) => {
    panelRef.current = next
    setPanel(next)
  }, [])

  useEffect(() => {
    chatOpenRef.current = chatOpen
  }, [chatOpen])

  useEffect(() => {
    if (!notice) {
      return
    }
    const timer = window.setTimeout(() => setNotice(null), TOAST_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    let cancelled = false
    api
      .getSession()
      .then((user) => {
        if (!cancelled) {
          setSession(user)
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSession(null)
          setAuthNotice(getErrorMessage(error))
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!sessionId) {
      setVoiceEnabled(null)
      return
    }
    if (socketStatus !== 'connected') {
      return
    }
    let cancelled = false
    api
      .getVoiceStatus()
      .then((status) => {
        if (!cancelled) {
          setVoiceEnabled(status.enabled)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVoiceEnabled(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [sessionId, socketStatus])

  const refreshAvatarModels = useCallback(async () => {
    if (!sessionId) {
      avatarModelsRequestRef.current += 1
      setCustomAvatarModels([])
      setAvatarModelsLoading(false)
      setAvatarModelsError(null)
      return
    }

    const requestId = avatarModelsRequestRef.current + 1
    avatarModelsRequestRef.current = requestId
    setAvatarModelsLoading(true)
    setAvatarModelsError(null)

    try {
      const models = await api.getAvatarModels()
      if (requestId !== avatarModelsRequestRef.current) {
        return
      }
      const options = models.map(customAvatarModelOption)
      setCustomAvatarModels(options)
      const currentSelection = avatarSelectionRef.current
      if (
        currentSelection.kind === 'custom' &&
        !options.some((option) => option.id === currentSelection.id)
      ) {
        const nextSelection: AvatarSelection = { kind: 'builtin' }
        avatarSelectionRef.current = nextSelection
        setAvatarSelection(nextSelection)
        writeAvatarSelection(nextSelection)
      }
    } catch (error) {
      if (requestId === avatarModelsRequestRef.current) {
        setAvatarModelsError(getErrorMessage(error))
      }
    } finally {
      if (requestId === avatarModelsRequestRef.current) {
        setAvatarModelsLoading(false)
      }
    }
  }, [sessionId])

  useEffect(() => {
    if (!sessionId) {
      avatarModelsRequestRef.current += 1
      setCustomAvatarModels([])
      setAvatarModelsLoading(false)
      setAvatarModelsError(null)
      return
    }
    void refreshAvatarModels()
    return () => {
      avatarModelsRequestRef.current += 1
    }
  }, [sessionId, refreshAvatarModels])

  const handleSelectAvatar = useCallback((model: AvatarModelOption) => {
    const nextSelection: AvatarSelection =
      model.kind === 'builtin' ? { kind: 'builtin' } : { kind: 'custom', id: model.id }
    avatarSelectionRef.current = nextSelection
    setAvatarSelection(nextSelection)
    writeAvatarSelection(nextSelection)
  }, [])

  const clearRemoteStage = useCallback(() => {
    stageApiRef.current?.clearRemoteActors()
    voice.setRemoteSpatialPositions([])
  }, [voice.setRemoteSpatialPositions])

  const handleServerMessage = useCallback(
    (message: ServerMessage) => {
      switch (message.t) {
        case 'lobby.snapshot': {
          setSession(message.user)

          const incomingRequestIds = new Set(
            message.friendRequests.incoming.map((request) => request.id),
          )
          const knownRequestIds = knownIncomingRequestIdsRef.current
          if (knownRequestIds !== null) {
            const newRequests = message.friendRequests.incoming.filter(
              (request) => !knownRequestIds.has(request.id),
            )
            if (newRequests.length > 0) {
              const names = newRequests.map((request) => request.from.nickname).join('、')
              notify({
                category: 'friend-request',
                title:
                  newRequests.length === 1
                    ? '新的好友申请'
                    : `收到 ${newRequests.length} 条好友申请`,
                body: `${names} 想和你成为好友。打开官方大厅即可处理。`,
                tone: 'info',
              })
            }
          }
          knownIncomingRequestIdsRef.current = incomingRequestIds

          const previousPresence = friendPresenceRef.current
          if (previousPresence !== null) {
            const cameOnline = message.friends.filter(
              (friend) => previousPresence.get(friend.id) === false && friend.online,
            )
            if (cameOnline.length > 0) {
              const names = cameOnline.map((friend) => friend.nickname).join('、')
              notify({
                category: 'friend-online',
                title: cameOnline.length === 1 ? '好友上线了' : `${cameOnline.length} 位好友上线了`,
                body: `${names} 现在在线。`,
                tone: 'info',
              })
            }
          }
          friendPresenceRef.current = new Map(
            message.friends.map((friend) => [friend.id, friend.online]),
          )

          setLobby({
            user: message.user,
            livingRooms: message.livingRooms,
            bedroomSummary: message.bedroomSummary,
            friends: message.friends,
            friendRequests: message.friendRequests,
            currentRoomId: message.currentRoomId,
          })

          if (message.currentRoomId === null) {
            if (roomIdRef.current !== null) {
              roomIdRef.current = null
              setCurrentRoom(null)
              setMembers([])
              setMessages([])
              setSpeech(null)
              clearRemoteStage()
              setStageSyncReady(false)
              setAppPanel('lobby')
            }
            break
          }

          if (roomIdRef.current === message.currentRoomId) {
            const living = message.livingRooms.find((room) => room.id === message.currentRoomId)
            if (living) {
              setCurrentRoom(living)
            }
          }
          break
        }
        case 'room.joined': {
          clearRemoteStage()
          setStageSyncReady(true)
          roomIdRef.current = message.room.id
          setCurrentRoom(message.room)
          setMembers(message.members)
          setMessages([createRoomWelcomeMessage(message.room.displayName)])
          setSpeech(null)
          setAppPanel(null)
          break
        }
        case 'room.members': {
          if (roomIdRef.current === message.roomId) {
            setMembers(message.members)
          }
          break
        }
        case 'room.left': {
          if (roomIdRef.current === message.roomId) {
            roomIdRef.current = null
            setCurrentRoom(null)
            setMembers([])
            setMessages([])
            setSpeech(null)
            clearRemoteStage()
            setStageSyncReady(false)
            setAppPanel('lobby')
          }
          break
        }
        case 'room.scene': {
          if (roomIdRef.current === message.roomId) {
            setCurrentRoom((current) =>
              current && current.id === message.roomId
                ? { ...current, sceneKey: message.sceneKey }
                : current,
            )
          }
          break
        }
        case 'room.state': {
          if (roomIdRef.current !== message.roomId) {
            return
          }
          const remoteActors = message.actors.filter((actor) => actor.id !== sessionId)
          stageApiRef.current?.setRemoteActors(remoteActors)
          voice.setRemoteSpatialPositions(remoteActors)
          break
        }
        case 'stage.action': {
          if (roomIdRef.current === message.roomId && message.userId !== sessionId) {
            stageApiRef.current?.playRemoteMotion(message.userId, message.motionId)
          }
          break
        }
        case 'chat.message': {
          if (roomIdRef.current !== message.message.roomId) {
            return
          }
          const view = toChatMessage(message.message, sessionId)
          setMessages((current) => [...current, view])
          if (view.kind === 'self') {
            speechSequence.current += 1
            setSpeech({ id: speechSequence.current, text: view.text })
            break
          }

          const chatVisible =
            chatOpenRef.current &&
            panelRef.current === null &&
            document.visibilityState === 'visible'
          if (!chatVisible) {
            notify({
              category: 'chat',
              title: '新的房间消息',
              body: `${view.author}：${view.text}`,
              tone: 'info',
            })
          }
          break
        }
        case 'error': {
          showNotice('error', message.message)
          break
        }
      }
    },
    [clearRemoteStage, notify, sessionId, setAppPanel, showNotice, voice.setRemoteSpatialPositions],
  )

  useEffect(() => {
    if (!sessionId) {
      socketRef.current = null
      setSocketStatus('disconnected')
      setLobby(null)
      setCurrentRoom(null)
      setMembers([])
      setMessages([])
      setSpeech(null)
      clearRemoteStage()
      setStageSyncReady(false)
      roomIdRef.current = null
      return
    }

    const socket = new LobbySocket({
      onFatal: (message, kind) => {
        setSocketStatus('disconnected')
        if (kind === 'unauthorized') {
          setSession(null)
          setAuthNotice(message)
          setLobby(null)
          setCurrentRoom(null)
          setMembers([])
          setMessages([])
          setSpeech(null)
          setAppPanel(null)
          clearRemoteStage()
          setStageSyncReady(false)
          roomIdRef.current = null
          lobbyAutoOpened.current = false
          knownIncomingRequestIdsRef.current = null
          friendPresenceRef.current = null
          return
        }

        showNotice('error', message)
        if (roomIdRef.current !== null) {
          roomIdRef.current = null
          setCurrentRoom(null)
          setMembers([])
          setMessages([])
          setSpeech(null)
          clearRemoteStage()
          setStageSyncReady(false)
          if (panelRef.current === null) {
            setAppPanel('lobby')
          }
        }
      },
      onMessage: handleServerMessage,
      onStatus: (status) => {
        setSocketStatus(status)
        if (status !== 'connected') {
          setStageSyncReady(false)
        }
      },
    })
    socketRef.current = socket
    socket.connect()

    return () => {
      socket.close()
      if (socketRef.current === socket) {
        socketRef.current = null
      }
    }
  }, [clearRemoteStage, handleServerMessage, sessionId, setAppPanel, showNotice])

  useEffect(() => {
    if (currentRoomId === null || socketStatus !== 'connected' || !stageSyncReady) {
      return
    }
    const sendStageState = () => {
      const pose = stageApiRef.current?.getLocalStagePose()
      if (!pose) {
        return
      }
      voice.setSelfSpatialPosition(pose.x, pose.y)
      socketRef.current?.send({
        v: WS_PROTOCOL_VERSION,
        t: 'stage.update',
        x: pose.x,
        y: pose.y,
        facing: pose.facing,
        moving: pose.moving,
        expressionId: pose.expressionId,
      })
    }
    sendStageState()
    const timer = window.setInterval(sendStageState, STAGE_SYNC_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [currentRoomId, socketStatus, stageSyncReady, voice.setSelfSpatialPosition])

  useEffect(() => {
    if (!sessionId || !lobby || lobby.currentRoomId) {
      return
    }
    if (lobbyAutoOpened.current) {
      return
    }
    lobbyAutoOpened.current = true
    setAppPanel('lobby')
  }, [lobby, sessionId, setAppPanel])

  useEffect(() => {
    if (currentRoomId === null) {
      return
    }
    return () => {
      void voice.disconnect()
    }
  }, [currentRoomId, voice.disconnect])

  const handleAuthenticated = (user: SelfUser) => {
    setAuthNotice(null)
    setNotice(null)
    setSession(user)
    setLobby(null)
    setCurrentRoom(null)
    setMembers([])
    setMessages([])
    setSpeech(null)
    setAppPanel(null)
    setFeatureTab('profile')
    setVoiceEnabled(null)
    setSocketStatus('disconnected')
    setChatOpen(readInitialChatOpen())
    clearRemoteStage()
    roomIdRef.current = null
    lobbyAutoOpened.current = false
    knownIncomingRequestIdsRef.current = null
    friendPresenceRef.current = null
  }

  const handleLogout = async () => {
    socketRef.current?.close()
    let logoutError: string | null = null
    try {
      await api.logout()
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        logoutError = getErrorMessage(error)
      }
    }

    setAuthNotice(logoutError ? `已退出本页，但未能确认官服会话注销：${logoutError}` : null)
    setNotice(null)
    setSession(null)
    setLobby(null)
    setCurrentRoom(null)
    setMembers([])
    setMessages([])
    setSpeech(null)
    setVoiceEnabled(null)
    setAppPanel(null)
    setFeatureTab('profile')
    clearRemoteStage()
    roomIdRef.current = null
    lobbyAutoOpened.current = false
    knownIncomingRequestIdsRef.current = null
    friendPresenceRef.current = null
  }

  const handleUserUpdate = useCallback((user: SelfUser) => {
    setSession(user)
    setLobby((current) => (current ? { ...current, user } : current))
  }, [])

  const sendSocketMessage = useCallback(
    (message: ClientMessage): boolean => {
      const socket = socketRef.current
      if (!socket?.send(message)) {
        showNotice('error', '与官服的连接已断开，操作未发送。')
        return false
      }
      return true
    },
    [showNotice],
  )

  const handleJoin = (join: LobbyJoin) => {
    if (roomIdRef.current !== null) {
      showNotice('error', '你已经在房间中，请先离开当前房间。')
      return
    }
    sendSocketMessage(toJoinMessage(join))
  }

  const handleJoinLivingAuto = () => handleJoin({ option: 'living-auto' })
  const handleJoinLivingSpecific = (roomId: string) =>
    handleJoin({ option: 'living-specific', roomId })
  const handleJoinBedroomEmpty = () => handleJoin({ option: 'bedroom-empty' })
  const handleJoinBedroomFriend = (friendId: string) =>
    handleJoin({ option: 'bedroom-friend', friendId })

  const handleSend = (text: string): boolean => {
    if (roomIdRef.current === null) {
      showNotice('error', '请先进入房间后再发送消息。')
      return false
    }
    return sendSocketMessage({ v: WS_PROTOCOL_VERSION, t: 'chat.send', text })
  }

  const handleLeaveRoom = () => {
    if (sendSocketMessage({ v: WS_PROTOCOL_VERSION, t: 'room.leave' })) {
      void voice.disconnect()
    }
  }

  const handleMotion = (id: string) => {
    motionSequence.current += 1
    setMotion({ id, sequence: motionSequence.current })
    if (roomIdRef.current !== null && stageSyncReady) {
      sendSocketMessage({ v: WS_PROTOCOL_VERSION, t: 'stage.action', motionId: id })
    }
  }

  const handleConnectVoice = async () => {
    if (roomIdRef.current === null) {
      showNotice('error', '请先进入房间后再连接语音。')
      return
    }
    if (voiceEnabled !== true) {
      showNotice(
        'error',
        voiceEnabled === false ? '语音服务尚未配置。' : '正在检查语音服务，请稍后再试。',
      )
      return
    }

    try {
      const credentials = await api.getVoiceToken()
      const micEnabled = await voice.connect(credentials)
      if (roomIdRef.current !== null) {
        showNotice(
          'info',
          micEnabled
            ? '已连接房间语音，麦克风已开启。'
            : '已连接房间语音（只听模式），可在房间控制台开启麦克风。',
        )
      }
    } catch (error) {
      showNotice('error', `无法连接语音：${getErrorMessage(error)}`)
    }
  }

  const handleDisconnectVoice = () => {
    void voice.disconnect()
  }

  const handleToggleMic = async () => {
    try {
      await voice.toggleMicrophone()
    } catch (error) {
      showNotice('error', `无法切换麦克风：${getErrorMessage(error)}`)
    }
  }

  const handleResumeAudio = async () => {
    try {
      await voice.resumeAudio()
    } catch (error) {
      showNotice('error', `无法开启声音：${getErrorMessage(error)}`)
    }
  }

  const openLobby = () => {
    setAppPanel('lobby')
  }

  const openFeature = (tab: FeatureTab) => {
    setFeatureTab(tab)
    setAppPanel('feature')
  }

  const openQuickActions = () => {
    setAppPanel('quick-actions')
  }

  const closePanel = () => {
    setAppPanel(null)
  }

  const handleQuickToggleChat = () => {
    setChatOpen((open) => !open)
    setAppPanel(null)
  }

  const user = lobby?.user ?? session ?? null
  const scene = currentRoom ? (findScene(currentRoom.sceneKey) ?? DEFAULT_SCENE) : DEFAULT_SCENE
  const avatarModels = [BUILTIN_AVATAR_MODEL, ...customAvatarModels]
  const selectedAvatarModel =
    avatarSelection.kind === 'custom'
      ? (customAvatarModels.find((model) => model.id === avatarSelection.id) ??
        BUILTIN_AVATAR_MODEL)
      : BUILTIN_AVATAR_MODEL
  const activeAvatarModel = sessionId ? selectedAvatarModel : BUILTIN_AVATAR_MODEL
  const socketConnected = socketStatus === 'connected'
  const connectionLabel =
    socketStatus === 'connected'
      ? '官服已连接'
      : socketStatus === 'connecting'
        ? '连接中…'
        : '连接已断开'
  const incomingRequests = lobby?.friendRequests.incoming.length ?? 0

  return (
    <main className="app" data-room-scene={scene.id}>
      <StageView
        key={session ? 'stage-signed-in' : 'stage-signed-out'}
        backgroundsEnabled={Boolean(session)}
        scene={scene}
        speech={speech}
        expressionId={expressionId}
        motion={motion}
        avatarModelUrl={activeAvatarModel.modelUrl}
        avatarName={activeAvatarModel.name}
        members={members}
        apiRef={stageApiRef}
      />
      <div className="stage-vignette" aria-hidden="true" />

      {session === undefined ? (
        <div className="app-loading" role="status" aria-live="polite">
          <Brand subtitle="正在连接官服…" />
          <div className="app-loading-row">
            <span className="stage-spinner" aria-hidden="true" />
            正在检查登录状态…
          </div>
        </div>
      ) : null}

      {session === null ? (
        <AuthScreen notice={authNotice} onAuthenticated={handleAuthenticated} />
      ) : null}

      {session && user ? (
        <>
          <header className="topbar">
            <Brand subtitle="2.5D 虚拟社交空间 · 官服" />
            <div className="topbar-status">
              <span className={`status-pill${socketConnected ? '' : ' status-pill-muted'}`}>
                <span
                  className={`status-dot${socketConnected ? '' : ' is-offline'}`}
                  aria-hidden="true"
                />
                {connectionLabel}
              </span>
              {currentRoom ? (
                <span className="status-pill status-pill-muted">
                  {members.length} / {currentRoom.capacity} 人在房间
                </span>
              ) : null}
              <AccountMenu
                user={user}
                unreadNotifications={notifications.unreadCount}
                pendingFriendRequests={incomingRequests}
                onOpenProfile={() => openFeature('profile')}
                onOpenQuickActions={openQuickActions}
              />
            </div>
          </header>

          <div className="stage-hint" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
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

          {!lobby && !currentRoom ? (
            <div className="lobby-loading-card" role="status" aria-live="polite">
              <span className="stage-spinner" aria-hidden="true" />
              <div>
                <p className="lobby-loading-title">正在连接官方大厅…</p>
                <p className="lobby-loading-text">
                  {socketStatus === 'disconnected'
                    ? '连接暂时中断，正在重试。'
                    : '正在获取官方房间与好友状态。'}
                </p>
              </div>
            </div>
          ) : null}

          {lobby && !currentRoom && panel === null ? (
            <section className="empty-room-card" aria-label="尚未进入房间">
              <div>
                <p className="empty-room-eyebrow">官方大厅</p>
                <h2 className="empty-room-title">你还没有进入房间</h2>
                <p className="empty-room-text">进入客厅或空卧室，和房间里的成员聊天、语音。</p>
              </div>
              <button
                type="button"
                className="primary-button"
                disabled={!socketConnected}
                onClick={openLobby}
              >
                打开大厅
              </button>
            </section>
          ) : null}

          {currentRoom ? (
            <RoomDock
              room={currentRoom}
              members={members}
              selfId={user.id}
              socketConnected={socketConnected}
              voiceEnabled={voiceEnabled}
              voice={voice}
              onConnectVoice={() => void handleConnectVoice()}
              onDisconnectVoice={handleDisconnectVoice}
              onToggleMic={() => void handleToggleMic()}
              onResumeAudio={() => void handleResumeAudio()}
              onOpenSettings={() => openFeature('voice')}
              onLeave={handleLeaveRoom}
            />
          ) : null}

          {currentRoom && chatOpen ? (
            <ChatPanel
              roomName={currentRoom.displayName}
              onlineCount={members.length}
              connected={socketConnected}
              messages={messages}
              expressionId={expressionId}
              onExpressionSelect={setExpressionId}
              onMotion={handleMotion}
              onSend={handleSend}
              onClose={() => setChatOpen(false)}
            />
          ) : null}

          {currentRoom && !chatOpen && panel === null ? (
            <button
              type="button"
              className="chat-reopen"
              aria-controls="room-chat"
              aria-label="打开房间聊天"
              onClick={() => setChatOpen(true)}
            >
              <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
                <path
                  d="M4.2 4.8h11.6v8.4H9.2L6 16v-2.8H4.2z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
              <span>房间聊天</span>
            </button>
          ) : null}

          {lobby && panel === 'lobby' ? (
            <LobbyPanel
              lobby={lobby}
              connected={socketConnected}
              currentRoomId={currentRoomId}
              onClose={closePanel}
              onJoinLivingAuto={handleJoinLivingAuto}
              onJoinLivingSpecific={handleJoinLivingSpecific}
              onJoinBedroomEmpty={handleJoinBedroomEmpty}
              onJoinBedroomFriend={handleJoinBedroomFriend}
            />
          ) : null}

          {panel === 'feature' ? (
            <FeaturePage
              initialTab={featureTab}
              user={user}
              lobby={lobby}
              room={currentRoom}
              members={members}
              socketConnected={socketConnected}
              voiceEnabled={voiceEnabled}
              voice={voice}
              notifications={notifications}
              avatarModels={avatarModels}
              selectedAvatar={selectedAvatarModel}
              avatarModelsLoading={avatarModelsLoading}
              avatarModelsError={avatarModelsError}
              onRefreshAvatarModels={refreshAvatarModels}
              onSelectAvatar={handleSelectAvatar}
              onUserUpdate={handleUserUpdate}
              onConnectVoice={() => void handleConnectVoice()}
              onDisconnectVoice={handleDisconnectVoice}
              onToggleMic={() => void handleToggleMic()}
              onResumeAudio={() => void handleResumeAudio()}
              onOpenLobby={openLobby}
              onOpenQuickActions={openQuickActions}
              onLogout={() => void handleLogout()}
              onClose={closePanel}
            />
          ) : null}

          {panel === 'quick-actions' ? (
            <QuickActionsPage
              user={user}
              lobby={lobby}
              room={currentRoom}
              members={members}
              socketConnected={socketConnected}
              voiceEnabled={voiceEnabled}
              voice={voice}
              chatOpen={chatOpen}
              unreadNotifications={notifications.unreadCount}
              onJoinLivingAuto={handleJoinLivingAuto}
              onJoinBedroomEmpty={handleJoinBedroomEmpty}
              onLeaveRoom={handleLeaveRoom}
              onOpenLobby={openLobby}
              onToggleChat={handleQuickToggleChat}
              onConnectVoice={() => void handleConnectVoice()}
              onDisconnectVoice={handleDisconnectVoice}
              onToggleMic={() => void handleToggleMic()}
              onResumeAudio={() => void handleResumeAudio()}
              onOpenFeature={openFeature}
              onClose={closePanel}
            />
          ) : null}
        </>
      ) : null}

      {notice ? (
        <div
          className={`notice-toast is-${notice.tone}`}
          role={notice.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          <div className="notice-copy">
            {notice.title ? <strong className="notice-title">{notice.title}</strong> : null}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            className="notice-close"
            aria-label="关闭提示"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      ) : null}
    </main>
  )
}
