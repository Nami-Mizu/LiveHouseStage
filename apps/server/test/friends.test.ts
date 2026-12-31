import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type SelfUser, type UserPublic, WS_PROTOCOL_VERSION } from '@lhs/protocol'
import { withTestServer } from './helpers.ts'

type ErrorBody = { error: { code: string; message: string } }

test('accepting a friend request unlocks presence and a friend bedroom', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 2 }, async (server) => {
    const alice = await server.register('Alice')
    const bob = await server.register('Bob')

    const aliceClient = await server.connect(alice.cookie)
    await aliceClient.next('lobby.snapshot')
    const bobClient = await server.connect(bob.cookie)
    await bobClient.next('lobby.snapshot')
    await aliceClient.next('lobby.snapshot')

    const request = await server.request<{ requestId: string }>('/api/friends/request', {
      method: 'POST',
      cookie: bob.cookie,
      body: { friendCode: alice.user.friendCode },
    })
    assert.equal(request.status, 201)

    const alicePending = await aliceClient.next('lobby.snapshot', (view) =>
      view.friendRequests.incoming.some((pending) => pending.id === request.data.requestId),
    )
    assert.equal(alicePending.friendRequests.incoming[0]?.from.id, bob.user.id)
    const bobPending = await server.getLobby(bob.cookie)
    assert.equal(bobPending.friendRequests.outgoing[0]?.id, request.data.requestId)
    assert.equal(bobPending.friendRequests.outgoing[0]?.to.id, alice.user.id)

    const accepted = await server.request<{ ok: boolean }>('/api/friends/respond', {
      method: 'POST',
      cookie: alice.cookie,
      body: { requestId: request.data.requestId, accept: true },
    })
    assert.equal(accepted.status, 200)
    assert.equal(accepted.data.ok, true)

    const aliceFriends = await aliceClient.next('lobby.snapshot', (view) =>
      view.friends.some((friend) => friend.id === bob.user.id),
    )
    const aliceFriend = aliceFriends.friends.find((friend) => friend.id === bob.user.id)
    assert.ok(aliceFriend)
    assert.equal(aliceFriend.online, true)
    assert.equal(aliceFriend.room, null)

    const bobFriends = await server.getLobby(bob.cookie)
    assert.equal(bobFriends.friends.find((friend) => friend.id === alice.user.id)?.online, true)

    bobClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'bedroom-empty',
    })
    const bobJoined = await bobClient.next('room.joined')
    assert.equal(bobJoined.room.id, 'bedroom-001')
    await bobClient.next('lobby.snapshot', (view) => view.currentRoomId === 'bedroom-001')

    const aliceAfterJoin = await aliceClient.next('lobby.snapshot', (view) =>
      view.friends.some((friend) => friend.id === bob.user.id && friend.room?.id === 'bedroom-001'),
    )
    const bobPresence = aliceAfterJoin.friends.find((friend) => friend.id === bob.user.id)
    assert.ok(bobPresence)
    assert.equal(bobPresence.online, true)
    assert.deepEqual(bobPresence.room, {
      id: 'bedroom-001',
      type: 'bedroom',
      index: 1,
      displayName: '卧室 1',
    })

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'bedroom-friend',
      friendId: bob.user.id,
    })
    const aliceJoined = await aliceClient.next('room.joined')
    assert.equal(aliceJoined.room.id, 'bedroom-001')
    assert.equal(aliceJoined.room.occupancy, 2)
    assert.deepEqual(
      aliceJoined.members.map((member) => member.id),
      [bob.user.id, alice.user.id],
    )
    const bobMembers = await bobClient.next('room.members')
    assert.equal(bobMembers.roomId, 'bedroom-001')
    assert.deepEqual(
      bobMembers.members.map((member) => member.id),
      [bob.user.id, alice.user.id],
    )

    await bobClient.close()
    const afterBobClosed = await aliceClient.next('lobby.snapshot', (view) =>
      view.friends.some((friend) => friend.id === bob.user.id && !friend.online),
    )
    const offlinePresence = afterBobClosed.friends.find((friend) => friend.id === bob.user.id)
    assert.ok(offlinePresence)
    assert.equal(offlinePresence.room, null)

    const removed = await server.request<null>(`/api/friends/${bob.user.id}`, {
      method: 'DELETE',
      cookie: alice.cookie,
    })
    assert.equal(removed.status, 204)
    const aliceWithoutBob = await server.getLobby(alice.cookie)
    assert.equal(aliceWithoutBob.friends.length, 0)
  })
})

