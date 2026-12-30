import { EventEmitter } from "node:events"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  createAndroidRemote,
  RemoteDirection,
  RemoteKeyCode,
  type AndroidRemote,
} from "./atv-protocol"

import type {
  DeviceRuntimeState,
  DiscoveredDevice,
  KeyAction,
  RemoteKeyName,
  ServerWsMessage,
} from "../lib/protocol"
import { discoverAndroidTvs } from "./discovery"
import { createLogger } from "./logger"
import { DeviceStore } from "./store"
import { lookupMacFromArp, normalizeMac, sendWakeOnLan } from "./wol"

const log = createLogger("tv-manager")

const KEY_CODE_MAP: Record<RemoteKeyName, number> = {
  DPAD_UP: RemoteKeyCode.KEYCODE_DPAD_UP,
  DPAD_DOWN: RemoteKeyCode.KEYCODE_DPAD_DOWN,
  DPAD_LEFT: RemoteKeyCode.KEYCODE_DPAD_LEFT,
  DPAD_RIGHT: RemoteKeyCode.KEYCODE_DPAD_RIGHT,
  DPAD_CENTER: RemoteKeyCode.KEYCODE_DPAD_CENTER,
  BACK: RemoteKeyCode.KEYCODE_BACK,
  HOME: RemoteKeyCode.KEYCODE_HOME,
  MENU: RemoteKeyCode.KEYCODE_MENU,
  APP_SWITCH: RemoteKeyCode.KEYCODE_APP_SWITCH,
  INFO: RemoteKeyCode.KEYCODE_INFO,
  SETTINGS: RemoteKeyCode.KEYCODE_SETTINGS,
  POWER: RemoteKeyCode.KEYCODE_POWER,
  VOLUME_UP: RemoteKeyCode.KEYCODE_VOLUME_UP,
  VOLUME_DOWN: RemoteKeyCode.KEYCODE_VOLUME_DOWN,
  VOLUME_MUTE: RemoteKeyCode.KEYCODE_VOLUME_MUTE,
  MEDIA_PLAY_PAUSE: RemoteKeyCode.KEYCODE_MEDIA_PLAY_PAUSE,
  MEDIA_REWIND: RemoteKeyCode.KEYCODE_MEDIA_REWIND,
  MEDIA_FAST_FORWARD: RemoteKeyCode.KEYCODE_MEDIA_FAST_FORWARD,
  MEDIA_PREVIOUS: RemoteKeyCode.KEYCODE_MEDIA_PREVIOUS,
  MEDIA_NEXT: RemoteKeyCode.KEYCODE_MEDIA_NEXT,
  CHANNEL_UP: RemoteKeyCode.KEYCODE_CHANNEL_UP,
  CHANNEL_DOWN: RemoteKeyCode.KEYCODE_CHANNEL_DOWN,
  TV_INPUT: RemoteKeyCode.KEYCODE_TV_INPUT,
  GUIDE: RemoteKeyCode.KEYCODE_GUIDE,
  CAPTIONS: RemoteKeyCode.KEYCODE_CAPTIONS,
  SEARCH: RemoteKeyCode.KEYCODE_SEARCH,
  ASSIST: RemoteKeyCode.KEYCODE_ASSIST,
  DEL: RemoteKeyCode.KEYCODE_DEL,
  ENTER: RemoteKeyCode.KEYCODE_ENTER,
}

const DIRECTION_MAP: Record<KeyAction, number> = {
  short: RemoteDirection.SHORT,
  start_long: RemoteDirection.START_LONG,
  end_long: RemoteDirection.END_LONG,
}

const HEX_PIN_REGEX = /^[0-9A-F]{6}$/

function readBuildId(): string {
  try {
    const id = readFileSync(resolve(".next/BUILD_ID"), "utf8").trim()
    if (id) return id
  } catch {
    // Dev mode has no .next/BUILD_ID
  }
  return `dev-${Date.now()}`
}

const SERVER_BUILD_ID = readBuildId()

export class TvManager extends EventEmitter {
  readonly store: DeviceStore
  private readonly remotes = new Map<string, AndroidRemote>()
  private readonly states = new Map<string, DeviceRuntimeState>()
  private readonly wakeTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly powerWakeFallbackTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private discovered: DiscoveredDevice[] = []
  private discovering = false

