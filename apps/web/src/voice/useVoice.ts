import type { VoiceCredentials } from '@lhs/protocol'
import {
  type RemoteAudioTrack,
  type RemoteParticipant,
  type RemoteTrack,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client'
import { useCallback, useEffect, useRef, useState } from 'react'

export type VoicePhase = 'idle' | 'connecting' | 'connected'

export interface VoiceParticipantEntry {
  identity: string
  name: string
  volume: number
}

const VOLUME_STORAGE_KEY = 'lhs.voice.volumes.v1'
export const VOICE_VOLUME_MIN = 0
export const VOICE_VOLUME_MAX = 200

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) {
    return 100
  }
  return Math.min(VOICE_VOLUME_MAX, Math.max(VOICE_VOLUME_MIN, Math.round(value)))
}

function readStoredVolumes(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY)
    if (!raw) {
      return {}
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return {}
    }
    const volumes: Record<string, number> = {}
    for (const [identity, volume] of Object.entries(parsed)) {
      if (typeof volume === 'number') {
        volumes[identity] = clampVolume(volume)
      }
    }
    return volumes
  } catch {
    return {}
  }
}

function writeStoredVolumes(volumes: Record<string, number>): void {
  try {
    window.localStorage.setItem(VOLUME_STORAGE_KEY, JSON.stringify(volumes))
  } catch {
    // localStorage can be unavailable in private modes; volume settings then last for this page.
  }
}

function buildParticipants(room: Room, volumes: Record<string, number>): VoiceParticipantEntry[] {
  return [...room.remoteParticipants.values()]
    .map((participant) => ({
      identity: participant.identity,
      name: participant.name || participant.identity,
      volume: volumes[participant.identity] ?? 100,
    }))
    .sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
}