test('joining a friend bedroom checks friendship, visibility, and allowFriendJoin', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const alice = await server.register('Alice')
    const bob = await server.register('Bob')

    const bobClient = await server.connect(bob.cookie)
    await bobClient.next('lobby.snapshot')
    bobClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'bedroom-empty',
    })
    const bobJoined = await bobClient.next('room.joined')
    assert.equal(bobJoined.room.id, 'bedroom-001')
    await bobClient.next('lobby.snapshot', (view) => view.currentRoomId === 'bedroom-001')

    const aliceClient = await server.connect(alice.cookie)
    await aliceClient.next('lobby.snapshot')

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'bedroom-friend',
      friendId: bob.user.id,
    })
    const notFriends = await aliceClient.next('error')
    assert.equal(notFriends.code, 'NOT_FRIENDS')

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'bedroom-empty',
    })
    const noEmpty = await aliceClient.next('error')
    assert.equal(noEmpty.code, 'NO_EMPTY_BEDROOM')

    const request = await server.request<{ requestId: string }>('/api/friends/request', {
      method: 'POST',
      cookie: bob.cookie,
      body: { friendCode: alice.user.friendCode },
    })
    assert.equal(request.status, 201)
    const accepted = await server.request<{ ok: boolean }>('/api/friends/respond', {
      method: 'POST',
      cookie: alice.cookie,
      body: { requestId: request.data.requestId, accept: true },
    })
    assert.equal(accepted.status, 200)

    const friendsSnapshot = await aliceClient.next('lobby.snapshot', (view) =>
      view.friends.some((friend) => friend.id === bob.user.id),
    )
    const bobFriend = friendsSnapshot.friends.find((friend) => friend.id === bob.user.id)
    assert.ok(bobFriend)
    assert.equal(bobFriend.online, true)
    assert.equal(bobFriend.room?.id, 'bedroom-001')

    const invisible = await server.request<{ user: SelfUser }>('/api/me/settings', {
      method: 'PATCH',
      cookie: bob.cookie,
      body: { invisible: true },
    })
    assert.equal(invisible.status, 200)
    const hiddenSnapshot = await aliceClient.next('lobby.snapshot', (view) =>
      view.friends.some((friend) => friend.id === bob.user.id && !friend.online),
    )
    const hiddenFriend = hiddenSnapshot.friends.find((friend) => friend.id === bob.user.id)
    assert.ok(hiddenFriend)
    assert.equal(hiddenFriend.room, null)

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'bedroom-friend',
      friendId: bob.user.id,
    })
    const unavailable = await aliceClient.next('error')
    assert.equal(unavailable.code, 'FRIEND_UNAVAILABLE')

    const disableJoin = await server.request<{ user: SelfUser }>('/api/me/settings', {
      method: 'PATCH',
      cookie: bob.cookie,
      body: { invisible: false, allowFriendJoin: false },
    })
    assert.equal(disableJoin.status, 200)
    const visibleSnapshot = await aliceClient.next('lobby.snapshot', (view) =>
      view.friends.some((friend) => friend.id === bob.user.id && friend.online),
    )
    assert.equal(
      visibleSnapshot.friends.find((friend) => friend.id === bob.user.id)?.room?.id,
      'bedroom-001',
    )

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'bedroom-friend',
      friendId: bob.user.id,
    })
    const joinDisabled = await aliceClient.next('error')
    assert.equal(joinDisabled.code, 'FRIEND_JOIN_DISABLED')

    const enableJoin = await server.request<{ user: SelfUser }>('/api/me/settings', {
      method: 'PATCH',
      cookie: bob.cookie,
      body: { allowFriendJoin: true },
    })
    assert.equal(enableJoin.status, 200)

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'bedroom-friend',
      friendId: bob.user.id,
    })
    const aliceJoined = await aliceClient.next('room.joined')
    assert.equal(aliceJoined.room.id, 'bedroom-001')
    assert.equal(aliceJoined.room.occupancy, 2)
    const bobMembers = await bobClient.next('room.members')
    assert.deepEqual(
      bobMembers.members.map((member) => member.id),
      [bob.user.id, alice.user.id],
    )
  })
})