  constructor(store = new DeviceStore()) {
    super()
    this.store = store
    for (const device of this.store.listDevices()) {
      this.states.set(device.id, this.createInitialState(device.id))
    }
  }

  private createInitialState(deviceId: string): DeviceRuntimeState {
    return {
      deviceId,
      status: "disconnected",
      powered: null,
      volume: null,
      currentApp: null,
      error: null,
    }
  }

  private broadcast(message: ServerWsMessage): void {
    this.emit("message", message)
  }

  private toast(
    level: "info" | "success" | "warning" | "error",
    title: string,
    description?: string
  ): void {
    this.broadcast({ type: "toast", level, title, description })
  }

  private updateState(
    deviceId: string,
    patch: Partial<Omit<DeviceRuntimeState, "deviceId">>
  ): DeviceRuntimeState {
    const current = this.states.get(deviceId) ?? this.createInitialState(deviceId)
    const next: DeviceRuntimeState = { ...current, ...patch, deviceId }
    this.states.set(deviceId, next)
    this.broadcast({ type: "device:state", state: next })
    return next
  }

  private annotateDiscovered(): DiscoveredDevice[] {
    return this.discovered.map((item) => {
      const saved = this.store.findByHost(item.host)
      return { ...item, alreadySavedId: saved?.id }
    })
  }

  getSnapshot(): ServerWsMessage {
    const statesRecord: Record<string, DeviceRuntimeState> = {}
    for (const device of this.store.listDevices()) {
      statesRecord[device.id] =
        this.states.get(device.id) ?? this.createInitialState(device.id)
    }

    return {
      type: "snapshot",
      buildId: SERVER_BUILD_ID,
      devices: this.store.listPublicDevices(),
      activeDeviceId: this.store.getActiveDeviceId(),
      states: statesRecord,
      discovered: this.annotateDiscovered(),
      apps: this.store.listApps(),
      discovering: this.discovering,
    }
  }

  async init(): Promise<void> {
    for (const device of this.store.listDevices()) {
      void this.refreshDeviceMac(device.id)
    }
    const activeId = this.store.getActiveDeviceId()
    if (activeId) {
      const device = this.store.getDevice(activeId)
      if (device?.cert?.cert && device?.cert?.key) {
        void this.connectDevice(activeId)
      }
    }
    void this.scanNetwork()
  }

  private async refreshDeviceMac(deviceId: string): Promise<string | null> {
    const device = this.store.getDevice(deviceId)
    if (!device) return null
    const learned = await lookupMacFromArp(device.host)
    if (learned) {
      const { changed } = this.store.setDeviceMac(deviceId, learned)
      if (changed) {
        log.info("Learned TV MAC address from ARP", {
          deviceId,
          name: device.name,
          host: device.host,
          mac: learned,
        })
        this.broadcast({
          type: "devices:updated",
          devices: this.store.listPublicDevices(),
          activeDeviceId: this.store.getActiveDeviceId(),
        })
      }
      return learned
    }
    return device.mac ?? null
  }

  async scanNetwork(): Promise<void> {
    if (this.discovering) return
    this.discovering = true
    this.broadcast({
      type: "discovered:updated",
      discovered: this.annotateDiscovered(),
      discovering: true,
    })

    try {
      this.discovered = await discoverAndroidTvs(3500)
      log.info("mDNS scan finished", { count: this.discovered.length })
    } finally {
      this.discovering = false
      this.broadcast({
        type: "discovered:updated",
        discovered: this.annotateDiscovered(),
        discovering: false,
      })
    }
  }

  addDevice(input: {
    name: string
    host: string
    mac?: string
    pairingPort?: number
    remotePort?: number
    autoPair?: boolean
  }): void {
    const host = input.host.trim()
    if (!host) {
      this.toast("error", "Invalid TV address", "Enter an IP address or hostname.")
      return
    }

    const device = this.store.addDevice(input)
    if (!this.states.has(device.id)) {
      this.states.set(device.id, this.createInitialState(device.id))
    }

    this.broadcast({
      type: "devices:updated",
      devices: this.store.listPublicDevices(),
      activeDeviceId: this.store.getActiveDeviceId(),
    })
    this.broadcast({
      type: "discovered:updated",
      discovered: this.annotateDiscovered(),
      discovering: this.discovering,
    })

    void this.refreshDeviceMac(device.id)

    if (device.cert?.cert && device.cert?.key) {
      void this.connectDevice(device.id)
    } else if (input.autoPair !== false) {
      void this.startPairing(device.id)
    }
  }

