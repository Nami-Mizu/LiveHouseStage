import type { RoomMember, StageActor, StagePose } from '@lhs/protocol'
import { useEffect, useRef, useState } from 'react'
import { AVATAR_MODEL_URL, AVATAR_NAME } from '../avatar'
import type { SceneDefinition } from '../scenes'
import { StageEngine } from './StageEngine'

export interface StageSpeech {
  id: number
  text: string
}

export interface StageMotion {
  id: string
  sequence: number
}

export interface StageViewHandle {
  getLocalStagePose(): StagePose
  setRemoteActors(actors: readonly StageActor[]): void
  playRemoteMotion(userId: string, motionId: string): void
  clearRemoteActors(): void
}

export interface StageViewApiRef {
  current: StageViewHandle | null
}

interface StageViewProps {
  scene: SceneDefinition
  speech: StageSpeech | null
  expressionId: string
  motion: StageMotion | null
  backgroundsEnabled: boolean
  avatarModelUrl?: string
  avatarName?: string
  members: readonly RoomMember[]
  apiRef?: StageViewApiRef
}

export function StageView({
  scene,
  speech,
  expressionId,
  motion,
  backgroundsEnabled,
  avatarModelUrl = AVATAR_MODEL_URL,
  avatarName = AVATAR_NAME,
  members,
  apiRef,
}: StageViewProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const avatarModelUrlRef = useRef(avatarModelUrl)
  const avatarNameRef = useRef(avatarName)
  const [engine, setEngine] = useState<StageEngine | null>(null)
  const [avatarKind, setAvatarKind] = useState<StageEngine['avatarKind']>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    avatarModelUrlRef.current = avatarModelUrl
    avatarNameRef.current = avatarName
  }, [avatarModelUrl, avatarName])

  useEffect(() => {
    const host = hostRef.current
    if (!host) {
      return
    }

    let cancelled = false
    const nextEngine = new StageEngine(host)

    nextEngine
      .init({
        modelUrl: avatarModelUrlRef.current,
        name: avatarNameRef.current,
      })
      .then(() => {
        if (cancelled) {
          nextEngine.destroy()
          return
        }
        setEngine(nextEngine)
        setAvatarKind(nextEngine.avatarKind)
      })
      .catch(() => {
        if (cancelled) {
          return
        }
        setLoading(false)
        setNotice('舞台初始化失败：当前浏览器可能无法启用 WebGL。')
      })

    return () => {
      cancelled = true
      nextEngine.destroy()
      setEngine(null)
      setAvatarKind(null)
    }
  }, [])

  useEffect(() => {
    engine?.setMembers(members)
  }, [engine, members])

  useEffect(() => {
    if (!engine) {
      return
    }

    let active = true
    void engine
      .setAvatarModel(avatarModelUrl, avatarName)
      .then(() => {
        if (active) {
          setAvatarKind(engine.avatarKind)
        }
      })
      .catch(() => {
        if (active) {
          setAvatarKind(engine.avatarKind)
        }
      })

    return () => {
      active = false
    }
  }, [engine, avatarModelUrl, avatarName])

  useEffect(() => {
    if (!engine || !apiRef) {
      return
    }

    const handle: StageViewHandle = {
      getLocalStagePose: () => engine.getLocalStagePose(),
      setRemoteActors: (actors) => engine.setRemoteActors(actors),
      playRemoteMotion: (userId, motionId) => engine.playRemoteMotion(userId, motionId),
      clearRemoteActors: () => engine.clearRemoteActors(),
    }
    apiRef.current = handle

    return () => {
      if (apiRef.current === handle) {
        apiRef.current = null
      }
    }
  }, [engine, apiRef])

  useEffect(() => {
    if (!engine) {
      return
    }

    if (!backgroundsEnabled) {
      setLoading(false)
      setNotice(null)
      return
    }

    let active = true
    setLoading(true)
    setNotice(null)

    engine
      .setScene(scene)
      .then(() => {
        if (active) {
          setLoading(false)
        }
      })
      .catch(() => {
        if (!active) {
          return
        }
        setLoading(false)
        setNotice('背景素材暂时不可用，已回退渐变。')
      })

    return () => {
      active = false
    }
  }, [engine, scene, backgroundsEnabled])

  useEffect(() => {
    engine?.setSpeech(speech?.text ?? null)
  }, [engine, speech])

  useEffect(() => {
    if (engine) {
      void engine.setExpression(expressionId).catch(() => undefined)
    }
  }, [engine, expressionId])

  useEffect(() => {
    if (engine && motion) {
      void engine.playMotion(motion.id).catch(() => undefined)
    }
  }, [engine, motion])

  const avatarLabel = avatarKind === 'live2d' ? 'Live2D 化身' : '化身'

  return (
    <div
      ref={hostRef}
      className="stage-view"
      data-scene={scene.id}
      data-avatar={avatarKind ?? 'loading'}
      role="img"
      aria-label={`2.5D 舞台：${avatarLabel}站在房间里，点击地面可以移动。`}
    >
      <div className="stage-fallback" style={{ background: scene.fallback }} />

      {notice ? (
        <div className="stage-notice" role="status">
          {notice}
        </div>
      ) : loading ? (
        <div className="stage-loading" aria-live="polite">
          <span className="stage-spinner" aria-hidden="true" />
          点亮舞台和化身…
        </div>
      ) : null}
    </div>
  )
}
