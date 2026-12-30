"use client"

import * as React from "react"
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  EllipsisIcon,
  FastForwardIcon,
  Gamepad2Icon,
  Grid2X2Icon,
  HandIcon,
  HomeIcon,
  KeyboardIcon,
  KeyRoundIcon,
  PlayIcon,
  PlugIcon,
  PowerIcon,
  RewindIcon,
  TvIcon,
  Volume1Icon,
  Volume2Icon,
  VolumeXIcon,
  WifiOffIcon,
} from "lucide-react"

import { AppsDrawer } from "@/components/remote/apps-drawer"
import { DevicesDrawer } from "@/components/remote/devices-drawer"
import { DpadControl } from "@/components/remote/dpad-control"
import { KeyboardDrawer } from "@/components/remote/keyboard-drawer"
import { MoreDrawer } from "@/components/remote/more-drawer"
import { PairingDialog } from "@/components/remote/pairing-dialog"
import { TactileButton, useTactilePress } from "@/components/remote/tactile-button"
import { TrackpadControl } from "@/components/remote/trackpad-control"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useTvRemote, type NavMode } from "@/hooks/use-tv-remote"
import { formatAppName, type KeyAction, type RemoteKeyName } from "@/lib/protocol"

const VOLUME_HOLD_MS = 320

