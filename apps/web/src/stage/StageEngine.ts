import {
  type RoomMember,
  STAGE_INITIAL_POSITION,
  type StageActor,
  type StageFacing,
  type StagePose,
  STAGE_WALK_BOUNDS as WALK_BOUNDS,
} from '@lhs/protocol'
import {
  Application,
  Assets,
  Container,
  extensions,
  Graphics,
  Sprite,
  Text,
  Texture,
  type Ticker,
} from 'pixi.js'
import { configureCubismSDK, Live2DModel, Live2DPlugin } from 'untitled-pixi-live2d-engine/cubism'
import {
  AVATAR_HAS_IDLE_MOTION,
  AVATAR_MODEL_URL,
  AVATAR_MOTIONS,
  AVATAR_NAME,
  DEFAULT_EXPRESSION_ID,
} from '../avatar'
import type { SceneDefinition } from '../scenes'

const FONT =
  '"Avenir Next", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif'

const FLOOR_RANGE = WALK_BOUNDS.yMax - WALK_BOUNDS.yMin
const BUBBLE_TEXT_WIDTH = 258
const BUBBLE_TAIL = 10
const BUBBLE_PAD_X = 15
const BUBBLE_PAD_Y = 11
const BUBBLE_LIFETIME = 5600
const BUBBLE_FADE = 420
const AVATAR_URL = '/avatars/placeholder.svg'
const MAX_REMOTE_LIVE2D_LOADS = 2
const REMOTE_POSITION_EASE_MS = 90
const REMOTE_SNAP_DISTANCE = 0.35

let live2dPluginPrepared = false

function prepareLive2D(): void {
  if (live2dPluginPrepared) {
    return
  }
  configureCubismSDK({ memorySizeMB: 32 })
  extensions.add(Live2DPlugin)
  live2dPluginPrepared = true
}

interface BackgroundState {
  scene: SceneDefinition
  sprite: Sprite
}

interface BackgroundTransition {
  from: Sprite
  to: Sprite
  elapsed: number
  duration: number
  unloadSrc: string
}

type AvatarVisual =
  | { kind: 'placeholder'; sprite: Sprite; height: number }
  | { kind: 'live2d'; model: Live2DModel; height: number }

interface AvatarState {
  root: Container
  visual: AvatarVisual
  shadow: Sprite
  shadowTexture: Texture
}

interface RemoteNameTag {
  container: Container
  background: Graphics
  text: Text
}

interface RemoteActorState {
  id: string
  root: Container
  visual: AvatarVisual
  shadow: Sprite
  nameTag: RemoteNameTag
  name: string
  position: { x: number; y: number }
  target: { x: number; y: number }
  facing: StageFacing
  moving: boolean
  expressionId: string
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function easeOutCubic(t: number): number {
  const inverse = 1 - t
  return 1 - inverse * inverse * inverse
}

export class StageEngine {
  private readonly app = new Application()
  private readonly host: HTMLElement
  private readonly resizeObserver: ResizeObserver

  private readonly backgroundLayer = new Container()
  private readonly avatarLayer = new Container()
  private readonly remoteLabelLayer = new Container()
  private readonly nameTag = new Container()
  private readonly nameTagBackground = new Graphics()
  private readonly nameTagText = new Text({
    text: '你',
    resolution: 2,
    style: {
      fontFamily: FONT,
      fontSize: 12,
      fontWeight: '500',
      fill: '#fff8f0',
      letterSpacing: 0.5,
    },
  })
  private readonly bubble = new Container()
  private readonly bubbleBackground = new Graphics()
  private readonly bubbleText = new Text({
    text: '',
    resolution: 2,
    style: {
      fontFamily: FONT,
      fontSize: 15,
      lineHeight: 22,
      fontWeight: '500',
      fill: '#3c2a45',
      wordWrap: true,
      wordWrapWidth: BUBBLE_TEXT_WIDTH,
      breakWords: true,
    },
  })

  private initialized = false
  private destroyed = false
  private currentSceneId: string | null = null
  private sceneRequestId = 0
  private background: BackgroundState | null = null
  private transition: BackgroundTransition | null = null
  private avatar: AvatarState | null = null
  private avatarModelUrl = AVATAR_MODEL_URL
  private avatarName = AVATAR_NAME
  private avatarLoadRequestId = 0
  private live2dEnabled = false
  private expressionId = DEFAULT_EXPRESSION_ID
  private placeholderTexture: Texture | null = null
  private remoteShadowTexture: Texture | null = null
  private readonly remoteActors = new Map<string, RemoteActorState>()
  private readonly memberNames = new Map<string, string>()
  private readonly remoteLoadQueue: RemoteActorState[] = []
  private activeRemoteLoads = 0