  selectDevice(deviceId: string): void {
    const device = this.store.getDevice(deviceId)
    if (!device) return
    this.store.setActiveDeviceId(deviceId)
    this.broadcast({
      type: "devices:updated",
      devices: this.store.listPublicDevices(),
      activeDeviceId: deviceId,
    })

    const state = this.states.get(deviceId)
    if (
      device.cert?.cert &&
      device.cert?.key &&
      (!state || state.status === "disconnected" || state.status === "error")
    ) {
      void this.connectDevice(deviceId)
    }
  }

  renameDevice(deviceId: string, name: string): void {
    const updated = this.store.renameDevice(deviceId, name)
    if (!updated) return
    this.broadcast({
      type: "devices:updated",
      devices: this.store.listPublicDevices(),
      activeDeviceId: this.store.getActiveDeviceId(),
    })
  }

  setDeviceMac(deviceId: string, rawMac: string): void {
    const trimmed = rawMac.trim()
    if (trimmed && !normalizeMac(trimmed)) {
      this.toast(
        "error",
        "Invalid MAC address",
        "Use format AA:BB:CC:DD:EE:FF (or leave blank to clear)."
      )
      return
    }
    const { device, changed } = this.store.setDeviceMac(deviceId, trimmed || null)
    if (!device) return
    if (changed) {
      log.info("Updated TV MAC address", {
        deviceId,
        name: device.name,
        mac: device.mac ?? null,
      })
      this.broadcast({
        type: "devices:updated",
        devices: this.store.listPublicDevices(),
        activeDeviceId: this.store.getActiveDeviceId(),
      })
    }
  }

  private clearWakeTimer(deviceId: string): void {
    const timer = this.wakeTimers.get(deviceId)
    if (timer) {
      clearTimeout(timer)
      this.wakeTimers.delete(deviceId)
    }
  }

  private clearPowerWakeFallback(deviceId: string): void {
    const timer = this.powerWakeFallbackTimers.get(deviceId)
    if (timer) {
      clearTimeout(timer)
      this.powerWakeFallbackTimers.delete(deviceId)
    }
  }

  async wakeDevice(deviceId: string): Promise<void> {
    const device = this.store.getDevice(deviceId)
    if (!device) return

    const mac = device.mac ?? (await this.refreshDeviceMac(deviceId))
    if (!mac) {
      log.warn("Cannot send Wake-on-LAN — MAC address unknown", {
        deviceId,
        name: device.name,
        host: device.host,
      })
      this.toast(
        "warning",
        "TV MAC address unknown",
        "Turn the TV on once to auto-detect it, or set its MAC in TVs & Pairing."
      )
      if (device.cert?.cert && device.cert?.key) {
        void this.connectDevice(deviceId)
      }
      return
    }

    try {
      await sendWakeOnLan(mac, { host: device.host })
      this.toast("info", `Waking ${device.name}`, "Sent Wake-on-LAN packet — connecting…")
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to send Wake-on-LAN packet"
      log.error("Wake-on-LAN failed", { deviceId, host: device.host, mac, err })
      this.toast("error", "Wake-on-LAN failed", message)
      return
    }

    // Cancel any stale sleeping socket/backoff and open a fresh connection once the TV wakes
    if (device.cert?.cert && device.cert?.key) {
      const currentState = this.states.get(deviceId)
      if (currentState?.status !== "connected") {
        this.detachRemote(deviceId)
        this.updateState(deviceId, {
          status: "connecting",
          error: null,
        })
        this.clearWakeTimer(deviceId)
        const timer = setTimeout(() => {
          this.wakeTimers.delete(deviceId)
          if (this.store.getDevice(deviceId)) {
            void this.connectDevice(deviceId)
          }
        }, 1200)
        this.wakeTimers.set(deviceId, timer)
      }
    }
  }

  removeDevice(deviceId: string): void {
    this.disconnectDevice(deviceId, true)
    this.states.delete(deviceId)
    const removed = this.store.removeDevice(deviceId)
    if (!removed) return

    this.broadcast({
      type: "devices:updated",
      devices: this.store.listPublicDevices(),
      activeDeviceId: this.store.getActiveDeviceId(),
    })
    this.broadcast({
      type: "discovered:updated",
      discovered: this.annotateDiscovered(),
      discovering: this.discovering,
    })
    this.toast("info", "TV removed")
  }