function HoldVolumeButton({
  keyName,
  label,
  disabled,
  onKey,
  children,
}: {
  keyName: RemoteKeyName
  label: string
  disabled?: boolean
  onKey: (key: RemoteKeyName, action?: KeyAction) => void
  children: React.ReactNode
}) {
  const { pressed, startPress, endPress } = useTactilePress()
  const timerRef = React.useRef<number | null>(null)
  const isLongRef = React.useRef(false)
  const activeRef = React.useRef(false)

  const clear = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  React.useEffect(() => clear, [])

  const finish = (cancelled: boolean) => {
    endPress()
    if (!activeRef.current) return
    activeRef.current = false
    clear()
    if (isLongRef.current) {
      isLongRef.current = false
      onKey(keyName, "end_long")
    } else if (!cancelled && !disabled) {
      onKey(keyName, "short")
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="lg"
      disabled={disabled}
      aria-label={label}
      data-pressed={pressed ? "true" : undefined}
      className="h-12 flex-1 rounded-full transition-all duration-100 select-none touch-none data-[pressed=true]:scale-95 data-[pressed=true]:bg-accent data-[pressed=true]:text-accent-foreground"
      onPointerDown={(e) => {
        if (disabled) return
        e.preventDefault()
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // Ignore capture errors
        }
        startPress()
        activeRef.current = true
        isLongRef.current = false
        clear()
        timerRef.current = window.setTimeout(() => {
          isLongRef.current = true
          onKey(keyName, "start_long")
        }, VOLUME_HOLD_MS)
      }}
      onPointerUp={() => finish(false)}
      onPointerCancel={() => finish(true)}
      onPointerLeave={() => {
        if (isLongRef.current) finish(true)
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </Button>
  )
}

/**
 * Works around the iOS WebKit standalone PWA viewport bug where `100dvh` / `fixed inset-0`
 * stops short of the bottom of the screen by the status bar + safe area height.
 */
function useStandaloneViewportHeight() {
  React.useEffect(() => {
    const getSafeTop = () => {
      const probe = document.createElement("div")
      probe.style.position = "fixed"
      probe.style.paddingTop = "env(safe-area-inset-top)"
      document.body.appendChild(probe)
      const safeTop = Number.parseFloat(window.getComputedStyle(probe).paddingTop) || 0
      probe.remove()
      return safeTop
    }

    const syncHeight = () => {
      const isIosStandalone =
        typeof navigator !== "undefined" &&
        "standalone" in navigator &&
        Boolean((navigator as { standalone?: boolean }).standalone)

      if (isIosStandalone && getSafeTop() > 0) {
        const isLandscape = window.innerWidth > window.innerHeight
        const physicalHeight = isLandscape
          ? Math.min(window.screen.width, window.screen.height)
          : Math.max(window.screen.width, window.screen.height)
        const target = Math.max(window.innerHeight, physicalHeight)
        document.documentElement.style.setProperty("--app-height", `${target}px`)
      } else {
        document.documentElement.style.setProperty("--app-height", `${window.innerHeight}px`)
      }
    }

    syncHeight()
    window.addEventListener("resize", syncHeight)
    window.addEventListener("orientationchange", syncHeight)
    return () => {
      window.removeEventListener("resize", syncHeight)
      window.removeEventListener("orientationchange", syncHeight)
    }
  }, [])
}

export function RemoteShell() {
  useStandaloneViewportHeight()

  const remote = useTvRemote()
  const [devicesOpen, setDevicesOpen] = React.useState(false)
  const [appsOpen, setAppsOpen] = React.useState(false)
  const [keyboardOpen, setKeyboardOpen] = React.useState(false)
  const [moreOpen, setMoreOpen] = React.useState(false)
  const [pairingManualOpen, setPairingManualOpen] = React.useState(false)

  const status = remote.activeState?.status ?? "disconnected"
  const isConnected = remote.bridgeConnected && status === "connected"
  const isPairingActive = status === "pairing" || status === "awaiting_pin"
  const isConnecting = status === "connecting"
  const canWake = Boolean(
    remote.bridgeConnected &&
      remote.activeDevice &&
      remote.activeDevice.paired &&
      status !== "unpaired" &&
      !isPairingActive &&
      remote.activeDevice.mac
  )
  const pairingOpen = isPairingActive || (pairingManualOpen && !isConnected)
  const [slowConnecting, setSlowConnecting] = React.useState(false)

  React.useEffect(() => {
    if (!isConnecting) return
    const timer = window.setTimeout(() => setSlowConnecting(true), 1500)
    return () => {
      window.clearTimeout(timer)
      setSlowConnecting(false)
    }
  }, [isConnecting, remote.activeDeviceId])

  // Keyboard shortcuts when using on desktop/tablet with physical keyboard
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isConnected || keyboardOpen || devicesOpen || pairingOpen) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      const map: Record<string, RemoteKeyName> = {
        ArrowUp: "DPAD_UP",
        ArrowDown: "DPAD_DOWN",
        ArrowLeft: "DPAD_LEFT",
        ArrowRight: "DPAD_RIGHT",
        Enter: "DPAD_CENTER",
        Escape: "BACK",
        Backspace: "BACK",
        " ": "MEDIA_PLAY_PAUSE",
      }
      const keyName = map[event.key]
      if (!keyName) return
      event.preventDefault()
      remote.sendKey(keyName)
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [devicesOpen, isConnected, keyboardOpen, pairingOpen, remote])

  const currentAppLabel = formatAppName(remote.activeState?.currentApp ?? null)
  const volume = remote.activeState?.volume ?? null
  const isMuted = Boolean(volume?.muted)

  const statusLabel = !remote.bridgeConnected
    ? "Reconnecting"
    : !remote.activeDevice
      ? "No TV"
      : status === "connected"
        ? currentAppLabel || "Connected"
        : status === "connecting"
          ? "Connecting…"
          : status === "pairing" || status === "awaiting_pin"
            ? "Pairing…"
            : status === "unpaired"
              ? "Unpaired"
              : "Offline"

  return (
    <div
      className="fixed top-0 right-0 left-0 flex justify-center overflow-hidden bg-background"
      style={{ height: "var(--app-height, 100dvh)" }}
    >
      <main className="flex h-full w-full max-w-md flex-col justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-2">
          <TactileButton
            type="button"
            variant="outline"
            onClick={() => setDevicesOpen(true)}
            className="h-12 min-w-0 flex-1 justify-between rounded-2xl px-3.5"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <TvIcon className="shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-col items-start">
                <span className="max-w-full truncate text-sm font-semibold">
                  {remote.activeDevice ? remote.activeDevice.name : "Select a TV"}
                </span>
                <span className="max-w-full truncate text-xs text-muted-foreground">
                  {statusLabel}
                </span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {!remote.bridgeConnected || isConnecting ? (
                <Spinner />
              ) : (
                <Badge
                  variant={
                    isConnected
                      ? "default"
                      : status === "error" || status === "unpaired"
                        ? "destructive"
                        : "secondary"
                  }
                >
                  {isConnected ? "On" : status === "unpaired" ? "Pair" : "Off"}
                </Badge>
              )}
              <ChevronDownIcon className="text-muted-foreground" />
            </span>
          </TactileButton>

          <TactileButton
            type="button"
            variant={
              !isConnected && canWake
                ? "outline"
                : remote.activeState?.powered === false
                  ? "outline"
                  : "destructive"
            }
            size="icon-lg"
            disabled={!isConnected && !canWake}
            aria-label={!isConnected && canWake ? "Wake TV" : "Toggle TV Power"}
            onClick={remote.sendPower}
            className="size-12 shrink-0 rounded-2xl"
          >
            <PowerIcon />
          </TactileButton>
        </header>

        {/* Connection / Setup Banner */}
        {!remote.hasSnapshot ? (
          <div className="flex flex-col gap-3 py-4">
            <Skeleton className="h-12 w-full rounded-2xl" />
            <Skeleton className="mx-auto size-56 rounded-full" />
          </div>
        ) : !remote.bridgeConnected ? (
          <Alert className="my-2">
            <WifiOffIcon />
            <AlertTitle>Bridge disconnected</AlertTitle>
            <AlertDescription>
              Reconnecting to the local TV bridge server…
            </AlertDescription>
          </Alert>
        ) : !remote.activeDevice ? (
          <Alert className="my-2">
            <TvIcon />
            <AlertTitle>Connect your Android TV or Google TV</AlertTitle>
            <AlertDescription className="flex flex-col gap-2.5">
              <span>
                Pair with any TV on your Wi-Fi network — no Developer Mode or ADB needed.
              </span>
              <div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    remote.discover()
                    setDevicesOpen(true)
                  }}
                >
                  Find or Add TV
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : isConnecting && slowConnecting && remote.activeDevice.paired ? (
          <Alert className="my-2">
            <PowerIcon />
            <AlertTitle>{remote.activeDevice.name} may be asleep</AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <span>
                {canWake
                  ? "The TV isn't responding yet. Send a Wake-on-LAN signal to power it on."
                  : "Waiting for the TV to respond on Wi-Fi. Turn it on once to auto-save its MAC for Wake-on-LAN."}
              </span>
              {canWake ? (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => remote.wakeDevice(remote.activeDevice!.id)}
                  >
                    <PowerIcon data-icon="inline-start" />
                    Wake TV
                  </Button>
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : !isConnected && !isConnecting ? (
          <Alert
            variant={status === "error" || status === "unpaired" ? "destructive" : "default"}
            className="my-2"
          >
            <PlugIcon />
            <AlertTitle>
              {!remote.activeDevice.paired || status === "unpaired"
                ? `${remote.activeDevice.name} needs pairing`
                : `${remote.activeDevice.name} is offline`}
            </AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <span>
                {remote.activeState?.error ||
                  (remote.activeDevice.paired
                    ? canWake
                      ? "Wake your TV over Wi-Fi or tap Reconnect."
                      : "Wake your TV or tap Reconnect."
                    : "Start pairing and enter the 6-character PIN displayed on your TV.")}
              </span>
              <div className="flex flex-wrap gap-2">
                {canWake ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => remote.wakeDevice(remote.activeDevice!.id)}
                  >
                    <PowerIcon data-icon="inline-start" />
                    Wake TV
                  </Button>
                ) : null}
                {remote.activeDevice.paired && status !== "unpaired" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => remote.connectDevice(remote.activeDevice!.id)}
                  >
                    <PlugIcon data-icon="inline-start" />
                    Reconnect
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant={canWake ? "outline" : "default"}
                  onClick={() => {
                    remote.startPairing(remote.activeDevice!.id)
                    setPairingManualOpen(true)
                  }}
                >
                  <KeyRoundIcon data-icon="inline-start" />
                  {remote.activeDevice.paired ? "Re-pair" : "Pair TV"}
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : null}

        {/* Center Navigation Surface */}
        <section className="flex min-h-0 flex-1 flex-col items-center gap-3 py-3">
          <ToggleGroup
            variant="outline"
            size="sm"
            spacing={0}
            value={[remote.navMode]}
            onValueChange={(values) => {
              const next = values[0] as NavMode | undefined
              if (next === "dpad" || next === "trackpad") {
                remote.setNavMode(next)
              }
            }}
          >
            <ToggleGroupItem value="dpad">
              <Gamepad2Icon data-icon="inline-start" />
              D-Pad
            </ToggleGroupItem>
            <ToggleGroupItem value="trackpad">
              <HandIcon data-icon="inline-start" />
              Trackpad
            </ToggleGroupItem>
          </ToggleGroup>

          <div className="flex min-h-0 w-full flex-1">
            {remote.navMode === "dpad" ? (
              <DpadControl disabled={!isConnected} onKey={remote.sendKey} />
            ) : (
              <TrackpadControl
                disabled={!isConnected}
                sensitivity={remote.trackpadSensitivity}
                onKey={remote.sendKey}
              />
            )}
          </div>
        </section>

        {/* Core Navigation + Volume + Media Cluster */}
        <section className="flex flex-col gap-3 pb-3">
          {/* Back / Home */}
          <div className="grid grid-cols-2 gap-2">
            <TactileButton
              type="button"
              variant="secondary"
              size="lg"
              disabled={!isConnected}
              aria-label="Back"
              onClick={() => remote.sendKey("BACK")}
              className="h-13 rounded-2xl"
            >
              <ArrowLeftIcon data-icon="inline-start" />
              <span>Back</span>
            </TactileButton>
            <TactileButton
              type="button"
              variant="secondary"
              size="lg"
              disabled={!isConnected}
              aria-label="Home"
              onClick={() => remote.sendKey("HOME")}
              className="h-13 rounded-2xl"
            >
              <HomeIcon data-icon="inline-start" />
              <span>Home</span>
            </TactileButton>
          </div>

          {/* Volume Bar */}
          <div className="flex items-center gap-1 rounded-full border border-border bg-card p-1">
            <HoldVolumeButton
              keyName="VOLUME_DOWN"
              label="Volume Down"
              disabled={!isConnected}
              onKey={remote.sendKey}
            >
              <Volume1Icon />
            </HoldVolumeButton>

            <Separator orientation="vertical" className="h-6" />

            <TactileButton
              type="button"
              variant={isMuted ? "destructive" : "ghost"}
              size="lg"
              disabled={!isConnected}
              aria-label={isMuted ? "Unmute" : "Mute"}
              aria-pressed={isMuted}
              onClick={() => remote.sendKey("VOLUME_MUTE")}
              className="h-12 min-w-22 rounded-full px-4"
            >
              {isMuted ? (
                <VolumeXIcon data-icon="inline-start" />
              ) : (
                <Volume2Icon data-icon={volume ? "inline-start" : undefined} />
              )}
              {volume ? (
                <span className="font-mono text-xs">
                  {isMuted ? "Muted" : `${volume.level}`}
                </span>
              ) : null}
            </TactileButton>

            <Separator orientation="vertical" className="h-6" />

            <HoldVolumeButton
              keyName="VOLUME_UP"
              label="Volume Up"
              disabled={!isConnected}
              onKey={remote.sendKey}
            >
              <Volume2Icon />
            </HoldVolumeButton>
          </div>

          {/* Media Controls */}
          <div className="grid grid-cols-3 gap-2">
            <TactileButton
              type="button"
              variant="outline"
              size="lg"
              disabled={!isConnected}
              aria-label="Rewind"
              onClick={() => remote.sendKey("MEDIA_REWIND")}
              className="h-12 rounded-2xl"
            >
              <RewindIcon />
            </TactileButton>
            <TactileButton
              type="button"
              variant="default"
              size="lg"
              disabled={!isConnected}
              aria-label="Play or Pause"
              onClick={() => remote.sendKey("MEDIA_PLAY_PAUSE")}
              className="h-12 rounded-2xl data-[pressed=true]:bg-primary/80 data-[pressed=true]:text-primary-foreground"
            >
              <PlayIcon />
            </TactileButton>
            <TactileButton
              type="button"
              variant="outline"
              size="lg"
              disabled={!isConnected}
              aria-label="Fast Forward"
              onClick={() => remote.sendKey("MEDIA_FAST_FORWARD")}
              className="h-12 rounded-2xl"
            >
              <FastForwardIcon />
            </TactileButton>
          </div>
        </section>

        <Separator />

        {/* Bottom Action Dock */}
        <nav aria-label="Remote tools" className="grid grid-cols-4 gap-2 pt-3">
          <TactileButton
            type="button"
            variant="ghost"
            onClick={() => setKeyboardOpen(true)}
            className="h-13 flex-col gap-1 rounded-2xl text-xs"
          >
            <KeyboardIcon />
            <span>Keyboard</span>
          </TactileButton>
          <TactileButton
            type="button"
            variant="ghost"
            onClick={() => setAppsOpen(true)}
            className="h-13 flex-col gap-1 rounded-2xl text-xs"
          >
            <Grid2X2Icon />
            <span>Apps</span>
          </TactileButton>
          <TactileButton
            type="button"
            variant="ghost"
            onClick={() => {
              remote.discover()
              setDevicesOpen(true)
            }}
            className="h-13 flex-col gap-1 rounded-2xl text-xs"
          >
            <TvIcon />
            <span>TVs</span>
          </TactileButton>
          <TactileButton
            type="button"
            variant="ghost"
            onClick={() => setMoreOpen(true)}
            className="h-13 flex-col gap-1 rounded-2xl text-xs"
          >
            <EllipsisIcon />
            <span>More</span>
          </TactileButton>
        </nav>

        {/* Drawers & Dialogs */}
        <KeyboardDrawer
          open={keyboardOpen}
          onOpenChange={setKeyboardOpen}
          disabled={!isConnected}
          onSendText={remote.sendText}
          onLaunchApp={remote.launchApp}
          onKey={remote.sendKey}
        />

        <AppsDrawer
          open={appsOpen}
          onOpenChange={setAppsOpen}
          disabled={!isConnected}
          currentApp={remote.activeState?.currentApp ?? null}
          apps={remote.apps}
          onLaunchApp={remote.launchApp}
          onAddApp={remote.addApp}
          onRemoveApp={remote.removeApp}
          onResetApps={remote.resetApps}
        />

        <DevicesDrawer
          open={devicesOpen}
          onOpenChange={setDevicesOpen}
          devices={remote.devices}
          activeDeviceId={remote.activeDeviceId}
          states={remote.states}
          discovered={remote.discovered}
          discovering={remote.discovering}
          onDiscover={remote.discover}
          onAddDevice={remote.addDevice}
          onSelectDevice={remote.selectDevice}
          onRenameDevice={remote.renameDevice}
          onSetDeviceMac={remote.setDeviceMac}
          onWakeDevice={remote.wakeDevice}
          onRemoveDevice={remote.removeDevice}
          onConnectDevice={remote.connectDevice}
          onDisconnectDevice={remote.disconnectDevice}
          onStartPairing={remote.startPairing}
        />

        <MoreDrawer
          open={moreOpen}
          onOpenChange={setMoreOpen}
          hapticsEnabled={remote.hapticsEnabled}
          onHapticsChange={remote.setHapticsEnabled}
          trackpadSensitivity={remote.trackpadSensitivity}
          onTrackpadSensitivityChange={remote.setTrackpadSensitivity}
        />

        <PairingDialog
          device={remote.activeDevice}
          state={remote.activeState}
          open={pairingOpen}
          onOpenChange={setPairingManualOpen}
          onSubmitCode={remote.submitPairingCode}
          onRetry={remote.startPairing}
          onCancel={remote.cancelPairing}
        />
      </main>
    </div>
  )
}
