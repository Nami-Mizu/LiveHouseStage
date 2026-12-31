import { useCallback, useEffect, useRef, useState } from 'react'

export type NotificationCategory = 'chat' | 'friend-request' | 'friend-online' | 'custom'
export type NotificationTone = 'info' | 'success' | 'warning'
export type BrowserNotificationPermission = NotificationPermission | 'unsupported'

export interface LocalNotification {
  id: string
  category: NotificationCategory
  tone: NotificationTone
  title: string
  body: string
  createdAt: number
  read: boolean
}

export interface NotificationPreferences {
  inApp: boolean
  browser: boolean
  chat: boolean
  friendRequests: boolean
  friendOnline: boolean
}

export interface LocalNotificationInput {
  category: NotificationCategory
  title: string
  body: string
  tone?: NotificationTone
}

const PREFERENCES_STORAGE_KEY = 'lhs.notification.preferences.v1'
const HISTORY_STORAGE_KEY = 'lhs.notification.history.v1'
const MAX_HISTORY = 30

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  chat: '房间消息',
  'friend-request': '好友申请',
  'friend-online': '好友上线',
  custom: '自定义',
}

export const NOTIFICATION_TONE_LABELS: Record<NotificationTone, string> = {
  info: '提示',
  success: '好消息',
  warning: '提醒',
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  inApp: true,
  browser: false,
  chat: true,
  friendRequests: true,
  friendOnline: false,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isNotificationCategory(value: unknown): value is NotificationCategory {
  return (
    value === 'chat' ||
    value === 'friend-request' ||
    value === 'friend-online' ||
    value === 'custom'
  )
}

function isNotificationTone(value: unknown): value is NotificationTone {
  return value === 'info' || value === 'success' || value === 'warning'
}

function isStoredNotification(value: unknown): value is StoredNotification {
  if (!isRecord(value)) {
    return false
  }
  return (
    typeof value.id === 'string' &&
    isNotificationCategory(value.category) &&
    isNotificationTone(value.tone) &&
    typeof value.title === 'string' &&
    typeof value.body === 'string' &&
    typeof value.createdAt === 'number' &&
    Number.isFinite(value.createdAt) &&
    typeof value.read === 'boolean'
  )
}

type StoredNotification = LocalNotification

function readPreferences(): NotificationPreferences {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY)
    if (!raw) {
      return { ...DEFAULT_NOTIFICATION_PREFERENCES }
    }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) {
      return { ...DEFAULT_NOTIFICATION_PREFERENCES }
    }
    return {
      inApp:
        typeof parsed.inApp === 'boolean' ? parsed.inApp : DEFAULT_NOTIFICATION_PREFERENCES.inApp,
      browser:
        typeof parsed.browser === 'boolean'
          ? parsed.browser
          : DEFAULT_NOTIFICATION_PREFERENCES.browser,
      chat: typeof parsed.chat === 'boolean' ? parsed.chat : DEFAULT_NOTIFICATION_PREFERENCES.chat,
      friendRequests:
        typeof parsed.friendRequests === 'boolean'
          ? parsed.friendRequests
          : DEFAULT_NOTIFICATION_PREFERENCES.friendRequests,
      friendOnline:
        typeof parsed.friendOnline === 'boolean'
          ? parsed.friendOnline
          : DEFAULT_NOTIFICATION_PREFERENCES.friendOnline,
    }
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES }
  }
}

function writePreferences(preferences: NotificationPreferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // localStorage may be unavailable in private modes; preferences then last for this page.
  }
}

function readHistory(): LocalNotification[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.filter(isStoredNotification).slice(0, MAX_HISTORY)
  } catch {
    return []
  }
}

function writeHistory(history: LocalNotification[]): void {
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history))
  } catch {
    // See writePreferences above.
  }
}

function readBrowserPermission(): BrowserNotificationPermission {
  if (typeof Notification === 'undefined') {
    return 'unsupported'
  }
  return Notification.permission
}