  private detachRemote(deviceId: string): void {
    this.clearWakeTimer(deviceId)
    this.clearPowerWakeFallback(deviceId)
    const existing = this.remotes.get(deviceId)
    if (!existing) return
    existing.removeAllListeners()
    try {
      existing.stop()
    } catch {
      // Ignore socket destroy errors
    }
    this.remotes.delete(deviceId)
  }

  disconnectDevice(deviceId: string, silent = false): void {
    this.detachRemote(deviceId)
    if (!silent) {
      this.updateState(deviceId, {
        status: "disconnected",
        error: null,
      })
    }
  }

  async connectDevice(deviceId: string): Promise<void> {
    const device = this.store.getDevice(deviceId)
    if (!device) return

    if (!device.cert?.cert || !device.cert?.key) {
      await this.startPairing(deviceId)
      return
    }

    this.detachRemote(deviceId)
    log.info("Connecting to TV", {
      deviceId,
      name: device.name,
      host: device.host,
      remotePort: device.remotePort,
    })
    this.updateState(deviceId, {
      status: "connecting",
      error: null,
    })

    const remote = createAndroidRemote(device.host, {
      cert: device.cert,
      pairing_port: device.pairingPort,
      remote_port: device.remotePort,
      service_name: "Android TV Web Remote",
      manufacturer: "WebRemote",
      model: "AndroidTVWebRemote",
      debug: process.env.ATV_DEBUG === "1",
    })

    this.remotes.set(deviceId, remote)
    this.bindRemoteEvents(deviceId, remote, false)

    try {
      const ok = await remote.start()
      if (!ok && this.remotes.get(deviceId) === remote) {
        const current = this.states.get(deviceId)
        if (current?.status !== "unpaired" && current?.status !== "connected") {
          this.updateState(deviceId, {
            status: "error",
            error: `Could not reach ${device.host}:${device.remotePort}. Check that the TV is awake and on the same Wi-Fi network.`,
          })
        }
      }
    } catch (error) {
      if (this.remotes.get(deviceId) === remote) {
        const message =
          error instanceof Error ? error.message : "Failed to connect to TV"
        this.updateState(deviceId, { status: "error", error: message })
      }
    }
  }

  async startPairing(deviceId: string): Promise<void> {
    const device = this.store.getDevice(deviceId)
    if (!device) return

    this.detachRemote(deviceId)
    log.info("Starting TV pairing", {
      deviceId,
      name: device.name,
      host: device.host,
      pairingPort: device.pairingPort,
    })
    this.store.clearCertificate(deviceId)
    this.broadcast({
      type: "devices:updated",
      devices: this.store.listPublicDevices(),
      activeDeviceId: this.store.getActiveDeviceId(),
    })

    this.updateState(deviceId, {
      status: "pairing",
      powered: null,
      volume: null,
      currentApp: null,
      error: null,
    })

    const remote = createAndroidRemote(device.host, {
      pairing_port: device.pairingPort,
      remote_port: device.remotePort,
      service_name: "Android TV Web Remote",
      manufacturer: "WebRemote",
      model: "AndroidTVWebRemote",
      debug: process.env.ATV_DEBUG === "1",
    })

    this.remotes.set(deviceId, remote)
    this.bindRemoteEvents(deviceId, remote, true)

    try {
      const ok = await remote.start()
      if (!ok && this.remotes.get(deviceId) === remote) {
        const current = this.states.get(deviceId)
        if (current?.status !== "connected") {
          this.updateState(deviceId, {
            status: "error",
            error:
              current?.error ||
              `Pairing with ${device.name} (${device.host}) failed or timed out. Make sure the TV is awake and on the same network.`,
          })
        }
      }
    } catch (error) {
      if (this.remotes.get(deviceId) === remote) {
        const message =
          error instanceof Error ? error.message : "Pairing failed"
        this.updateState(deviceId, { status: "error", error: message })
      }
    }
  }

  submitPairingCode(deviceId: string, rawCode: string): void {
    const remote = this.remotes.get(deviceId)
    if (!remote) {
      this.toast("error", "No active pairing session", "Start pairing again.")
      return
    }

    const code = rawCode.trim().toUpperCase()
    if (!HEX_PIN_REGEX.test(code)) {
      this.updateState(deviceId, {
        error: "PIN must be 6 hexadecimal characters (0–9, A–F).",
      })
      return
    }

    this.updateState(deviceId, { status: "pairing", error: null })
    const accepted = remote.sendCode(code)
    if (!accepted) {
      this.detachRemote(deviceId)
      this.updateState(deviceId, {
        status: "error",
        error: "Invalid PIN code. Start pairing again and enter the code shown on your TV.",
      })
      this.toast("error", "Pairing PIN rejected", "Double-check the 6-character code on your TV.")
    }
  }

