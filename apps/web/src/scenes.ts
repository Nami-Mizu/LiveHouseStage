export type SceneKind = 'image' | 'video'
export type SceneRoomId = 'modern' | 'study'

export interface SceneDefinition {
  id: string
  roomId: SceneRoomId
  roomName: string
  label: string
  kind: SceneKind
  /** Path under apps/web/public. */
  src: string
  /** Shown behind the canvas while media is loading (and when the local asset is missing). */
  fallback: string
  accent: string
}

export interface SceneRoom {
  id: SceneRoomId
  name: string
  description: string
  scenes: SceneDefinition[]
}

const modernName = '现代公寓'
const studyName = '窗边书房'

/** The warm dusk view is the landing scene until a saved preference exists. */
export const DEFAULT_SCENE: SceneDefinition = {
  id: 'modern-dusk',
  roomId: 'modern',
  roomName: modernName,
  label: '黄昏',
  kind: 'image',
  src: '/media/modern-dusk.jpg',
  fallback: 'radial-gradient(120% 90% at 62% 45%, #ffd6a0 0%, #d486b0 40%, #523d82 100%)',
  accent: '#ffc68d',
}

export const SCENE_ROOMS: SceneRoom[] = [
  {
    id: 'modern',
    name: modernName,
    description: '高细节 4K 背景 / 5 种光照',
    scenes: [
      {
        id: 'modern-day',
        roomId: 'modern',
        roomName: modernName,
        label: '白昼',
        kind: 'image',
        src: '/media/modern-day.jpg',
        fallback: 'radial-gradient(120% 90% at 68% 38%, #d9ecff 0%, #7f9be0 45%, #3f4385 100%)',
        accent: '#a9cdff',
      },
      DEFAULT_SCENE,
      {
        id: 'modern-midnight',
        roomId: 'modern',
        roomName: modernName,
        label: '深夜',
        kind: 'image',
        src: '/media/modern-midnight.jpg',
        fallback: 'radial-gradient(120% 90% at 62% 42%, #33538f 0%, #17264f 50%, #080d22 100%)',
        accent: '#7ea2ff',
      },
      {
        id: 'modern-midnight-lamp',
        roomId: 'modern',
        roomName: modernName,
        label: '小夜灯',
        kind: 'image',
        src: '/media/modern-midnight-lamp.jpg',
        fallback: 'radial-gradient(120% 90% at 40% 50%, #ffd79a 0%, #7d5b9e 36%, #191b45 100%)',
        accent: '#ffd18a',
      },
      {
        id: 'modern-midnight-ceiling',
        roomId: 'modern',
        roomName: modernName,
        label: '顶灯',
        kind: 'image',
        src: '/media/modern-midnight-ceiling.jpg',
        fallback: 'radial-gradient(120% 90% at 52% 36%, #fff2d0 0%, #9c8fd4 34%, #29285a 100%)',
        accent: '#ffe5ac',
      },
    ],
  },
  {
    id: 'study',
    name: studyName,
    description: '宽画幅 1080p 循环视频 / 3 种时段',
    scenes: [
      {
        id: 'study-day',
        roomId: 'study',
        roomName: studyName,
        label: '白昼',
        kind: 'video',
        src: '/media/study-day.mp4',
        fallback: 'radial-gradient(120% 90% at 50% 34%, #e2f3ff 0%, #90bce6 42%, #4d6c8d 100%)',
        accent: '#a9d8ff',
      },
      {
        id: 'study-noon',
        roomId: 'study',
        roomName: studyName,
        label: '午后',
        kind: 'video',
        src: '/media/study-noon.mp4',
        fallback: 'radial-gradient(120% 90% at 50% 38%, #fff1b8 0%, #e7ad55 44%, #7c4c3e 100%)',
        accent: '#ffd27a',
      },
      {
        id: 'study-night',
        roomId: 'study',
        roomName: studyName,
        label: '夜晚',
        kind: 'video',
        src: '/media/study-night.mp4',
        fallback: 'radial-gradient(120% 90% at 50% 36%, #2f6c9f 0%, #18385e 46%, #0c1830 100%)',
        accent: '#7ab8ff',
      },
    ],
  },
]

export const SCENES: SceneDefinition[] = SCENE_ROOMS.flatMap((room) => room.scenes)

export function findScene(id: string): SceneDefinition | undefined {
  return SCENES.find((scene) => scene.id === id)
}
