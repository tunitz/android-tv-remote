"use client"

import * as React from "react"

import { toast } from "@/components/ui/toast"
import type {
  ClientWsMessage,
  DeviceRuntimeState,
  DiscoveredDevice,
  KeyAction,
  RemoteKeyName,
  SavedDevicePublic,
  ServerWsMessage,
  TvAppShortcut,
} from "@/lib/protocol"

const HAPTICS_KEY = "atv-remote:haptics"
const NAV_MODE_KEY = "atv-remote:nav-mode"
const TRACKPAD_SENSITIVITY_KEY = "atv-remote:trackpad-sensitivity"
const PREF_EVENT = "atv-remote:pref-change"

export type NavMode = "dpad" | "trackpad"
export type TrackpadSensitivity = "low" | "medium" | "high"

function subscribePref(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange)
  window.addEventListener(PREF_EVENT, onStoreChange)
  return () => {
    window.removeEventListener("storage", onStoreChange)
    window.removeEventListener(PREF_EVENT, onStoreChange)
  }
}

function readLocalPref(key: string, fallback: string): string {
  try {
    return window.localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

export function useTvRemote() {
  const [bridgeConnected, setBridgeConnected] = React.useState(false)
  const [hasSnapshot, setHasSnapshot] = React.useState(false)
  const [devices, setDevices] = React.useState<SavedDevicePublic[]>([])
  const [activeDeviceId, setActiveDeviceId] = React.useState<string | null>(null)
  const [states, setStates] = React.useState<Record<string, DeviceRuntimeState>>({})
  const [discovered, setDiscovered] = React.useState<DiscoveredDevice[]>([])
  const [discovering, setDiscovering] = React.useState(false)
  const [apps, setApps] = React.useState<TvAppShortcut[]>([])

  const hapticsRaw = React.useSyncExternalStore(
    subscribePref,
    () => readLocalPref(HAPTICS_KEY, "true"),
    () => "true"
  )
  const navModeRaw = React.useSyncExternalStore(
    subscribePref,
    () => readLocalPref(NAV_MODE_KEY, "dpad"),
    () => "dpad"
  )
  const trackpadSensitivityRaw = React.useSyncExternalStore(
    subscribePref,
    () => readLocalPref(TRACKPAD_SENSITIVITY_KEY, "medium"),
    () => "medium"
  )

  const hapticsEnabled = hapticsRaw !== "false"
  const navMode: NavMode = navModeRaw === "trackpad" ? "trackpad" : "dpad"
  const trackpadSensitivity: TrackpadSensitivity =
    trackpadSensitivityRaw === "low" || trackpadSensitivityRaw === "high"
      ? trackpadSensitivityRaw
      : "medium"

  const wsRef = React.useRef<WebSocket | null>(null)
  const reconnectTimerRef = React.useRef<number | null>(null)
  const retryDelayRef = React.useRef(500)
  const buildIdRef = React.useRef<string | null>(null)

  const setHapticsEnabled = React.useCallback((enabled: boolean) => {
    try {
      window.localStorage.setItem(HAPTICS_KEY, String(enabled))
      window.dispatchEvent(new Event(PREF_EVENT))
    } catch {
      // Ignore
    }
  }, [])

  const setNavMode = React.useCallback((mode: NavMode) => {
    try {
      window.localStorage.setItem(NAV_MODE_KEY, mode)
      window.dispatchEvent(new Event(PREF_EVENT))
    } catch {
      // Ignore
    }
  }, [])

  const setTrackpadSensitivity = React.useCallback(
    (sensitivity: TrackpadSensitivity) => {
      try {
        window.localStorage.setItem(TRACKPAD_SENSITIVITY_KEY, sensitivity)
        window.dispatchEvent(new Event(PREF_EVENT))
      } catch {
        // Ignore
      }
    },
    []
  )

  const triggerHaptic = React.useCallback(
    (duration = 12) => {
      if (!hapticsEnabled) return
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(duration)
      }
    },
    [hapticsEnabled]
  )

  const send = React.useCallback((message: ClientWsMessage): boolean => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false
    }
    ws.send(JSON.stringify(message))
    return true
  }, [])

  React.useEffect(() => {
    let unmounted = false

    const clearReconnectTimer = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current)
        reconnectTimerRef.current = null
      }
    }

    const connect = () => {
      if (unmounted) return
      clearReconnectTimer()

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`)
      wsRef.current = ws

      ws.addEventListener("open", () => {
        if (unmounted) return
        retryDelayRef.current = 500
        setBridgeConnected(true)
      })

      ws.addEventListener("message", (event) => {
        if (unmounted) return
        let msg: ServerWsMessage
        try {
          msg = JSON.parse(String(event.data)) as ServerWsMessage
        } catch {
          return
        }

        switch (msg.type) {
          case "snapshot":
            if (msg.buildId) {
              if (buildIdRef.current && buildIdRef.current !== msg.buildId) {
                try {
                  if (window.sessionStorage.getItem("atv-remote:reloaded-build") !== msg.buildId) {
                    window.sessionStorage.setItem("atv-remote:reloaded-build", msg.buildId)
                    window.location.reload()
                    return
                  }
                } catch {
                  window.location.reload()
                  return
                }
              }
              buildIdRef.current = msg.buildId
            }
            setDevices(msg.devices)
            setActiveDeviceId(msg.activeDeviceId)
            setStates(msg.states)
            setDiscovered(msg.discovered)
            setDiscovering(msg.discovering)
            setApps(msg.apps)
            setHasSnapshot(true)
            break
          case "device:state":
            setStates((prev) => ({ ...prev, [msg.state.deviceId]: msg.state }))
            break
          case "devices:updated":
            setDevices(msg.devices)
            setActiveDeviceId(msg.activeDeviceId)
            break
          case "discovered:updated":
            setDiscovered(msg.discovered)
            setDiscovering(msg.discovering)
            break
          case "apps:updated":
            setApps(msg.apps)
            break
          case "toast":
            toast.add({
              title: msg.title,
              description: msg.description,
              type: msg.level,
            })
            break
        }
      })

      ws.addEventListener("close", () => {
        if (unmounted) return
        setBridgeConnected(false)
        wsRef.current = null
        const delay = retryDelayRef.current
        retryDelayRef.current = Math.min(retryDelayRef.current * 1.6, 5000)
        reconnectTimerRef.current = window.setTimeout(connect, delay)
      })

      ws.addEventListener("error", () => {
        ws.close()
      })
    }

    connect()

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        const ws = wsRef.current
        if (!ws || ws.readyState === WebSocket.CLOSED) {
          retryDelayRef.current = 500
          connect()
        } else if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "sync" } satisfies ClientWsMessage))
        }
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange)

    return () => {
      unmounted = true
      clearReconnectTimer()
      document.removeEventListener("visibilitychange", onVisibilityChange)
      wsRef.current?.close()
      wsRef.current = null
    }
  }, [])

  const activeDevice = React.useMemo(
    () => devices.find((d) => d.id === activeDeviceId) ?? null,
    [devices, activeDeviceId]
  )

  const activeState = React.useMemo<DeviceRuntimeState | null>(() => {
    if (!activeDeviceId) return null
    return (
      states[activeDeviceId] ?? {
        deviceId: activeDeviceId,
        status: "disconnected",
        powered: null,
        volume: null,
        currentApp: null,
        error: null,
      }
    )
  }, [activeDeviceId, states])

  const sendKey = React.useCallback(
    (key: RemoteKeyName, action: KeyAction = "short") => {
      if (!activeDeviceId) return
      if (action !== "end_long") {
        triggerHaptic(action === "start_long" ? 20 : 12)
      }
      send({ type: "remote:key", deviceId: activeDeviceId, key, action })
    },
    [activeDeviceId, send, triggerHaptic]
  )

  const sendPower = React.useCallback(() => {
    if (!activeDeviceId) return
    triggerHaptic(22)
    send({ type: "remote:power", deviceId: activeDeviceId })
  }, [activeDeviceId, send, triggerHaptic])

  const sendText = React.useCallback(
    (text: string, submit = false) => {
      if (!activeDeviceId) return
      triggerHaptic(10)
      send({ type: "remote:text", deviceId: activeDeviceId, text, submit })
    },
    [activeDeviceId, send, triggerHaptic]
  )

  const launchApp = React.useCallback(
    (link: string) => {
      if (!activeDeviceId) return
      triggerHaptic(16)
      send({ type: "remote:app", deviceId: activeDeviceId, link })
    },
    [activeDeviceId, send, triggerHaptic]
  )

  const discover = React.useCallback(() => {
    send({ type: "discover" })
  }, [send])

  const addDevice = React.useCallback(
    (input: { name: string; host: string; autoPair?: boolean }) => {
      send({ type: "device:add", ...input })
    },
    [send]
  )

  const selectDevice = React.useCallback(
    (deviceId: string) => {
      triggerHaptic(10)
      send({ type: "device:select", deviceId })
    },
    [send, triggerHaptic]
  )

  const renameDevice = React.useCallback(
    (deviceId: string, name: string) => {
      send({ type: "device:rename", deviceId, name })
    },
    [send]
  )

  const setDeviceMac = React.useCallback(
    (deviceId: string, mac: string) => {
      send({ type: "device:set-mac", deviceId, mac })
    },
    [send]
  )

  const wakeDevice = React.useCallback(
    (deviceId: string) => {
      triggerHaptic(22)
      send({ type: "device:wake", deviceId })
    },
    [send, triggerHaptic]
  )

  const removeDevice = React.useCallback(
    (deviceId: string) => {
      send({ type: "device:remove", deviceId })
    },
    [send]
  )

  const connectDevice = React.useCallback(
    (deviceId: string) => {
      send({ type: "device:connect", deviceId })
    },
    [send]
  )

  const disconnectDevice = React.useCallback(
    (deviceId: string) => {
      send({ type: "device:disconnect", deviceId })
    },
    [send]
  )

  const startPairing = React.useCallback(
    (deviceId: string) => {
      send({ type: "pair:start", deviceId })
    },
    [send]
  )

  const submitPairingCode = React.useCallback(
    (deviceId: string, code: string) => {
      send({ type: "pair:submit", deviceId, code })
    },
    [send]
  )

  const cancelPairing = React.useCallback(
    (deviceId: string) => {
      send({ type: "pair:cancel", deviceId })
    },
    [send]
  )

  const addApp = React.useCallback(
    (name: string, link: string, packageName?: string) => {
      send({ type: "apps:add", name, link, packageName })
    },
    [send]
  )

  const removeApp = React.useCallback(
    (appId: string) => {
      send({ type: "apps:remove", appId })
    },
    [send]
  )

  const resetApps = React.useCallback(() => {
    send({ type: "apps:reset" })
  }, [send])

  return {
    bridgeConnected,
    hasSnapshot,
    devices,
    activeDevice,
    activeDeviceId,
    activeState,
    states,
    discovered,
    discovering,
    apps,
    hapticsEnabled,
    setHapticsEnabled,
    navMode,
    setNavMode,
    trackpadSensitivity,
    setTrackpadSensitivity,
    sendKey,
    sendPower,
    sendText,
    launchApp,
    discover,
    addDevice,
    selectDevice,
    renameDevice,
    setDeviceMac,
    wakeDevice,
    removeDevice,
    connectDevice,
    disconnectDevice,
    startPairing,
    submitPairingCode,
    cancelPairing,
    addApp,
    removeApp,
    resetApps,
  }
}
