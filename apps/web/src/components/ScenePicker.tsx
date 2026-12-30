import { SCENE_ROOMS, type SceneDefinition } from '../scenes'

interface ScenePickerProps {
  currentSceneId: string
  onSelect: (scene: SceneDefinition) => void
}

export function ScenePicker({ currentSceneId, onSelect }: ScenePickerProps) {
  return (
    <section className="scene-picker" aria-label="舞台场景">
      <div className="picker-heading">
        <span className="eyebrow">舞台场景</span>
        <span className="picker-note">本地素材预览</span>
      </div>

      {SCENE_ROOMS.map((room) => (
        <div className="scene-group" key={room.id}>
          <div className="scene-group-heading">
            <span>{room.name}</span>
            <span className="scene-group-meta">{room.description}</span>
          </div>
          <div className="scene-options">
            {room.scenes.map((scene) => {
              const active = scene.id === currentSceneId
              return (
                <button
                  key={scene.id}
                  type="button"
                  className={active ? 'scene-chip is-active' : 'scene-chip'}
                  aria-pressed={active}
                  aria-label={`切换到 ${room.name} · ${scene.label}${scene.kind === 'video' ? '（循环视频）' : ''}`}
                  onClick={() => onSelect(scene)}
                >
                  <span
                    className="scene-swatch"
                    style={{ background: scene.fallback }}
                    aria-hidden="true"
                  />
                  <span>{scene.label}</span>
                  {scene.kind === 'video' ? (
                    <span className="scene-play" aria-hidden="true">
                      ▶
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </section>
  )
}
