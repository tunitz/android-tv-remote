import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Certificate } from "./atv-protocol"
import { createLogger } from "./logger"
import { normalizeMac } from "./wol"

const log = createLogger("store")

import {
  DEFAULT_APPS,
  type SavedDevicePublic,
  type TvAppShortcut,
} from "../lib/protocol"

export interface StoredDevice extends SavedDevicePublic {
  cert?: Certificate
}

interface StoreFileData {
  version: 1
  activeDeviceId: string | null
  devices: StoredDevice[]
  apps: TvAppShortcut[]
  customApps?: TvAppShortcut[]
}

const DEFAULT_DATA: StoreFileData = {
  version: 1,
  activeDeviceId: null,
  devices: [],
  apps: DEFAULT_APPS.map((a) => ({ ...a })),
}

export function toPublicDevice(device: StoredDevice): SavedDevicePublic {
  return {
    id: device.id,
    name: device.name,
    host: device.host,
    ...(device.mac ? { mac: device.mac } : {}),
    pairingPort: device.pairingPort,
    remotePort: device.remotePort,
    paired: Boolean(device.cert?.cert && device.cert?.key),
    createdAt: device.createdAt,
    lastConnectedAt: device.lastConnectedAt,
  }
}

export class DeviceStore {
  private readonly dataDir: string
  private readonly storePath: string
  private data: StoreFileData

  constructor(dataDir = process.env.DATA_DIR || "./data") {
    this.dataDir = resolve(dataDir)
    this.storePath = join(this.dataDir, "store.json")
    this.data = this.load()
  }

  private load(): StoreFileData {
    try {
      if (!existsSync(this.storePath)) {
        return structuredClone(DEFAULT_DATA)
      }
      const raw = readFileSync(this.storePath, "utf8")
      const parsed = JSON.parse(raw) as Partial<StoreFileData>
      const apps = Array.isArray(parsed.apps)
        ? parsed.apps
        : [
            ...(Array.isArray(parsed.customApps) ? parsed.customApps : []),
            ...DEFAULT_APPS.map((a) => ({ ...a })),
          ]
      return {
        version: 1,
        activeDeviceId:
          typeof parsed.activeDeviceId === "string" ? parsed.activeDeviceId : null,
        devices: Array.isArray(parsed.devices) ? parsed.devices : [],
        apps,
      }
    } catch (error) {
      log.error("Failed to read store.json, starting fresh", { err: error })
      return structuredClone(DEFAULT_DATA)
    }
  }