export function useVoice() {
  const [phase, setPhase] = useState<VoicePhase>('idle')
  const [micEnabled, setMicEnabled] = useState(false)
  const [canPlayAudio, setCanPlayAudio] = useState(true)
  const [participants, setParticipants] = useState<VoiceParticipantEntry[]>([])

  const audioHostRef = useRef<HTMLDivElement | null>(null)
  const elementsRef = useRef(new Map<RemoteTrack, HTMLMediaElement>())
  const initialVolumes = useRef<Record<string, number> | null>(null)
  if (initialVolumes.current === null) {
    initialVolumes.current = readStoredVolumes()
  }
  const volumesRef = useRef<Record<string, number>>(initialVolumes.current)
  const roomRef = useRef<Room | null>(null)

  const disposeAudioElements = useCallback(() => {
    for (const element of elementsRef.current.values()) {
      element.remove()
    }
    elementsRef.current.clear()
    audioHostRef.current?.remove()
    audioHostRef.current = null
  }, [])

  const attachRemoteAudio = useCallback((track: RemoteTrack) => {
    if (track.kind !== Track.Kind.Audio || elementsRef.current.has(track)) {
      return
    }
    const host = audioHostRef.current
    if (!host) {
      return
    }

    const element = (track as RemoteAudioTrack).attach()
    element.autoplay = true
    host.appendChild(element)
    elementsRef.current.set(track, element)
    void element.play().catch(() => undefined)
  }, [])

  const removeRemoteAudio = useCallback((track: RemoteTrack) => {
    const element = elementsRef.current.get(track)
    if (element) {
      element.remove()
      elementsRef.current.delete(track)
    }
    if (track.kind === Track.Kind.Audio) {
      try {
        ;(track as RemoteAudioTrack).detach()
      } catch {
        // The track may already be detached while the room is shutting down.
      }
    }
  }, [])

  const resetRoomState = useCallback(() => {
    roomRef.current = null
    setPhase('idle')
    setMicEnabled(false)
    setCanPlayAudio(true)
    setParticipants([])
    disposeAudioElements()
  }, [disposeAudioElements])

  const disconnect = useCallback(async () => {
    const room = roomRef.current
    if (!room) {
      return
    }
    resetRoomState()
    try {
      await room.disconnect()
    } catch {
      // A disconnected LiveKit room is already in the desired state.
    }
  }, [resetRoomState])

  const connect = useCallback(
    async (credentials: VoiceCredentials): Promise<boolean> => {
      await disconnect()

      const host = document.createElement('div')
      host.id = 'lhs-voice-audio'
      host.hidden = true
      document.body.appendChild(host)
      audioHostRef.current = host

      const room = new Room({ webAudioMix: true })
      roomRef.current = room
      setPhase('connecting')
      setCanPlayAudio(true)

      const syncParticipants = (): void => {
        if (roomRef.current === room) {
          setParticipants(buildParticipants(room, volumesRef.current))
        }
      }
      const applyParticipantVolume = (participant: RemoteParticipant): void => {
        participant.setVolume((volumesRef.current[participant.identity] ?? 100) / 100)
      }

      room.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
        if (roomRef.current !== room) {
          return
        }
        if (track.kind === Track.Kind.Audio) {
          attachRemoteAudio(track)
          applyParticipantVolume(participant)
        }
      })
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        if (roomRef.current !== room) {
          return
        }
        removeRemoteAudio(track)
      })
      room.on(RoomEvent.ParticipantConnected, (participant) => {
        if (roomRef.current !== room) {
          return
        }
        applyParticipantVolume(participant)
        syncParticipants()
      })
      room.on(RoomEvent.ParticipantDisconnected, () => {
        syncParticipants()
      })
      room.on(RoomEvent.LocalTrackPublished, () => {
        if (roomRef.current === room) {
          setMicEnabled(room.localParticipant.isMicrophoneEnabled)
        }
      })
      room.on(RoomEvent.LocalTrackUnpublished, () => {
        if (roomRef.current === room) {
          setMicEnabled(room.localParticipant.isMicrophoneEnabled)
        }
      })
      room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
        if (roomRef.current === room) {
          setCanPlayAudio(room.canPlaybackAudio)
        }
      })
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current === room) {
          resetRoomState()
        }
      })

      try {
        await room.connect(credentials.url, credentials.token)
      } catch (error) {
        if (roomRef.current === room) {
          resetRoomState()
        }
        try {
          await room.disconnect()
        } catch {
          // Ignore cleanup failures after a failed connection.
        }
        throw error
      }

      if (roomRef.current !== room) {
        try {
          await room.disconnect()
        } catch {
          // Ignore cleanup failures after a cancelled connection.
        }
        return false
      }

      setPhase('connected')
      setCanPlayAudio(room.canPlaybackAudio)
      syncParticipants()

      for (const participant of room.remoteParticipants.values()) {
        applyParticipantVolume(participant)
        for (const publication of participant.audioTrackPublications.values()) {
          if (publication.track) {
            attachRemoteAudio(publication.track)
          }
        }
      }

      void room.startAudio().catch(() => undefined)

      try {
        await room.localParticipant.setMicrophoneEnabled(true)
      } catch (error) {
        console.warn('无法启用麦克风，将以只听模式加入语音', error)
      }
      if (roomRef.current === room) {
        setMicEnabled(room.localParticipant.isMicrophoneEnabled)
      }
      return roomRef.current === room && room.localParticipant.isMicrophoneEnabled
    },
    [attachRemoteAudio, disconnect, removeRemoteAudio, resetRoomState],
  )

  const toggleMicrophone = useCallback(async () => {
    const room = roomRef.current
    if (!room) {
      return
    }
    await room.localParticipant.setMicrophoneEnabled(!room.localParticipant.isMicrophoneEnabled)
    if (roomRef.current === room) {
      setMicEnabled(room.localParticipant.isMicrophoneEnabled)
    }
  }, [])

  const resumeAudio = useCallback(async () => {
    const room = roomRef.current
    if (!room) {
      return
    }
    await room.startAudio()
    if (roomRef.current === room) {
      setCanPlayAudio(room.canPlaybackAudio)
    }
  }, [])

  const setUserVolume = useCallback((identity: string, volume: number) => {
    const nextVolume = clampVolume(volume)
    volumesRef.current = { ...volumesRef.current, [identity]: nextVolume }
    writeStoredVolumes(volumesRef.current)

    const room = roomRef.current
    if (!room) {
      return
    }
    const participant = room.remoteParticipants.get(identity)
    if (participant) {
      participant.setVolume(nextVolume / 100)
    }
    setParticipants(buildParticipants(room, volumesRef.current))
  }, [])

  useEffect(() => {
    return () => {
      const room = roomRef.current
      roomRef.current = null
      if (room) {
        void room.disconnect().catch(() => undefined)
      }
      disposeAudioElements()
    }
  }, [disposeAudioElements])

  return {
    canPlayAudio,
    connect,
    disconnect,
    micEnabled,
    participants,
    phase,
    resumeAudio,
    setUserVolume,
    toggleMicrophone,
  }
}

export type VoiceController = ReturnType<typeof useVoice>
