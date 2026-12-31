import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WS_PROTOCOL_VERSION } from '@lhs/protocol'
import { loadConfig } from '../src/config.ts'
import { RoomPool } from '../src/rooms.ts'
import {
  sceneKeyForRoomPeriod,
  scenePeriodFor,
  validateSceneTimezone,
} from '../src/scene-schedule.ts'
import { withTestServer } from './helpers.ts'

function atLocalTime(hour: number, minute = 0): Date {
  return new Date(
    `2026-01-01T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+08:00`,
  )
}

test('scenePeriodFor maps the server clock to day, night and midnight periods', () => {
  const timeZone = 'Asia/Shanghai'
  assert.equal(scenePeriodFor(atLocalTime(5, 59), timeZone), 'midnight')
  assert.equal(scenePeriodFor(atLocalTime(6), timeZone), 'day')
  assert.equal(scenePeriodFor(atLocalTime(16, 59), timeZone), 'day')
  assert.equal(scenePeriodFor(atLocalTime(17), timeZone), 'night')
  assert.equal(scenePeriodFor(atLocalTime(22, 59), timeZone), 'night')
  assert.equal(scenePeriodFor(atLocalTime(23), timeZone), 'midnight')

  for (const [hour, expected] of [
    [5, 'midnight'],
    [6, 'day'],
    [16, 'day'],
    [17, 'night'],
    [22, 'night'],
    [23, 'midnight'],
  ] as const) {
    assert.equal(scenePeriodFor(new Date(2026, 0, 1, hour, 0, 0)), expected)
  }

  assert.equal(loadConfig({ LHS_SCENE_TIMEZONE: 'UTC' }).sceneTimezone, 'UTC')
  assert.throws(() => loadConfig({ LHS_SCENE_TIMEZONE: 'Not/A_Zone' }), /LHS_SCENE_TIMEZONE/)
  assert.throws(() => validateSceneTimezone('Not/A_Zone'), /LHS_SCENE_TIMEZONE/)
})

test('room scenes follow the period and cycle within midnight variants', () => {
  assert.equal(sceneKeyForRoomPeriod('living', 'day', 1), 'livingroom-day')
  assert.equal(sceneKeyForRoomPeriod('living', 'night', 99), 'livingroom-night')
  assert.equal(sceneKeyForRoomPeriod('bedroom', 'night', 1), 'modern-dusk')
  assert.equal(sceneKeyForRoomPeriod('bedroom', 'midnight', 4), 'modern-midnight')

  let now = atLocalTime(8)
  const pool = new RoomPool({
    livingRooms: 4,
    bedroomRooms: 6,
    sceneTimezone: 'Asia/Shanghai',
    now: () => now,
  })
  assert.deepEqual(
    pool.listLivingRooms().map((room) => room.sceneKey),
    ['livingroom-day', 'livingroom-day', 'livingroom-day', 'livingroom-day'],
  )
  assert.equal(pool.getRoomScene('bedroom-001'), 'modern-day')

  now = atLocalTime(18)
  assert.deepEqual(
    pool.listLivingRooms().map((room) => room.sceneKey),
    ['livingroom-night', 'livingroom-night', 'livingroom-night', 'livingroom-night'],
  )
  assert.equal(pool.getRoomScene('bedroom-006'), 'modern-dusk')

  now = atLocalTime(23, 30)
  assert.deepEqual(
    pool.listLivingRooms().map((room) => room.sceneKey),
    [
      'livingroom-midnight',
      'livingroom-midnight-light',
      'livingroom-midnight',
      'livingroom-midnight-light',
    ],
  )
  assert.deepEqual(
    ['bedroom-001', 'bedroom-002', 'bedroom-003', 'bedroom-004'].map((roomId) =>
      pool.getRoomScene(roomId),
    ),
    ['modern-midnight', 'modern-midnight-lamp', 'modern-midnight-ceiling', 'modern-midnight'],
  )
})

test('room.scene is broadcast and lobby snapshots refresh when the period changes', async () => {
  let now = atLocalTime(16, 59)
  await withTestServer(
    {
      livingRooms: 1,
      bedroomRooms: 1,
      sceneTimezone: 'Asia/Shanghai',
      now: () => now,
    },
    async (server) => {
      const alice = await server.register('Alice')
      const client = await server.connect(alice.cookie)
      const initial = await client.next('lobby.snapshot')
      assert.equal(initial.livingRooms[0]?.sceneKey, 'livingroom-day')

      client.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
      const joined = await client.next('room.joined')
      assert.equal(joined.room.sceneKey, 'livingroom-day')
      await client.next('lobby.snapshot', (view) => view.currentRoomId === 'living-01')

      now = atLocalTime(17)
      server.realtime.refreshScenePeriods()

      const sceneEvent = await client.next('room.scene')
      assert.equal(sceneEvent.roomId, 'living-01')
      assert.equal(sceneEvent.sceneKey, 'livingroom-night')
      const lobby = await client.next(
        'lobby.snapshot',
        (view) => view.livingRooms[0]?.sceneKey === 'livingroom-night',
      )
      assert.equal(lobby.currentRoomId, 'living-01')
    },
  )
})
