import { STAGE_INITIAL_POSITION, type VoiceCredentials } from '@lhs/protocol'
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

export interface SpatialPosition {
  id: string
  x: number
  y: number
}

interface SpatialTrackNodes {
  identity: string
  gain: GainNode
  panner: StereoPannerNode
}

const VOLUME_STORAGE_KEY = 'lhs.voice.volumes.v1'
export const VOICE_VOLUME_MIN = 0
export const VOICE_VOLUME_MAX = 200
const SPATIAL_MAX_DISTANCE = 0.7
const SPATIAL_MIN_GAIN = 0.04
const SPATIAL_SMOOTHING_SECONDS = 0.08
const SPATIAL_PAN_RANGE = 0.35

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
  const audioContextRef = useRef<AudioContext | null>(null)
  const spatialNodesRef = useRef(new Map<RemoteTrack, SpatialTrackNodes>())
  const selfPositionRef = useRef<{ x: number; y: number }>({
    x: STAGE_INITIAL_POSITION.x,
    y: STAGE_INITIAL_POSITION.y,
  })
  const remotePositionsRef = useRef(new Map<string, { x: number; y: number }>())

  const applySpatialAudio = useCallback(() => {
    const context = audioContextRef.current
    if (!context) {
      return
    }
    const now = context.currentTime
    const self = selfPositionRef.current
    for (const nodes of spatialNodesRef.current.values()) {
      const remote = remotePositionsRef.current.get(nodes.identity)
      if (!remote) {
        nodes.gain.gain.setTargetAtTime(1, now, SPATIAL_SMOOTHING_SECONDS)
        nodes.panner.pan.setTargetAtTime(0, now, SPATIAL_SMOOTHING_SECONDS)
        continue
      }
      const dx = remote.x - self.x
      const dy = remote.y - self.y
      const distance = Math.hypot(dx, dy)
      const attenuation = Math.max(SPATIAL_MIN_GAIN, 1 - distance / SPATIAL_MAX_DISTANCE)
      const pan = Math.max(-1, Math.min(1, dx / SPATIAL_PAN_RANGE))
      nodes.gain.gain.setTargetAtTime(attenuation, now, SPATIAL_SMOOTHING_SECONDS)
      nodes.panner.pan.setTargetAtTime(pan, now, SPATIAL_SMOOTHING_SECONDS)
    }
  }, [])

  const disposeSpatialAudio = useCallback(() => {
    for (const [track, nodes] of spatialNodesRef.current) {
      try {
        ;(track as RemoteAudioTrack).setWebAudioPlugins([])
      } catch {
        // The room may already be tearing down its audio graph.
      }
      nodes.gain.disconnect()
      nodes.panner.disconnect()
    }
    spatialNodesRef.current.clear()
  }, [])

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

  const attachSpatialAudio = useCallback(
    (track: RemoteTrack, identity: string) => {
      const context = audioContextRef.current
      if (!context || track.kind !== Track.Kind.Audio || spatialNodesRef.current.has(track)) {
        return
      }

      const gain = context.createGain()
      const panner = context.createStereoPanner()
      try {
        ;(track as RemoteAudioTrack).setWebAudioPlugins([gain, panner])
      } catch {
        gain.disconnect()
        panner.disconnect()
        return
      }
      spatialNodesRef.current.set(track, { identity, gain, panner })
      applySpatialAudio()
    },
    [applySpatialAudio],
  )

  const detachSpatialAudio = useCallback((track: RemoteTrack) => {
    const nodes = spatialNodesRef.current.get(track)
    if (!nodes) {
      return
    }
    spatialNodesRef.current.delete(track)
    try {
      ;(track as RemoteAudioTrack).setWebAudioPlugins([])
    } catch {
      // The room may already be tearing down its audio graph.
    }
    nodes.gain.disconnect()
    nodes.panner.disconnect()
  }, [])

  const removeRemoteAudio = useCallback(
    (track: RemoteTrack) => {
      const element = elementsRef.current.get(track)
      if (element) {
        element.remove()
        elementsRef.current.delete(track)
      }
      if (track.kind === Track.Kind.Audio) {
        detachSpatialAudio(track)
        try {
          ;(track as RemoteAudioTrack).detach()
        } catch {
          // The track may already be detached while the room is shutting down.
        }
      }
    },
    [detachSpatialAudio],
  )

  const resetRoomState = useCallback(() => {
    roomRef.current = null
    setPhase('idle')
    setMicEnabled(false)
    setCanPlayAudio(true)
    setParticipants([])
    disposeSpatialAudio()
    disposeAudioElements()
    selfPositionRef.current = { x: STAGE_INITIAL_POSITION.x, y: STAGE_INITIAL_POSITION.y }
    remotePositionsRef.current = new Map()
  }, [disposeAudioElements, disposeSpatialAudio])

  const disconnect = useCallback(async () => {
    const room = roomRef.current
    const context = audioContextRef.current
    if (!room && !context) {
      return
    }
    resetRoomState()
    if (room) {
      try {
        await room.disconnect()
      } catch {
        // A disconnected LiveKit room is already in the desired state.
      }
    }
    if (audioContextRef.current === context) {
      audioContextRef.current = null
    }
    if (context && context.state !== 'closed') {
      try {
        await context.close()
      } catch {
        // The context may have been closed while the room was disconnecting.
      }
    }
  }, [resetRoomState])

  const connect = useCallback(
    async (credentials: VoiceCredentials): Promise<boolean> => {
      await disconnect()

      const audioContext = new AudioContext()
      audioContextRef.current = audioContext

      const host = document.createElement('div')
      host.id = 'lhs-voice-audio'
      host.hidden = true
      document.body.appendChild(host)
      audioHostRef.current = host

      const room = new Room({ webAudioMix: { audioContext } })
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
          attachSpatialAudio(track, participant.identity)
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
        if (roomRef.current !== room) {
          return
        }
        resetRoomState()
        const context = audioContextRef.current
        audioContextRef.current = null
        if (context && context.state !== 'closed') {
          void context.close().catch(() => undefined)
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
        if (audioContextRef.current === audioContext) {
          audioContextRef.current = null
        }
        if (audioContext.state !== 'closed') {
          try {
            await audioContext.close()
          } catch {
            // The context may already be closed after a failed connection.
          }
        }
        throw error
      }

      if (roomRef.current !== room) {
        try {
          await room.disconnect()
        } catch {
          // Ignore cleanup failures after a cancelled connection.
        }
        if (audioContextRef.current === audioContext) {
          audioContextRef.current = null
        }
        if (audioContext.state !== 'closed') {
          try {
            await audioContext.close()
          } catch {
            // The context may already be closed after a cancelled connection.
          }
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
            attachSpatialAudio(publication.track, participant.identity)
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
    [attachRemoteAudio, attachSpatialAudio, disconnect, removeRemoteAudio, resetRoomState],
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
    const context = audioContextRef.current
    if (context?.state === 'suspended') {
      await context.resume()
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

  const setSelfSpatialPosition = useCallback(
    (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return
      }
      const self = selfPositionRef.current
      if (self.x === x && self.y === y) {
        return
      }
      selfPositionRef.current = { x, y }
      applySpatialAudio()
    },
    [applySpatialAudio],
  )

  const setRemoteSpatialPositions = useCallback(
    (positions: readonly SpatialPosition[]) => {
      const next = new Map<string, { x: number; y: number }>()
      for (const position of positions) {
        if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
          continue
        }
        next.set(position.id, { x: position.x, y: position.y })
      }
      remotePositionsRef.current = next
      applySpatialAudio()
    },
    [applySpatialAudio],
  )

  useEffect(() => {
    return () => {
      const room = roomRef.current
      const context = audioContextRef.current
      roomRef.current = null
      audioContextRef.current = null
      if (room) {
        void room.disconnect().catch(() => undefined)
      }
      disposeSpatialAudio()
      disposeAudioElements()
      if (context && context.state !== 'closed') {
        void context.close().catch(() => undefined)
      }
    }
  }, [disposeAudioElements, disposeSpatialAudio])

  return {
    canPlayAudio,
    connect,
    disconnect,
    micEnabled,
    participants,
    phase,
    resumeAudio,
    setRemoteSpatialPositions,
    setSelfSpatialPosition,
    setUserVolume,
    toggleMicrophone,
  }
}

export type VoiceController = ReturnType<typeof useVoice>