  cancelPairing(deviceId: string): void {
    this.detachRemote(deviceId)
    log.info("Cancelled TV pairing", { deviceId })
    this.updateState(deviceId, {
      status: "disconnected",
      error: null,
    })
  }

  private bindRemoteEvents(
    deviceId: string,
    remote: AndroidRemote,
    isPairingFlow: boolean
  ): void {
    remote.on("secret", () => {
      if (this.remotes.get(deviceId) !== remote) return
      this.updateState(deviceId, {
        status: "awaiting_pin",
        error: null,
      })
    })

    remote.on("ready", () => {
      if (this.remotes.get(deviceId) !== remote) return
      const device = this.store.getDevice(deviceId)
      log.info("TV connected and ready", {
        deviceId,
        name: device?.name,
        host: device?.host,
        isPairingFlow,
      })
      const cert = remote.getCertificate()
      if (cert?.cert && cert?.key) {
        this.store.saveCertificate(deviceId, cert)
      } else {
        this.store.markConnected(deviceId)
      }
      void this.refreshDeviceMac(deviceId)
      this.broadcast({
        type: "devices:updated",
        devices: this.store.listPublicDevices(),
        activeDeviceId: this.store.getActiveDeviceId(),
      })
      this.updateState(deviceId, {
        status: "connected",
        error: null,
      })
      if (isPairingFlow) {
        const device = this.store.getDevice(deviceId)
        this.toast("success", "TV paired", device ? `Connected to ${device.name}` : undefined)
      }
    })

    remote.on("powered", (powered) => {
      if (this.remotes.get(deviceId) !== remote) return
      if (powered) {
        this.clearPowerWakeFallback(deviceId)
      }
      this.updateState(deviceId, { powered })
    })

    remote.on("volume", (volume) => {
      if (this.remotes.get(deviceId) !== remote) return
      this.updateState(deviceId, { volume })
    })

    remote.on("current_app", (currentApp) => {
      if (this.remotes.get(deviceId) !== remote) return
      this.updateState(deviceId, { currentApp })
    })

    remote.on("disconnected", () => {
      if (this.remotes.get(deviceId) !== remote) return
      this.updateState(deviceId, {
        status: "connecting",
        error: null,
      })
    })

    remote.on("unpaired", () => {
      if (this.remotes.get(deviceId) !== remote) return
      log.warn("TV rejected saved certificate (unpaired)", { deviceId })
      this.detachRemote(deviceId)
      this.store.clearCertificate(deviceId)
      this.broadcast({
        type: "devices:updated",
        devices: this.store.listPublicDevices(),
        activeDeviceId: this.store.getActiveDeviceId(),
      })
      this.updateState(deviceId, {
        status: "unpaired",
        error: "TV rejected the saved certificate. Please pair again.",
      })
      this.toast("warning", "TV unpaired", "Re-pair with your TV to continue controlling it.")
    })

    remote.on("error", (err) => {
      if (this.remotes.get(deviceId) !== remote) return
      log.error("TV remote error", { deviceId, err })
      this.updateState(deviceId, {
        error: err.message,
      })
    })
  }

  private getConnectedRemote(deviceId: string): AndroidRemote | null {
    const state = this.states.get(deviceId)
    const remote = this.remotes.get(deviceId)
    if (remote && state?.status === "connected" && remote.isConnected()) {
      return remote
    }
    const device = this.store.getDevice(deviceId)
    if (device?.cert?.cert && device?.cert?.key && state?.status !== "connecting") {
      void this.connectDevice(deviceId)
    }
    return null
  }

  sendKey(deviceId: string, key: RemoteKeyName, action: KeyAction = "short"): void {
    const remote = this.getConnectedRemote(deviceId)
    if (!remote) {
      log.warn("Dropped sendKey — TV not connected", { deviceId, keyName: key, action })
      this.toast("warning", "TV not connected", "Connect or pair your TV first.")
      return
    }
    const keyCode = KEY_CODE_MAP[key]
    if (keyCode === undefined) return
    remote.sendKey(keyCode, DIRECTION_MAP[action])
  }