export function useLocalNotifications(onInApp: (notification: LocalNotification) => void) {
  const [preferences, setPreferences] = useState(readPreferences)
  const [history, setHistory] = useState(readHistory)
  const [browserPermission, setBrowserPermission] =
    useState<BrowserNotificationPermission>(readBrowserPermission)

  const preferencesRef = useRef(preferences)
  const historyRef = useRef(history)
  const onInAppRef = useRef(onInApp)
  const sequenceRef = useRef(0)

  useEffect(() => {
    onInAppRef.current = onInApp
  }, [onInApp])

  useEffect(() => {
    const refreshPermission = () => setBrowserPermission(readBrowserPermission())
    window.addEventListener('focus', refreshPermission)
    document.addEventListener('visibilitychange', refreshPermission)
    return () => {
      window.removeEventListener('focus', refreshPermission)
      document.removeEventListener('visibilitychange', refreshPermission)
    }
  }, [])

  const updatePreferences = useCallback((patch: Partial<NotificationPreferences>) => {
    const next = { ...preferencesRef.current, ...patch }
    preferencesRef.current = next
    setPreferences(next)
    writePreferences(next)
  }, [])

  const notify = useCallback((input: LocalNotificationInput): boolean => {
    const currentPreferences = preferencesRef.current
    if (input.category === 'chat' && !currentPreferences.chat) {
      return false
    }
    if (input.category === 'friend-request' && !currentPreferences.friendRequests) {
      return false
    }
    if (input.category === 'friend-online' && !currentPreferences.friendOnline) {
      return false
    }

    const title = input.title.trim()
    const body = input.body.trim()
    if (!title || !body) {
      return false
    }

    sequenceRef.current += 1
    const notification: LocalNotification = {
      id: `notification-${Date.now()}-${sequenceRef.current}`,
      category: input.category,
      tone: input.tone ?? 'info',
      title: title.slice(0, 80),
      body: body.slice(0, 400),
      createdAt: Date.now(),
      read: false,
    }

    const nextHistory = [notification, ...historyRef.current].slice(0, MAX_HISTORY)
    historyRef.current = nextHistory
    setHistory(nextHistory)
    writeHistory(nextHistory)

    if (input.category === 'custom' || currentPreferences.inApp) {
      onInAppRef.current(notification)
    }

    if (
      input.category !== 'custom' &&
      currentPreferences.browser &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      document.visibilityState === 'hidden'
    ) {
      try {
        new Notification(notification.title, {
          body: notification.body,
          icon: '/favicon.svg',
        })
      } catch {
        // Some browsers reject constructing a Notification outside a service worker.
      }
    }

    return true
  }, [])

  const markAllRead = useCallback(() => {
    const currentHistory = historyRef.current
    if (!currentHistory.some((notification) => !notification.read)) {
      return
    }
    const nextHistory = currentHistory.map((notification) =>
      notification.read ? notification : { ...notification, read: true },
    )
    historyRef.current = nextHistory
    setHistory(nextHistory)
    writeHistory(nextHistory)
  }, [])

  const clearHistory = useCallback(() => {
    historyRef.current = []
    setHistory([])
    writeHistory([])
  }, [])

  const requestBrowserPermission = useCallback(async (): Promise<BrowserNotificationPermission> => {
    if (typeof Notification === 'undefined') {
      setBrowserPermission('unsupported')
      return 'unsupported'
    }
    if (Notification.permission === 'granted' || Notification.permission === 'denied') {
      setBrowserPermission(Notification.permission)
      return Notification.permission
    }
    try {
      const permission = await Notification.requestPermission()
      setBrowserPermission(permission)
      return permission
    } catch {
      const permission = Notification.permission
      setBrowserPermission(permission)
      return permission
    }
  }, [])

  return {
    browserPermission,
    clearHistory,
    history,
    markAllRead,
    notify,
    preferences,
    requestBrowserPermission,
    unreadCount: history.reduce((count, notification) => count + (notification.read ? 0 : 1), 0),
    updatePreferences,
  }
}

export type LocalNotificationsController = ReturnType<typeof useLocalNotifications>
