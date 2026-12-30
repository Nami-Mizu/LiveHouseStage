import { useEffect, useRef, useState } from 'react'
import type { SceneDefinition } from '../scenes'
import { StageEngine } from './StageEngine'

export interface StageSpeech {
  id: number
  text: string
}

interface StageViewProps {
  scene: SceneDefinition
  speech: StageSpeech | null
}

export function StageView({ scene, speech }: StageViewProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [engine, setEngine] = useState<StageEngine | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) {
      return
    }

    let cancelled = false
    const nextEngine = new StageEngine(host)

    nextEngine
      .init()
      .then(() => {
        if (cancelled) {
          nextEngine.destroy()
          return
        }
        setEngine(nextEngine)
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
    }
  }, [])

  useEffect(() => {
    if (!engine) {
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
        setNotice('背景素材未就绪。先在仓库根目录运行 pnpm assets:sync 再刷新。')
      })

    return () => {
      active = false
    }
  }, [engine, scene])

  useEffect(() => {
    engine?.setSpeech(speech?.text ?? null)
  }, [engine, speech])

  return (
    <div
      ref={hostRef}
      className="stage-view"
      data-scene={scene.id}
      role="img"
      aria-label="2.5D 舞台：占位化身站在房间里，点击地面可以移动。"
    >
      <div className="stage-fallback" style={{ background: scene.fallback }} />

      {notice ? (
        <div className="stage-notice" role="status">
          {notice}
        </div>
      ) : loading ? (
        <div className="stage-loading" aria-live="polite">
          <span className="stage-spinner" aria-hidden="true" />
          点亮舞台…
        </div>
      ) : null}
    </div>
  )
}