  sendPower(deviceId: string): void {
    const state = this.states.get(deviceId)
    const remote = this.remotes.get(deviceId)
    const device = this.store.getDevice(deviceId)
    const canWakeViaWol = Boolean(
      device?.cert?.cert && device?.cert?.key && state?.status !== "unpaired"
    )

    if (remote && state?.status === "connected" && remote.isConnected()) {
      const lastRxAt = remote.getLastRxAt()
      const rxSilentMs = lastRxAt > 0 ? Date.now() - lastRxAt : 0

      // If the TV is already off and hasn't sent a ping recently, the socket is likely half-open (deep sleep).
      if (state.powered === false && canWakeViaWol && rxSilentMs > 7_000) {
        log.info("TV appears in deep sleep on power press — using Wake-on-LAN", {
          deviceId,
          name: device?.name,
          host: device?.host,
          rxSilentMs,
        })
        void this.wakeDevice(deviceId)
        return
      }

      log.info("Sending power toggle", {
        deviceId,
        powered: state.powered,
        rxSilentMs,
      })
      remote.sendPower()

      // If waking from standby while socket is still open, fall back to WoL if the TV doesn't power on in 1.8s.
      if (state.powered === false && canWakeViaWol) {
        this.clearPowerWakeFallback(deviceId)
        const timer = setTimeout(() => {
          this.powerWakeFallbackTimers.delete(deviceId)
          const latest = this.states.get(deviceId)
          if (latest?.powered !== true) {
            log.info("No powered=true after standby power press — falling back to Wake-on-LAN", {
              deviceId,
            })
            void this.wakeDevice(deviceId)
          }
        }, 1_800)
        this.powerWakeFallbackTimers.set(deviceId, timer)
      }
      return
    }

    if (canWakeViaWol) {
      log.info("TV not connected on power press — attempting Wake-on-LAN", {
        deviceId,
        name: device?.name,
        host: device?.host,
        hasMac: Boolean(device?.mac),
      })
      void this.wakeDevice(deviceId)
      return
    }

    log.warn("Dropped sendPower — TV not connected", { deviceId })
    this.toast("warning", "TV not connected", "Connect or pair your TV first.")
  }

  sendText(deviceId: string, text: string, submit = false): void {
    const remote = this.getConnectedRemote(deviceId)
    if (!remote) {
      log.warn("Dropped sendText — TV not connected", {
        deviceId,
        len: text.length,
        submit,
      })
      this.toast("warning", "TV not connected", "Connect or pair your TV first.")
      return
    }
    log.info("Dispatching sendText", {
      deviceId,
      len: text.length,
      submit,
    })
    if (text.length > 0) {
      remote.sendText(text, submit)
    } else if (submit) {
      remote.sendKey(RemoteKeyCode.KEYCODE_ENTER, RemoteDirection.SHORT)
    }
  }

  sendAppLink(deviceId: string, link: string): void {
    const remote = this.getConnectedRemote(deviceId)
    if (!remote) {
      this.toast("warning", "TV not connected", "Connect or pair your TV first.")
      return
    }
    remote.sendAppLink(link)
  }

  addApp(name: string, link: string, packageName?: string): void {
    if (!name.trim() || !link.trim()) {
      this.toast("error", "Missing app details", "Provide both a name and package ID or deep link.")
      return
    }
    this.store.addApp(name, link, packageName)
    this.broadcast({
      type: "apps:updated",
      apps: this.store.listApps(),
    })
    this.toast("success", "App added", name.trim())
  }

  removeApp(appId: string): void {
    if (!this.store.removeApp(appId)) return
    this.broadcast({
      type: "apps:updated",
      apps: this.store.listApps(),
    })
  }

  resetApps(): void {
    this.store.resetDefaultApps()
    this.broadcast({
      type: "apps:updated",
      apps: this.store.listApps(),
    })
    this.toast("info", "Default apps restored")
  }

  stopAll(): void {
    for (const deviceId of Array.from(this.wakeTimers.keys())) {
      this.clearWakeTimer(deviceId)
    }
    for (const deviceId of Array.from(this.powerWakeFallbackTimers.keys())) {
      this.clearPowerWakeFallback(deviceId)
    }
    for (const deviceId of Array.from(this.remotes.keys())) {
      this.detachRemote(deviceId)
    }
  }
}