test('friend requests reject duplicates, can be declined, and blocking removes friendship', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const alice = await server.register('Alice')
    const bob = await server.register('Bob')

    const firstRequest = await server.request<{ requestId: string }>('/api/friends/request', {
      method: 'POST',
      cookie: bob.cookie,
      body: { friendCode: alice.user.friendCode },
    })
    assert.equal(firstRequest.status, 201)

    const duplicate = await server.request<ErrorBody>('/api/friends/request', {
      method: 'POST',
      cookie: bob.cookie,
      body: { friendCode: alice.user.friendCode },
    })
    assert.equal(duplicate.status, 409)
    assert.equal(duplicate.data.error.code, 'REQUEST_EXISTS')

    const declined = await server.request<{ ok: boolean }>('/api/friends/respond', {
      method: 'POST',
      cookie: alice.cookie,
      body: { requestId: firstRequest.data.requestId, accept: false },
    })
    assert.equal(declined.status, 200)
    assert.equal((await server.getLobby(alice.cookie)).friendRequests.incoming.length, 0)
    assert.equal((await server.getLobby(bob.cookie)).friends.length, 0)

    const secondRequest = await server.request<{ requestId: string }>('/api/friends/request', {
      method: 'POST',
      cookie: bob.cookie,
      body: { friendCode: alice.user.friendCode },
    })
    assert.equal(secondRequest.status, 201)
    const accepted = await server.request<{ ok: boolean }>('/api/friends/respond', {
      method: 'POST',
      cookie: alice.cookie,
      body: { requestId: secondRequest.data.requestId, accept: true },
    })
    assert.equal(accepted.status, 200)
    assert.equal((await server.getLobby(alice.cookie)).friends[0]?.id, bob.user.id)

    const blocked = await server.request<null>('/api/blocks', {
      method: 'POST',
      cookie: bob.cookie,
      body: { userId: alice.user.id },
    })
    assert.equal(blocked.status, 204)
    assert.equal((await server.getLobby(alice.cookie)).friends.length, 0)
    assert.equal((await server.getLobby(bob.cookie)).friends.length, 0)

    const blockedList = await server.request<{ blocked: UserPublic[] }>('/api/blocks', {
      cookie: bob.cookie,
    })
    assert.equal(blockedList.status, 200)
    assert.equal(blockedList.data.blocked[0]?.id, alice.user.id)

    const requestWhileBlocked = await server.request<ErrorBody>('/api/friends/request', {
      method: 'POST',
      cookie: alice.cookie,
      body: { friendCode: bob.user.friendCode },
    })
    assert.equal(requestWhileBlocked.status, 403)
    assert.equal(requestWhileBlocked.data.error.code, 'BLOCKED')

    const unblocked = await server.request<null>(`/api/blocks/${alice.user.id}`, {
      method: 'DELETE',
      cookie: bob.cookie,
    })
    assert.equal(unblocked.status, 204)
    assert.equal(
      (
        await server.request<{ blocked: UserPublic[] }>('/api/blocks', {
          cookie: bob.cookie,
        })
      ).data.blocked.length,
      0,
    )

    const requestAfterUnblock = await server.request<{ requestId: string }>(
      '/api/friends/request',
      {
        method: 'POST',
        cookie: alice.cookie,
        body: { friendCode: bob.user.friendCode },
      },
    )
    assert.equal(requestAfterUnblock.status, 201)
  })
})