  private save(): void {
    if (!existsSync(this.dataDir)) {
      mkdirSync(this.dataDir, { recursive: true, mode: 0o700 })
    }
    const tmpPath = `${this.storePath}.tmp`
    writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    })
    renameSync(tmpPath, this.storePath)
  }

  getActiveDeviceId(): string | null {
    if (
      this.data.activeDeviceId &&
      this.data.devices.some((d) => d.id === this.data.activeDeviceId)
    ) {
      return this.data.activeDeviceId
    }
    return this.data.devices[0]?.id ?? null
  }

  setActiveDeviceId(deviceId: string | null): void {
    this.data.activeDeviceId = deviceId
    this.save()
  }

  listDevices(): StoredDevice[] {
    return this.data.devices
  }

  listPublicDevices(): SavedDevicePublic[] {
    return this.data.devices.map(toPublicDevice)
  }

  getDevice(deviceId: string): StoredDevice | undefined {
    return this.data.devices.find((d) => d.id === deviceId)
  }

  findByHost(host: string): StoredDevice | undefined {
    const normalized = host.trim().toLowerCase()
    return this.data.devices.find((d) => d.host.trim().toLowerCase() === normalized)
  }

  addDevice(input: {
    name: string
    host: string
    mac?: string
    pairingPort?: number
    remotePort?: number
  }): StoredDevice {
    const cleanHost = input.host.trim()
    const cleanName = input.name.trim() || cleanHost
    const normalizedMac = normalizeMac(input.mac)
    const existing = this.findByHost(cleanHost)
    if (existing) {
      existing.name = cleanName
      if (normalizedMac) existing.mac = normalizedMac
      if (input.pairingPort) existing.pairingPort = input.pairingPort
      if (input.remotePort) existing.remotePort = input.remotePort
      this.data.activeDeviceId = existing.id
      this.save()
      return existing
    }

    const device: StoredDevice = {
      id: randomUUID(),
      name: cleanName,
      host: cleanHost,
      ...(normalizedMac ? { mac: normalizedMac } : {}),
      pairingPort: input.pairingPort ?? 6467,
      remotePort: input.remotePort ?? 6466,
      paired: false,
      createdAt: new Date().toISOString(),
    }

    this.data.devices.push(device)
    this.data.activeDeviceId = device.id
    this.save()
    return device
  }

  renameDevice(deviceId: string, name: string): StoredDevice | undefined {
    const device = this.getDevice(deviceId)
    if (!device) return undefined
    const trimmed = name.trim()
    if (trimmed) {
      device.name = trimmed
      this.save()
    }
    return device
  }

  setDeviceMac(deviceId: string, rawMac: string | null): { device?: StoredDevice; changed: boolean } {
    const device = this.getDevice(deviceId)
    if (!device) return { changed: false }
    if (rawMac === null || rawMac.trim() === "") {
      if (!device.mac) return { device, changed: false }
      delete device.mac
      this.save()
      return { device, changed: true }
    }
    const normalized = normalizeMac(rawMac)
    if (!normalized) return { device, changed: false }
    if (device.mac === normalized) return { device, changed: false }
    device.mac = normalized
    this.save()
    return { device, changed: true }
  }

  removeDevice(deviceId: string): boolean {
    const index = this.data.devices.findIndex((d) => d.id === deviceId)
    if (index === -1) return false
    this.data.devices.splice(index, 1)
    if (this.data.activeDeviceId === deviceId) {
      this.data.activeDeviceId = this.data.devices[0]?.id ?? null
    }
    this.save()
    return true
  }

  saveCertificate(deviceId: string, cert: Certificate): StoredDevice | undefined {
    const device = this.getDevice(deviceId)
    if (!device) return undefined
    device.cert = { cert: cert.cert, key: cert.key }
    device.paired = Boolean(cert.cert && cert.key)
    device.lastConnectedAt = new Date().toISOString()
    this.save()
    return device
  }

  clearCertificate(deviceId: string): StoredDevice | undefined {
    const device = this.getDevice(deviceId)
    if (!device) return undefined
    delete device.cert
    device.paired = false
    this.save()
    return device
  }

  markConnected(deviceId: string): void {
    const device = this.getDevice(deviceId)
    if (!device) return
    device.lastConnectedAt = new Date().toISOString()
    this.save()
  }

  listApps(): TvAppShortcut[] {
    return this.data.apps
  }

  addApp(name: string, link: string, packageName?: string): TvAppShortcut {
    const trimmedLink = link.trim()
    const isUri = trimmedLink.includes("://")
    const formattedLink = isUri ? trimmedLink : `market://launch?id=${trimmedLink}`
    const inferredPkg = packageName?.trim() || (!isUri ? trimmedLink : undefined)

    const app: TvAppShortcut = {
      id: randomUUID(),
      name: name.trim(),
      link: formattedLink,
      packageName: inferredPkg,
      builtin: false,
    }
    this.data.apps.unshift(app)
    this.save()
    return app
  }

  removeApp(appId: string): boolean {
    const index = this.data.apps.findIndex((a) => a.id === appId)
    if (index === -1) return false
    this.data.apps.splice(index, 1)
    this.save()
    return true
  }

  resetDefaultApps(): TvAppShortcut[] {
    const existingIds = new Set(this.data.apps.map((a) => a.id))
    const missingDefaults = DEFAULT_APPS.filter((a) => !existingIds.has(a.id)).map((a) => ({
      ...a,
    }))
    this.data.apps = [...this.data.apps, ...missingDefaults]
    this.save()
    return this.data.apps
  }
}
