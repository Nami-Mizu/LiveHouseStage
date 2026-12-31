import type { SelfUser } from '@lhs/protocol'
import { useEffect, useId, useRef, useState } from 'react'

interface AccountMenuProps {
  user: SelfUser
  unreadNotifications: number
  pendingFriendRequests: number
  onOpenProfile: () => void
  onOpenQuickActions: () => void
}

function initialOf(nickname: string): string {
  return Array.from(nickname.trim())[0] ?? '客'
}

export function AccountMenu({
  user,
  unreadNotifications,
  pendingFriendRequests,
  onOpenProfile,
  onOpenQuickActions,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const triggerId = useId()
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const firstItemRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      ) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    firstItemRef.current?.focus()
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const handleOpenProfile = () => {
    setOpen(false)
    onOpenProfile()
  }

  const handleOpenQuickActions = () => {
    setOpen(false)
    onOpenQuickActions()
  }

  const initial = initialOf(user.nickname)
  const badge = unreadNotifications > 99 ? '99+' : String(unreadNotifications)

  return (
    <div className="account-menu" ref={menuRef}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className="account-button"
        aria-label={`主菜单${unreadNotifications > 0 ? `，${unreadNotifications} 条未读通知` : `，当前昵称：${user.nickname}`}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="account-avatar" aria-hidden="true">
          {initial}
        </span>
        <span className="account-name">{user.nickname}</span>
        <svg
          viewBox="0 0 20 20"
          width="13"
          height="13"
          aria-hidden="true"
          className="account-caret"
        >
          <path
            d="m5.5 8 4.5 4.5L14.5 8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {unreadNotifications > 0 ? (
          <span className="account-button-badge" aria-hidden="true">
            {badge}
          </span>
        ) : null}
      </button>

      {open ? (
        <div id={menuId} className="account-menu-panel" role="menu" aria-labelledby={triggerId}>
          <div className="account-menu-summary">
            <div className="account-menu-identity">
              <span className="account-menu-avatar" aria-hidden="true">
                {initial}
              </span>
              <div>
                <strong>{user.nickname}</strong>
                <span>{user.email}</span>
              </div>
            </div>
            <div className="account-menu-stats">
              <span>{unreadNotifications} 条未读通知</span>
              <span>{pendingFriendRequests} 条好友申请待处理</span>
            </div>
          </div>

          <button
            ref={firstItemRef}
            type="button"
            className="account-menu-item"
            role="menuitem"
            onClick={handleOpenProfile}
          >
            <span className="account-menu-glyph" aria-hidden="true">
              我
            </span>
            <span>
              <strong>个人中心</strong>
              <small>账号、语音、通知与署名</small>
            </span>
          </button>

          <button
            type="button"
            className="account-menu-item"
            role="menuitem"
            onClick={handleOpenQuickActions}
          >
            <span className="account-menu-glyph" aria-hidden="true">
              快
            </span>
            <span>
              <strong>快捷操作</strong>
              <small>大厅、聊天、语音等常用入口</small>
            </span>
          </button>

          <p className="account-menu-hint">主页面只保留菜单，常用动作都收在快捷操作页。</p>
        </div>
      ) : null}
    </div>
  )
}