  private readonly position: { x: number; y: number } = { ...STAGE_INITIAL_POSITION }
  private readonly target: { x: number; y: number } = { ...STAGE_INITIAL_POSITION }
  private facing: StageFacing = 1
  private moving = false
  private elapsed = 0

  private speechText: string | null = null
  private speechShownAt = 0
  private speechHideAt = 0

  private readonly parallax = { x: 0, y: 0 }
  private readonly parallaxTarget = { x: 0, y: 0 }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.initialized || this.destroyed) {
      return
    }

    const rect = this.host.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      return
    }

    const x = clamp((event.clientX - rect.left) / rect.width, WALK_BOUNDS.xMin, WALK_BOUNDS.xMax)
    const y = clamp((event.clientY - rect.top) / rect.height, WALK_BOUNDS.yMin, WALK_BOUNDS.yMax)
    this.target.x = x
    this.target.y = y
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const rect = this.host.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      return
    }

    const normalizedX = clamp((event.clientX - rect.left) / rect.width, 0, 1)
    const normalizedY = clamp((event.clientY - rect.top) / rect.height, 0, 1)
    this.parallaxTarget.x = (normalizedX - 0.5) * 16
    this.parallaxTarget.y = (normalizedY - 0.5) * 10
  }

  private readonly handlePointerLeave = (): void => {
    this.parallaxTarget.x = 0
    this.parallaxTarget.y = 0
  }

  private readonly handleTick = (ticker: Ticker): void => {
    const deltaMs = Math.min(ticker.deltaMS, 50)
    this.update(deltaMs)
  }

  constructor(host: HTMLElement) {
    this.host = host
    this.resizeObserver = new ResizeObserver(() => this.handleResize())
  }

  get avatarKind(): 'live2d' | 'placeholder' | null {
    return this.avatar?.visual.kind ?? null
  }

  async setAvatarModel(modelUrl: string, name: string): Promise<void> {
    if (this.destroyed) {
      return
    }
    if (this.avatarModelUrl === modelUrl && this.avatarName === name && this.avatar) {
      return
    }

    this.avatarModelUrl = modelUrl
    this.avatarName = name
    if (!this.initialized) {
      return
    }
    await this.loadAvatar()
  }

  getLocalStagePose(): StagePose {
    return {
      x: this.position.x,
      y: this.position.y,
      facing: this.facing,
      moving: this.moving,
      expressionId: this.expressionId,
    }
  }

  setMembers(members: readonly RoomMember[]): void {
    this.memberNames.clear()
    for (const member of members) {
      this.memberNames.set(member.id, member.nickname)
    }

    for (const actor of this.remoteActors.values()) {
      const name = this.memberNames.get(actor.id) ?? '成员'
      if (name !== actor.name) {
        this.setRemoteName(actor, name)
      }
    }
  }

  setRemoteActors(actors: readonly StageActor[]): void {
    if (!this.initialized || this.destroyed) {
      return
    }

    const activeIds = new Set<string>()
    for (const state of actors) {
      activeIds.add(state.id)
      const actor = this.remoteActors.get(state.id)
      if (!actor) {
        this.createRemoteActor(state)
        continue
      }

      actor.target.x = state.x
      actor.target.y = state.y
      actor.facing = state.facing
      actor.moving = state.moving
      if (actor.expressionId !== state.expressionId) {
        actor.expressionId = state.expressionId
        void this.applyExpressionToVisual(actor.visual, state.expressionId, false)
      }
    }

    for (const id of [...this.remoteActors.keys()]) {
      if (!activeIds.has(id)) {
        this.removeRemoteActor(id)
      }
    }
  }

  playRemoteMotion(userId: string, motionId: string): void {
    if (this.destroyed) {
      return
    }

    const actor = this.remoteActors.get(userId)
    if (actor?.visual.kind !== 'live2d') {
      return
    }

    if (!AVATAR_MOTIONS.some((motion) => motion.id === motionId)) {
      return
    }

    try {
      const played = actor.visual.model.motion(motionId, 0, 3, { loop: false })
      void Promise.resolve(played)
        .then((started) => {
          if (!started) {
            console.warn(`[stage] 动作未能启动：${motionId}`)
          }
        })
        .catch((error: unknown) => {
          console.warn(`[stage] 动作启动失败：${motionId}`, error)
        })
    } catch (error) {
      console.warn(`[stage] 动作启动失败：${motionId}`, error)
    }
  }

  clearRemoteActors(): void {
    for (const id of [...this.remoteActors.keys()]) {
      this.removeRemoteActor(id)
    }
    this.remoteLoadQueue.length = 0
  }

  async init(avatar?: { modelUrl: string; name: string }): Promise<void> {
    if (avatar) {
      this.avatarModelUrl = avatar.modelUrl
      this.avatarName = avatar.name
    }

    try {
      prepareLive2D()
      this.live2dEnabled = true
    } catch (error) {
      console.warn('[stage] Live2D 运行时不可用，使用占位化身。', error)
    }

    const rect = this.host.getBoundingClientRect()
    await this.app.init({
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height)),
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
      powerPreference: 'high-performance',
    })

    if (this.destroyed) {
      this.app.destroy({ removeView: true }, { children: true })
      return
    }

    if (rect.width < 700) {
      // Keep the avatar clear of the bottom scene picker on narrow screens.
      this.position.y = 0.74
      this.target.y = 0.74
    }

    this.initialized = true
    this.app.canvas.classList.add('stage-canvas')
    this.app.canvas.setAttribute('aria-hidden', 'true')
    this.host.appendChild(this.app.canvas)

    this.avatarLayer.sortableChildren = true
    this.app.stage.addChild(
      this.backgroundLayer,
      this.avatarLayer,
      this.remoteLabelLayer,
      this.nameTag,
      this.bubble,
    )

    this.bubble.visible = false
    this.bubbleText.anchor.set(0, 0)
    this.bubble.addChild(this.bubbleBackground, this.bubbleText)

    this.nameTagBackground.clear()
    this.nameTag.addChild(this.nameTagBackground, this.nameTagText)
    this.nameTagText.anchor.set(0, 0.5)
    this.drawNameTag()

    this.app.ticker.add(this.handleTick)
    this.host.addEventListener('pointerdown', this.handlePointerDown)
    this.host.addEventListener('pointermove', this.handlePointerMove)
    this.host.addEventListener('pointerleave', this.handlePointerLeave)
    this.resizeObserver.observe(this.host)

    await this.loadPlaceholderTexture()
    if (this.destroyed) {
      return
    }
    await this.loadAvatar()
    this.layout()
  }

  async setScene(scene: SceneDefinition): Promise<void> {
    if (!this.initialized || this.destroyed) {
      return
    }

    if (this.currentSceneId === scene.id) {
      // Clicking the active room cancels any switch that is still loading.
      this.sceneRequestId += 1
      return
    }

    const requestId = ++this.sceneRequestId
    const texture = await this.loadSceneTexture(scene)

    if (this.destroyed || requestId !== this.sceneRequestId) {
      return
    }

    const sprite = new Sprite(texture)
    sprite.anchor.set(0.5)

    this.finishTransition()

    const previous = this.background
    this.backgroundLayer.addChild(sprite)
    this.background = { scene, sprite }
    this.currentSceneId = scene.id
    this.layoutBackgroundSprite(sprite)

    if (previous) {
      sprite.alpha = 0
      this.transition = {
        from: previous.sprite,
        to: sprite,
        elapsed: 0,
        duration: 520,
        unloadSrc: previous.scene.src,
      }
    } else {
      sprite.alpha = 1
    }
  }

  async setExpression(id: string): Promise<void> {
    this.expressionId = id
    await this.applyExpression(id)
  }

  async playMotion(id: string): Promise<void> {
    if (this.destroyed || !this.initialized) {
      return
    }

    const visual = this.avatar?.visual
    if (visual?.kind !== 'live2d') {
      return
    }

    if (!AVATAR_MOTIONS.some((motion) => motion.id === id)) {
      console.warn(`[stage] 未知动作：${id}`)
      return
    }

    try {
      const played = await visual.model.motion(id, 0, 3, { loop: false })
      if (!played) {
        console.warn(`[stage] 动作未能启动：${id}`)
      }
    } catch (error) {
      console.warn(`[stage] 动作启动失败：${id}`, error)
    }
  }

  private async applyExpression(id: string): Promise<void> {
    await this.applyExpressionToVisual(this.avatar?.visual ?? null, id, true)
  }

  private async applyExpressionToVisual(
    visual: AvatarVisual | null,
    id: string,
    warnUnknown: boolean,
  ): Promise<void> {
    if (this.destroyed) {
      return
    }

    if (visual?.kind !== 'live2d') {
      return
    }

    const manager = visual.model.internalModel.motionManager.expressionManager
    if (!manager) {
      return
    }

    if (id === DEFAULT_EXPRESSION_ID) {
      manager.resetExpression()
      return
    }

    const applied = await visual.model.expression(id)
    if (!applied && warnUnknown) {
      console.warn(`[stage] 未知表情：${id}`)
    }
  }

  setSpeech(text: string | null): void {
    if (!this.initialized || this.destroyed) {
      return
    }

    const next = text?.trim() ?? ''
    this.speechText = next || null

    if (!this.speechText) {
      this.bubble.visible = false
      return
    }

    this.bubbleText.text = this.speechText
    const width = Math.min(
      BUBBLE_TEXT_WIDTH + BUBBLE_PAD_X * 2,
      Math.max(148, this.bubbleText.width + BUBBLE_PAD_X * 2),
    )
    const height = this.bubbleText.height + BUBBLE_PAD_Y * 2
    const boxTop = -(height + BUBBLE_TAIL)

    this.bubbleBackground.clear()
    this.bubbleBackground
      .roundRect(-width / 2, boxTop + 4, width, height, 16)
      .fill({ color: 0x120b1f, alpha: 0.22 })
    this.bubbleBackground
      .moveTo(-7, boxTop + height - 1)
      .lineTo(0, 4)
      .lineTo(7, boxTop + height - 1)
      .closePath()
      .fill({ color: 0x120b1f, alpha: 0.22 })
    this.bubbleBackground
      .roundRect(-width / 2, boxTop, width, height, 16)
      .fill({ color: 0xfffaf3, alpha: 0.98 })
    this.bubbleBackground
      .moveTo(-7, boxTop + height - 2)
      .lineTo(0, 0)
      .lineTo(7, boxTop + height - 2)
      .closePath()
      .fill({ color: 0xfffaf3, alpha: 0.98 })

    this.bubbleText.position.set(-width / 2 + BUBBLE_PAD_X, boxTop + BUBBLE_PAD_Y)
    this.bubble.visible = true
    this.bubble.scale.set(0.9)
    this.bubble.alpha = 1
    this.speechShownAt = this.elapsed
    this.speechHideAt = this.elapsed + BUBBLE_LIFETIME
  }

  destroy(): void {
    if (this.destroyed) {
      return
    }

    this.destroyed = true
    this.resizeObserver.disconnect()
    this.host.removeEventListener('pointerdown', this.handlePointerDown)
    this.host.removeEventListener('pointermove', this.handlePointerMove)
    this.host.removeEventListener('pointerleave', this.handlePointerLeave)

    if (!this.initialized) {
      // init() sees this.destroyed after app.init() resolves and disposes the app itself.
      return
    }

    this.clearRemoteActors()
    this.app.ticker.remove(this.handleTick)
    this.app.destroy({ removeView: true }, { children: true })
  }

  private async loadSceneTexture(scene: SceneDefinition): Promise<Texture> {
    if (scene.kind === 'video') {
      return Assets.load<Texture>({
        src: scene.src,
        data: {
          autoPlay: true,
          loop: true,
          muted: true,
          playsinline: true,
          updateFPS: 30,
        },
      })
    }

    return Assets.load<Texture>(scene.src)
  }

  private async loadAvatar(): Promise<void> {
    const requestId = ++this.avatarLoadRequestId
    let model: Live2DModel | null = null

    if (this.live2dEnabled) {
      try {
        model = await this.createLive2DModel(this.avatarModelUrl)
      } catch (error) {
        console.warn('[stage] Live2D 模型加载失败，改用占位化身。', error)
      }
    }

    if (this.destroyed || requestId !== this.avatarLoadRequestId) {
      model?.destroy()
      return
    }

    if (model) {
      const shadowTexture = this.createShadowTexture()
      const shadow = new Sprite(shadowTexture)
      shadow.anchor.set(0.5)

      const root = new Container()
      model.anchor.set(0.5, 1)
      root.addChild(model)
      this.clearLocalAvatar()
      this.avatarLayer.addChild(shadow, root)
      this.avatar = {
        root,
        shadow,
        shadowTexture,
        visual: { kind: 'live2d', model, height: model.height },
      }
      this.nameTagText.text = `你 · ${this.avatarName}`
      this.drawNameTag()

      this.updateAvatar(0)
      if (import.meta.env.DEV) {
        console.debug('[stage] Live2D ready', {
          width: model.width,
          height: model.height,
          textures: model.textures.length,
        })
      }
      if (AVATAR_HAS_IDLE_MOTION && requestId === this.avatarLoadRequestId) {
        try {
          await model.motion('Idle', 0, 1, { loop: true })
        } catch (error) {
          console.warn('[stage] 空闲动作启动失败。', error)
        }
      }
      if (this.expressionId !== DEFAULT_EXPRESSION_ID && requestId === this.avatarLoadRequestId) {
        await this.applyExpression(this.expressionId)
      }
      return
    }

    const texture = await this.loadPlaceholderTexture()
    if (this.destroyed || requestId !== this.avatarLoadRequestId) {
      return
    }

    const shadowTexture = this.createShadowTexture()
    const shadow = new Sprite(shadowTexture)
    shadow.anchor.set(0.5)

    const sprite = new Sprite(texture)
    sprite.anchor.set(0.5, 1)

    const root = new Container()
    root.addChild(sprite)
    this.clearLocalAvatar()
    this.avatarLayer.addChild(shadow, root)
    this.avatar = {
      root,
      shadow,
      shadowTexture,
      visual: { kind: 'placeholder', sprite, height: texture.height },
    }
    this.nameTagText.text =
      this.avatarModelUrl === AVATAR_MODEL_URL ? '你 · 占位化身' : `你 · ${this.avatarName}（占位）`
    this.drawNameTag()
    this.updateAvatar(0)
  }

  private clearLocalAvatar(): void {
    if (!this.avatar) {
      return
    }

    const { root, shadow, shadowTexture } = this.avatar
    root.removeFromParent()
    shadow.removeFromParent()
    root.destroy({ children: true })
    shadow.destroy()
    shadowTexture.destroy(true)
    this.avatar = null
  }

  private async loadPlaceholderTexture(): Promise<Texture> {
    if (!this.placeholderTexture) {
      this.placeholderTexture = await Assets.load<Texture>(AVATAR_URL)
    }
    return this.placeholderTexture
  }

  private createLive2DModel(modelUrl: string): Promise<Live2DModel> {
    return Live2DModel.from(modelUrl, {
      anchorMode: 'drawable',
      autoUpdate: false,
      autoHitTest: false,
      autoFocus: false,
      textureOptions: { lod: 'single-auto' },
    })
  }

  private getRemoteShadowTexture(): Texture {
    if (!this.remoteShadowTexture) {
      this.remoteShadowTexture = this.createShadowTexture()
    }
    return this.remoteShadowTexture
  }

  private createRemoteActor(state: StageActor): void {
    const texture = this.placeholderTexture
    if (!texture) {
      return
    }

    const sprite = new Sprite(texture)
    sprite.anchor.set(0.5, 1)

    const root = new Container()
    root.addChild(sprite)

    const shadow = new Sprite(this.getRemoteShadowTexture())
    shadow.anchor.set(0.5)

    this.avatarLayer.addChild(shadow, root)

    const nameTag = this.createRemoteNameTag()
    this.remoteLabelLayer.addChild(nameTag.container)

    const actor: RemoteActorState = {
      id: state.id,
      root,
      shadow,
      visual: { kind: 'placeholder', sprite, height: texture.height },
      nameTag,
      name: this.memberNames.get(state.id) ?? '成员',
      position: { x: state.x, y: state.y },
      target: { x: state.x, y: state.y },
      facing: state.facing,
      moving: state.moving,
      expressionId: state.expressionId,
    }
    this.remoteActors.set(state.id, actor)
    this.setRemoteName(actor, actor.name)
    this.updateRemoteActor(actor, 0)
    if (state.expressionId !== DEFAULT_EXPRESSION_ID) {
      void this.applyExpressionToVisual(actor.visual, state.expressionId, false)
    }
    this.queueRemoteLive2D(actor)
  }

  private createRemoteNameTag(): RemoteNameTag {
    const background = new Graphics()
    const text = new Text({
      text: '',
      resolution: 2,
      style: {
        fontFamily: FONT,
        fontSize: 12,
        fontWeight: '500',
        fill: '#fff8f0',
        letterSpacing: 0.5,
      },
    })
    text.anchor.set(0, 0.5)

    const container = new Container()
    container.addChild(background, text)
    return { container, background, text }
  }

  private setRemoteName(actor: RemoteActorState, name: string): void {
    actor.name = name
    actor.nameTag.text.text = name
    const width = 22 + actor.nameTag.text.width + 12
    actor.nameTag.background
      .clear()
      .roundRect(-width / 2, -12, width, 24, 12)
      .fill({ color: 0x151021, alpha: 0.58 })
      .stroke({ color: 0xffffff, alpha: 0.16, width: 1 })
      .circle(-width / 2 + 12, 0, 3.2)
      .fill({ color: 0x8fe3cf, alpha: 0.95 })
    actor.nameTag.text.position.set(-width / 2 + 22, 0)
  }

  private removeRemoteActor(id: string): void {
    const actor = this.remoteActors.get(id)
    if (!actor) {
      return
    }

    this.remoteActors.delete(id)
    const queued = this.remoteLoadQueue.indexOf(actor)
    if (queued !== -1) {
      this.remoteLoadQueue.splice(queued, 1)
    }

    actor.root.removeFromParent()
    actor.root.destroy({ children: true })
    actor.shadow.removeFromParent()
    actor.shadow.destroy()
    actor.nameTag.container.removeFromParent()
    actor.nameTag.container.destroy({ children: true })
  }

  private queueRemoteLive2D(actor: RemoteActorState): void {
    if (!this.live2dEnabled || actor.visual.kind !== 'placeholder') {
      return
    }

    this.remoteLoadQueue.push(actor)
    this.pumpRemoteLoadQueue()
  }

  private pumpRemoteLoadQueue(): void {
    if (this.destroyed) {
      return
    }

    while (this.activeRemoteLoads < MAX_REMOTE_LIVE2D_LOADS && this.remoteLoadQueue.length > 0) {
      const actor = this.remoteLoadQueue.shift()
      if (!actor) {
        continue
      }
      if (this.remoteActors.get(actor.id) !== actor || actor.visual.kind !== 'placeholder') {
        continue
      }

      this.activeRemoteLoads += 1
      void this.loadRemoteLive2D(actor)
        .catch(() => undefined)
        .finally(() => {
          this.activeRemoteLoads -= 1
          this.pumpRemoteLoadQueue()
        })
    }
  }

  private async loadRemoteLive2D(actor: RemoteActorState): Promise<void> {
    try {
      const model = await this.createLive2DModel(AVATAR_MODEL_URL)
      if (this.destroyed || this.remoteActors.get(actor.id) !== actor) {
        model.destroy()
        return
      }

      const placeholder = actor.visual.kind === 'placeholder' ? actor.visual.sprite : null
      placeholder?.removeFromParent()
      placeholder?.destroy()
      model.anchor.set(0.5, 1)
      actor.root.addChild(model)
      actor.visual = { kind: 'live2d', model, height: model.height }

      if (import.meta.env.DEV) {
        console.debug('[stage] remote Live2D ready', {
          id: actor.id,
          width: model.width,
          height: model.height,
          textures: model.textures.length,
        })
      }
      if (AVATAR_HAS_IDLE_MOTION) {
        try {
          await model.motion('Idle', 0, 1, { loop: true })
        } catch (error) {
          console.warn('[stage] 远端空闲动作启动失败。', error)
        }
      }
      if (actor.expressionId !== DEFAULT_EXPRESSION_ID) {
        await this.applyExpressionToVisual(actor.visual, actor.expressionId, false)
      }
      this.updateRemoteActor(actor, 0)
    } catch (error) {
      console.warn('[stage] 远端 Live2D 模型加载失败，改用占位化身。', error)
    }
  }

  private createShadowTexture(): Texture {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 128
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('无法创建 2D 画布，头像阴影不可用。')
    }

    const gradient = context.createRadialGradient(128, 64, 4, 128, 64, 128)
    gradient.addColorStop(0, 'rgba(9, 5, 18, 0.64)')
    gradient.addColorStop(0.45, 'rgba(9, 5, 18, 0.38)')
    gradient.addColorStop(1, 'rgba(9, 5, 18, 0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 256, 128)

    return Texture.from(canvas)
  }

  private drawNameTag(): void {
    const width = 22 + this.nameTagText.width + 12
    this.nameTagBackground
      .clear()
      .roundRect(-width / 2, -12, width, 24, 12)
      .fill({ color: 0x151021, alpha: 0.58 })
      .stroke({ color: 0xffffff, alpha: 0.16, width: 1 })
      .circle(-width / 2 + 12, 0, 3.2)
      .fill({ color: 0x8fe3cf, alpha: 0.95 })
    this.nameTagText.position.set(-width / 2 + 22, 0)
  }

  private layout(): void {
    if (!this.initialized || this.destroyed) {
      return
    }

    const width = this.host.clientWidth
    const height = this.host.clientHeight
    if (width <= 0 || height <= 0) {
      return
    }

    this.app.renderer.resize(width, height)

    if (this.background) {
      this.layoutBackgroundSprite(this.background.sprite)
    }
    if (this.transition) {
      this.layoutBackgroundSprite(this.transition.from)
      this.layoutBackgroundSprite(this.transition.to)
    }

    this.drawNameTag()
  }

  private handleResize(): void {
    this.layout()
  }

  private layoutBackgroundSprite(sprite: Sprite): void {
    const screen = this.app.screen
    const textureWidth = sprite.texture.width
    const textureHeight = sprite.texture.height
    if (textureWidth <= 0 || textureHeight <= 0) {
      return
    }

    const coverScale = Math.max(screen.width / textureWidth, screen.height / textureHeight) * 1.045
    sprite.scale.set(coverScale)
    sprite.position.set(screen.width / 2, screen.height / 2)
  }

  private finishTransition(): void {
    if (!this.transition) {
      return
    }

    const { from, to, unloadSrc } = this.transition
    this.transition = null
    this.backgroundLayer.removeChild(from)
    from.destroy()
    to.alpha = 1

    // Only unload the texture that is no longer visible; the active room's texture stays cached
    // until it is replaced by the next room.
    if (!this.background || this.background.scene.src !== unloadSrc) {
      void Assets.unload(unloadSrc).catch(() => undefined)
    }
  }

  private update(deltaMs: number): void {
    this.elapsed += deltaMs

    const ease = 1 - Math.exp(-deltaMs / 140)
    this.parallax.x += (this.parallaxTarget.x - this.parallax.x) * ease
    this.parallax.y += (this.parallaxTarget.y - this.parallax.y) * ease
    this.backgroundLayer.position.set(this.parallax.x, this.parallax.y)

    if (this.transition) {
      this.transition.elapsed += deltaMs
      const progress = clamp(this.transition.elapsed / this.transition.duration, 0, 1)
      this.transition.to.alpha = easeOutCubic(progress)
      if (progress >= 1) {
        this.finishTransition()
      }
    }

    this.updateAvatar(deltaMs)
    this.updateRemoteActors(deltaMs)
    this.updateBubble()
  }

  private updateAvatar(deltaMs: number): void {
    const width = this.app.screen.width
    const height = this.app.screen.height
    const baseHeight = Math.min(height * 0.48, width * 0.62)
    const { x, y } = this.position
    const targetX = this.target.x
    const targetY = this.target.y

    const dx = (targetX - x) * width
    const dy = (targetY - y) * height
    const distance = Math.hypot(dx, dy)

    if (distance > 0.5) {
      const speed = Math.max(150, baseHeight * 0.66)
      const step = Math.min(distance, speed * (deltaMs / 1000))
      this.position.x += (dx / distance) * (step / width)
      this.position.y += (dy / distance) * (step / height)
      if (Math.abs(dx) > 3) {
        this.facing = dx < 0 ? -1 : 1
      }
      this.moving = true
    } else {
      this.position.x = targetX
      this.position.y = targetY
      this.moving = false
    }

    if (!this.avatar) {
      return
    }

    const { root, shadow, visual } = this.avatar
    if (visual.kind === 'live2d') {
      visual.model.update(deltaMs)
    }

    const depth = clamp((this.position.y - WALK_BOUNDS.yMin) / FLOOR_RANGE, 0, 1)
    const depthScale = 0.8 + depth * 0.28
    const feetX = this.position.x * width
    const feetY = this.position.y * height
    const breath = visual.kind === 'placeholder' ? 1 + Math.sin(this.elapsed / 1250) * 0.005 : 1
    const stepBob = this.moving ? Math.abs(Math.sin(this.elapsed / 135)) * baseHeight * 0.012 : 0
    const nativeHeight = visual.height > 0 ? visual.height : 1
    const scale = (baseHeight / nativeHeight) * depthScale

    root.scale.set(scale * this.facing, scale * breath)
    root.position.set(feetX, feetY - stepBob)

    shadow.width = baseHeight * depthScale * 0.64
    shadow.height = baseHeight * depthScale * 0.2
    shadow.position.set(feetX, feetY + 3)
    this.updateActorDepth(root, shadow, feetY)

    this.nameTag.position.set(feetX, feetY + 22)
    this.bubble.position.set(feetX, feetY - baseHeight * depthScale * breath - 18)
  }

  private updateRemoteActors(deltaMs: number): void {
    for (const actor of this.remoteActors.values()) {
      this.updateRemoteActor(actor, deltaMs)
    }
  }

  private updateRemoteActor(actor: RemoteActorState, deltaMs: number): void {
    const width = this.app.screen.width
    const height = this.app.screen.height
    if (width <= 0 || height <= 0) {
      return
    }

    const distance = Math.hypot(
      actor.target.x - actor.position.x,
      actor.target.y - actor.position.y,
    )
    if (distance > REMOTE_SNAP_DISTANCE || deltaMs <= 0) {
      actor.position.x = actor.target.x
      actor.position.y = actor.target.y
    } else {
      const ease = 1 - Math.exp(-deltaMs / REMOTE_POSITION_EASE_MS)
      actor.position.x += (actor.target.x - actor.position.x) * ease
      actor.position.y += (actor.target.y - actor.position.y) * ease
    }

    if (actor.visual.kind === 'live2d') {
      actor.visual.model.update(deltaMs)
    }

    const baseHeight = Math.min(height * 0.48, width * 0.62)
    const depth = clamp((actor.position.y - WALK_BOUNDS.yMin) / FLOOR_RANGE, 0, 1)
    const depthScale = 0.8 + depth * 0.28
    const feetX = actor.position.x * width
    const feetY = actor.position.y * height
    const breath =
      actor.visual.kind === 'placeholder' ? 1 + Math.sin(this.elapsed / 1250) * 0.005 : 1
    const stepBob = actor.moving ? Math.abs(Math.sin(this.elapsed / 135)) * baseHeight * 0.012 : 0
    const nativeHeight = actor.visual.height > 0 ? actor.visual.height : 1
    const scale = (baseHeight / nativeHeight) * depthScale

    actor.root.scale.set(scale * actor.facing, scale * breath)
    actor.root.position.set(feetX, feetY - stepBob)
    actor.shadow.width = baseHeight * depthScale * 0.64
    actor.shadow.height = baseHeight * depthScale * 0.2
    actor.shadow.position.set(feetX, feetY + 3)
    actor.nameTag.container.position.set(feetX, feetY + 22)
    this.updateActorDepth(actor.root, actor.shadow, feetY)
  }

  private updateActorDepth(root: Container, shadow: Sprite, feetY: number): void {
    const depthIndex = Math.max(0, Math.round(feetY)) * 2
    if (shadow.zIndex !== depthIndex) {
      shadow.zIndex = depthIndex
    }
    if (root.zIndex !== depthIndex + 1) {
      root.zIndex = depthIndex + 1
    }
  }

  private updateBubble(): void {
    if (!this.bubble.visible || !this.speechText) {
      return
    }

    const sinceShown = this.elapsed - this.speechShownAt
    const pop = clamp(sinceShown / 220, 0, 1)
    const scale = 0.9 + easeOutCubic(pop) * 0.1
    this.bubble.scale.set(scale)

    const remaining = this.speechHideAt - this.elapsed
    if (remaining <= 0) {
      this.bubble.visible = false
      return
    }
    this.bubble.alpha = clamp(remaining / BUBBLE_FADE, 0, 1)
  }
}
