import type { RoomType } from '@lhs/protocol'

export type SceneKind = 'image' | 'video'
export type SceneRoomId = RoomType

export const LIVING_ROOM_ARTIST = '考拉Koala'

export interface SceneDefinition {
  id: string
  roomId: SceneRoomId
  roomName: string
  label: string
  kind: SceneKind
  /** Authenticated endpoint that decrypts the committed background on the server. */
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

const livingName = '客厅'
const bedroomName = '卧室'

/** The warm dusk view is the landing scene until a room assigns another scene. */
export const DEFAULT_SCENE: SceneDefinition = {
  id: 'modern-dusk',
  roomId: 'bedroom',
  roomName: bedroomName,
  label: '黄昏',
  kind: 'image',
  src: '/api/backgrounds/modern-dusk.jpg',
  fallback: 'radial-gradient(120% 90% at 62% 45%, #ffd6a0 0%, #d486b0 40%, #523d82 100%)',
  accent: '#ffc68d',
}

export const SCENE_ROOMS: SceneRoom[] = [
  {
    id: 'living',
    name: livingName,
    description: `画师 ${LIVING_ROOM_ARTIST} 合作背景 / 4 种光照`,
    scenes: [
      {
        id: 'livingroom-day',
        roomId: 'living',
        roomName: livingName,
        label: '白昼',
        kind: 'image',
        src: '/api/backgrounds/livingroom-day.png',
        fallback: 'radial-gradient(120% 90% at 64% 42%, #e8ddff 0%, #9a8fd2 42%, #4a437e 100%)',
        accent: '#b8a7ff',
      },
      {
        id: 'livingroom-night',
        roomId: 'living',
        roomName: livingName,
        label: '晚霞',
        kind: 'image',
        src: '/api/backgrounds/livingroom-night.png',
        fallback: 'radial-gradient(120% 90% at 62% 38%, #ffe3ef 0%, #e890b8 38%, #574081 100%)',
        accent: '#ffb3c3',
      },
      {
        id: 'livingroom-midnight-light',
        roomId: 'living',
        roomName: livingName,
        label: '深夜暖光',
        kind: 'image',
        src: '/api/backgrounds/livingroom-midnight-light.png',
        fallback: 'radial-gradient(120% 90% at 60% 44%, #f3e4c6 0%, #797392 44%, #1f1c33 100%)',
        accent: '#ffe1a8',
      },
      {
        id: 'livingroom-midnight',
        roomId: 'living',
        roomName: livingName,
        label: '深夜',
        kind: 'image',
        src: '/api/backgrounds/livingroom-midnight.png',
        fallback: 'radial-gradient(120% 90% at 60% 42%, #3d52a2 0%, #1f2c60 50%, #090d21 100%)',
        accent: '#809dff',
      },
    ],
  },
  {
    id: 'bedroom',
    name: bedroomName,
    description: '高细节 4K 背景 / 5 种光照',
    scenes: [
      {
        id: 'modern-day',
        roomId: 'bedroom',
        roomName: bedroomName,
        label: '白昼',
        kind: 'image',
        src: '/api/backgrounds/modern-day.jpg',
        fallback: 'radial-gradient(120% 90% at 68% 38%, #d9ecff 0%, #7f9be0 45%, #3f4385 100%)',
        accent: '#a9cdff',
      },
      DEFAULT_SCENE,
      {
        id: 'modern-midnight',
        roomId: 'bedroom',
        roomName: bedroomName,
        label: '深夜',
        kind: 'image',
        src: '/api/backgrounds/modern-midnight.jpg',
        fallback: 'radial-gradient(120% 90% at 62% 42%, #33538f 0%, #17264f 50%, #080d22 100%)',
        accent: '#7ea2ff',
      },
      {
        id: 'modern-midnight-lamp',
        roomId: 'bedroom',
        roomName: bedroomName,
        label: '小夜灯',
        kind: 'image',
        src: '/api/backgrounds/modern-midnight-lamp.jpg',
        fallback: 'radial-gradient(120% 90% at 40% 50%, #ffd79a 0%, #7d5b9e 36%, #191b45 100%)',
        accent: '#ffd18a',
      },
      {
        id: 'modern-midnight-ceiling',
        roomId: 'bedroom',
        roomName: bedroomName,
        label: '顶灯',
        kind: 'image',
        src: '/api/backgrounds/modern-midnight-ceiling.jpg',
        fallback: 'radial-gradient(120% 90% at 52% 36%, #fff2d0 0%, #9c8fd4 34%, #29285a 100%)',
        accent: '#ffe5ac',
      },
    ],
  },
]

export const SCENES: SceneDefinition[] = SCENE_ROOMS.flatMap((room) => room.scenes)

export function findScene(id: string): SceneDefinition | undefined {
  return SCENES.find((scene) => scene.id === id)
}
