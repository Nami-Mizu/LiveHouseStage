import type { FriendPresence, IncomingFriendRequest, LobbyView } from '@lhs/protocol'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { api, getErrorMessage } from '../api'
import { findScene, LIVING_ROOM_ARTIST } from '../scenes'
import { Modal } from './Modal'

type LobbyTab = 'rooms' | 'friends'

interface LobbyFeedback {
  kind: 'info' | 'error'
  text: string
}

interface LobbyPanelProps {
  lobby: LobbyView
  connected: boolean
  currentRoomId: string | null
  onClose: () => void
  onJoinLivingAuto: () => void
  onJoinLivingSpecific: (roomId: string) => void
  onJoinBedroomEmpty: () => void
  onJoinBedroomFriend: (friendId: string) => void
}

function sceneLabel(sceneKey: string): string {
  return findScene(sceneKey)?.label ?? sceneKey
}

export function LobbyPanel({
  lobby,
  connected,
  currentRoomId,
  onClose,
  onJoinLivingAuto,
  onJoinLivingSpecific,
  onJoinBedroomEmpty,
  onJoinBedroomFriend,
}: LobbyPanelProps) {
  const [tab, setTab] = useState<LobbyTab>('rooms')
  const [code, setCode] = useState('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<LobbyFeedback | null>(null)
  const [copied, setCopied] = useState(false)

  const joinDisabled = currentRoomId !== null || !connected
  const joinBlocker =
    currentRoomId !== null
      ? '你已在房间中，先从房间控制台离开才能切换。'
      : connected
        ? null
        : '与官服的连接已断开，暂时不能加入房间。'

  const availableLiving = lobby.livingRooms.some((room) => room.occupancy < room.capacity)
  const emptyBedroom = lobby.bedroomSummary.empty > 0
  const bedroomFriends = lobby.friends.filter(
    (friend) => friend.online && friend.room?.type === 'bedroom',
  )

  const handleCopyCode = async () => {
    try {
      if (!navigator.clipboard) {
        throw new Error('clipboard unavailable')
      }
      await navigator.clipboard.writeText(lobby.user.friendCode)
      setCopied(true)
    } catch {
      setFeedback({ kind: 'error', text: '复制失败，请手动选择好友码复制。' })
    }
  }

  const handleAddFriend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const normalized = code.trim().toUpperCase()
    if (normalized.length !== 8) {
      setFeedback({ kind: 'error', text: '好友码应为 8 位字母或数字。' })
      return
    }

    setBusyKey('add-friend')
    setFeedback(null)
    try {
      await api.sendFriendRequest(normalized)
      setCode('')
      setFeedback({ kind: 'info', text: '好友申请已发送。' })
    } catch (error) {
      setFeedback({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setBusyKey(null)
    }
  }

  const handleRespond = async (request: IncomingFriendRequest, accept: boolean) => {
    setBusyKey(`request-${request.id}`)
    setFeedback(null)
    try {
      await api.respondFriendRequest(request.id, accept)
      setFeedback({
        kind: 'info',
        text: accept
          ? `已和「${request.from.nickname}」成为好友。`
          : `已拒绝「${request.from.nickname}」的好友申请。`,
      })
    } catch (error) {
      setFeedback({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setBusyKey(null)
    }
  }

  const handleRemoveFriend = async (friend: FriendPresence) => {
    if (!window.confirm(`确定删除好友「${friend.nickname}」吗？`)) {
      return
    }
    setBusyKey(`friend-${friend.id}`)
    setFeedback(null)
    try {
      await api.removeFriend(friend.id)
      setFeedback({ kind: 'info', text: `已删除好友「${friend.nickname}」。` })
    } catch (error) {
      setFeedback({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setBusyKey(null)
    }
  }

  const handleJoinFriendRoom = (friend: FriendPresence) => {
    if (!friend.room) {
      return
    }
    if (friend.room.type === 'bedroom') {
      onJoinBedroomFriend(friend.id)
    } else {
      onJoinLivingSpecific(friend.room.id)
    }
  }

  return (
    <Modal title="官方大厅" eyebrow="LIVEHOUSE STAGE" size="wide" onClose={onClose}>
      <div className="lobby-tabs" role="tablist" aria-label="大厅分类">
        <button
          id="lobby-tab-rooms"
          type="button"
          role="tab"
          aria-selected={tab === 'rooms'}
          aria-controls="lobby-panel-rooms"
          className={`lobby-tab${tab === 'rooms' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('rooms')
            setFeedback(null)
          }}
        >
          客厅与卧室
        </button>
        <button
          id="lobby-tab-friends"
          type="button"
          role="tab"
          aria-selected={tab === 'friends'}
          aria-controls="lobby-panel-friends"
          className={`lobby-tab${tab === 'friends' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('friends')
            setFeedback(null)
          }}
        >
          好友
          {lobby.friendRequests.incoming.length > 0
            ? ` · ${lobby.friendRequests.incoming.length}`
            : ''}
        </button>
      </div>

      {feedback ? (
        <p
          className={`lobby-feedback${feedback.kind === 'error' ? ' is-error' : ''}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
        >
          {feedback.text}
        </p>
      ) : null}

      {tab === 'rooms' ? (
        <div
          id="lobby-panel-rooms"
          className="lobby-tab-panel"
          role="tabpanel"
          aria-labelledby="lobby-tab-rooms"
        >
          {joinBlocker ? <p className="lobby-warning">{joinBlocker}</p> : null}

          <section className="lobby-section" aria-labelledby="lobby-living-heading">
            <div className="lobby-section-heading">
              <div>
                <h3 id="lobby-living-heading" className="lobby-section-title">
                  客厅
                </h3>
                <p className="lobby-section-meta">每间最多 12 人 · 自动进入人数最多的未满客厅</p>
              </div>
            </div>

            <button
              type="button"
              className="primary-button lobby-wide-button"
              disabled={joinDisabled || !availableLiving}
              onClick={onJoinLivingAuto}
            >
              {availableLiving ? '自动进入人数最多的客厅' : '客厅都已满'}
            </button>

            <div className="lobby-room-list">
              {lobby.livingRooms.map((room) => {
                const full = room.occupancy >= room.capacity
                const current = room.id === currentRoomId
                return (
                  <div className="lobby-room" key={room.id}>
                    <div className="lobby-room-main">
                      <div className="lobby-room-name">
                        {room.displayName}
                        <span className="lobby-room-scene">{sceneLabel(room.sceneKey)}</span>
                      </div>
                      <p className="lobby-room-meta">
                        {room.occupancy} / {room.capacity} 人在房间
                      </p>
                    </div>
                    <button
                      type="button"
                      className="small-button"
                      disabled={joinDisabled || full || current}
                      onClick={() => onJoinLivingSpecific(room.id)}
                    >
                      {current ? '当前房间' : full ? '已满' : '进入'}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="lobby-section" aria-labelledby="lobby-bedroom-heading">
            <div className="lobby-section-heading">
              <div>
                <h3 id="lobby-bedroom-heading" className="lobby-section-title">
                  卧室
                </h3>
                <p className="lobby-section-meta">
                  每间最多 6 人 · 共 {lobby.bedroomSummary.total} 间，空房{' '}
                  {lobby.bedroomSummary.empty} 间
                </p>
              </div>
            </div>

            <button
              type="button"
              className="primary-button lobby-wide-button"
              disabled={joinDisabled || !emptyBedroom}
              onClick={onJoinBedroomEmpty}
            >
              {emptyBedroom ? '进入空卧室' : '没有空卧室'}
            </button>

            {bedroomFriends.length > 0 ? (
              <div className="lobby-friend-rooms">
                <p className="lobby-sublabel">好友当前所在的卧室</p>
                <div className="lobby-room-list">
                  {bedroomFriends.map((friend) => (
                    <div className="lobby-room" key={friend.id}>
                      <div className="lobby-room-main">
                        <div className="lobby-room-name">{friend.nickname}</div>
                        <p className="lobby-room-meta">{friend.room?.displayName} · 好友卧室</p>
                      </div>
                      <button
                        type="button"
                        className="small-button"
                        disabled={joinDisabled}
                        onClick={() => onJoinBedroomFriend(friend.id)}
                      >
                        进入
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="lobby-hint">
                当前没有好友在卧室。没有空房时，可以回客厅，或在好友进入卧室后再来。
              </p>
            )}
          </section>
        </div>
      ) : (
        <div
          id="lobby-panel-friends"
          className="lobby-tab-panel"
          role="tabpanel"
          aria-labelledby="lobby-tab-friends"
        >
          <div className="friend-code-card">
            <p className="lobby-sublabel">我的好友码</p>
            <div className="friend-code-row">
              <code className="friend-code-value">{lobby.user.friendCode}</code>
              <button type="button" className="small-button" onClick={handleCopyCode}>
                {copied ? '已复制' : '复制'}
              </button>
            </div>
            <p className="lobby-hint">
              好友输入这串 8 位代码即可向你发送申请。账号与好友只在官服生效。
            </p>
          </div>

          <form className="friend-add-form" onSubmit={handleAddFriend}>
            <label className="sr-only" htmlFor="friend-code-input">
              好友码
            </label>
            <input
              id="friend-code-input"
              className="settings-input"
              type="text"
              value={code}
              maxLength={8}
              autoComplete="off"
              placeholder="输入 8 位好友码"
              onChange={(event) => setCode(event.target.value.toUpperCase())}
            />
            <button
              type="submit"
              className="small-button"
              disabled={busyKey !== null || code.trim().length !== 8}
            >
              {busyKey === 'add-friend' ? '发送中…' : '添加好友'}
            </button>
          </form>

          {lobby.friendRequests.incoming.length > 0 ? (
            <section className="lobby-section" aria-labelledby="lobby-requests-heading">
              <h3 id="lobby-requests-heading" className="lobby-section-title">
                待处理申请
              </h3>
              <ul className="friend-request-list">
                {lobby.friendRequests.incoming.map((request) => {
                  const busy = busyKey === `request-${request.id}`
                  return (
                    <li className="friend-request-row" key={request.id}>
                      <span>{request.from.nickname}</span>
                      <span className="friend-request-actions">
                        <button
                          type="button"
                          className="small-button"
                          disabled={busy}
                          onClick={() => void handleRespond(request, true)}
                        >
                          接受
                        </button>
                        <button
                          type="button"
                          className="small-button"
                          disabled={busy}
                          onClick={() => void handleRespond(request, false)}
                        >
                          拒绝
                        </button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}

          {lobby.friendRequests.outgoing.length > 0 ? (
            <section className="lobby-section" aria-labelledby="lobby-outgoing-heading">
              <h3 id="lobby-outgoing-heading" className="lobby-section-title">
                等待对方同意
              </h3>
              <ul className="friend-pending-list">
                {lobby.friendRequests.outgoing.map((request) => (
                  <li key={request.id}>{request.to.nickname}</li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="lobby-section" aria-labelledby="lobby-friends-heading">
            <h3 id="lobby-friends-heading" className="lobby-section-title">
              好友列表
            </h3>
            {lobby.friends.length === 0 ? (
              <p className="lobby-hint">还没有好友。输入好友码发送申请吧。</p>
            ) : (
              <ul className="friend-list">
                {lobby.friends.map((friend) => {
                  const inRoom = friend.online && friend.room
                  return (
                    <li className="friend-row" key={friend.id}>
                      <div className="friend-summary">
                        <span
                          className={`presence-dot${friend.online ? ' is-online' : ''}`}
                          aria-hidden="true"
                        />
                        <div>
                          <strong>{friend.nickname}</strong>
                          <p className="friend-status">
                            {friend.online
                              ? friend.room
                                ? friend.room.displayName
                                : '在线，尚未进入房间'
                              : '离线'}
                          </p>
                        </div>
                      </div>
                      <div className="friend-actions">
                        {inRoom && friend.room ? (
                          <button
                            type="button"
                            className="small-button"
                            disabled={joinDisabled}
                            onClick={() => handleJoinFriendRoom(friend)}
                          >
                            前往{friend.room.displayName}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="text-button danger-text"
                          disabled={busyKey !== null}
                          onClick={() => void handleRemoveFriend(friend)}
                        >
                          删除
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      <p className="lobby-footnote">客厅背景：{LIVING_ROOM_ARTIST}（合作画师）</p>
    </Modal>
  )
}
