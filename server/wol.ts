import dgram from "node:dgram"
import { lookup } from "node:dns/promises"
import { readFileSync } from "node:fs"
import { networkInterfaces } from "node:os"

import { createLogger } from "./logger"

const log = createLogger("wol")

const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/
const MAC_CLEAN_REGEX = /^[0-9A-F]{12}$/
const ZERO_MAC = "00:00:00:00:00:00"
const BROADCAST_MAC = "FF:FF:FF:FF:FF:FF"

export function normalizeMac(raw?: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const hex = trimmed.replace(/[:-]/g, "").toUpperCase()
  if (!MAC_CLEAN_REGEX.test(hex)) return null
  const formatted = hex.match(/.{2}/g)!.join(":")
  if (formatted === ZERO_MAC || formatted === BROADCAST_MAC) return null
  return formatted
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map((part) => Number.parseInt(part, 10))
  return (
    (((parts[0] ?? 0) << 24) |
      ((parts[1] ?? 0) << 16) |
      ((parts[2] ?? 0) << 8) |
      (parts[3] ?? 0)) >>>
    0
  )
}

function intToIpv4(num: number): string {
  return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join(".")
}

async function resolveIpv4(host: string): Promise<string | null> {
  const trimmed = host.trim()
  if (!trimmed) return null
  if (IPV4_REGEX.test(trimmed)) return trimmed
  try {
    const result = await lookup(trimmed, { family: 4 })
    return IPV4_REGEX.test(result.address) ? result.address : null
  } catch {
    return null
  }
}

/**
 * Reads the Linux host ARP table (/proc/net/arp) to find the MAC address for a host.
 * Works inside containers running with `network_mode: host`.
 */
export async function lookupMacFromArp(host: string): Promise<string | null> {
  const ip = await resolveIpv4(host)
  if (!ip) return null

  let content: string
  try {
    content = readFileSync("/proc/net/arp", "utf8")
  } catch {
    return null
  }

  let fallbackMac: string | null = null
  const lines = content.split(/\r?\n/).slice(1)
  for (const line of lines) {
    const cols = line.trim().split(/\s+/)
    if (cols.length < 4) continue
    const [entryIp, , flags, hwAddr] = cols
    if (entryIp !== ip) continue
    const mac = normalizeMac(hwAddr)
    if (!mac) continue
    // Prefer complete ARP entries (flags 0x2 / non-zero), fall back to stale/incomplete if non-zero MAC
    if (flags !== "0x0") {
      return mac
    }
    fallbackMac = mac
  }

  return fallbackMac
}

function buildMagicPacket(mac: string): Buffer {
  const octets = mac.split(":").map((part) => Number.parseInt(part, 16))
  const macBytes = Buffer.from(octets)
  const header = Buffer.alloc(6, 0xff)
  return Buffer.concat([header, ...Array.from({ length: 16 }, () => macBytes)])
}

function collectTargets(targetIp: string | null): Array<{ address: string; port: number }> {
  const broadcastAddrs = new Set<string>()
  const preferredBroadcasts = new Set<string>()
  const targetInt = targetIp ? ipv4ToInt(targetIp) : null

  const nets = networkInterfaces()
  for (const entries of Object.values(nets)) {
    if (!entries) continue
    for (const info of entries) {
      if (info.family !== "IPv4" || info.internal || !info.netmask) continue
      const ipInt = ipv4ToInt(info.address)
      const maskInt = ipv4ToInt(info.netmask)
      const broadcastInt = (ipInt | (~maskInt & 0xffffffff)) >>> 0
      const broadcast = intToIpv4(broadcastInt)

      if (targetInt !== null && (ipInt & maskInt) === (targetInt & maskInt)) {
        preferredBroadcasts.add(broadcast)
      } else {
        broadcastAddrs.add(broadcast)
      }
    }
  }

  const targets: Array<{ address: string; port: number }> = []
  const seen = new Set<string>()
  const addTarget = (address: string, port: number) => {
    const key = `${address}:${port}`
    if (seen.has(key)) return
    seen.add(key)
    targets.push({ address, port })
  }

  // Prioritize the matching subnet broadcast, then unicast IP (helps when ARP is warm), then global broadcast
  for (const addr of preferredBroadcasts) {
    addTarget(addr, 9)
    addTarget(addr, 7)
  }
  if (targetIp) {
    addTarget(targetIp, 9)
  }
  addTarget("255.255.255.255", 9)

  // If no interface matched the target subnet, broadcast on all non-internal interfaces
  if (preferredBroadcasts.size === 0) {
    for (const addr of broadcastAddrs) {
      addTarget(addr, 9)
    }
  }

  return targets
}

function sendPacketBurst(
  packet: Buffer,
  targets: Array<{ address: string; port: number }>
): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4")
    const succeeded: string[] = []
    let closed = false

    const finish = (err?: Error) => {
      if (closed) return
      closed = true
      try {
        socket.close()
      } catch {
        // Ignore close errors
      }
      if (err) reject(err)
      else resolve(succeeded)
    }

    socket.once("error", (err) => finish(err))

    socket.bind(() => {
      try {
        socket.setBroadcast(true)
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)))
        return
      }

      let pending = targets.length
      if (pending === 0) {
        finish()
        return
      }

      for (const target of targets) {
        socket.send(packet, target.port, target.address, (err) => {
          if (!err) {
            succeeded.push(`${target.address}:${target.port}`)
          } else {
            log.debug("WoL target send failed", {
              target: `${target.address}:${target.port}`,
              err: err.message,
            })
          }
          pending -= 1
          if (pending === 0) {
            finish()
          }
        })
      }
    })
  })
}

export async function sendWakeOnLan(
  rawMac: string,
  options: { host?: string } = {}
): Promise<{ mac: string; targets: string[] }> {
  const mac = normalizeMac(rawMac)
  if (!mac) {
    throw new Error(`Invalid MAC address: ${rawMac}`)
  }

  const targetIp = options.host ? await resolveIpv4(options.host) : null
  const targets = collectTargets(targetIp)
  const packet = buildMagicPacket(mac)

  // Send two bursts 250ms apart to guard against UDP broadcast loss over Wi-Fi
  const sentFirst = await sendPacketBurst(packet, targets)
  await new Promise((resolve) => setTimeout(resolve, 250))
  const sentSecond = await sendPacketBurst(packet, targets)

  const delivered = Array.from(new Set([...sentFirst, ...sentSecond]))
  if (delivered.length === 0) {
    throw new Error("Failed to transmit Wake-on-LAN packet on any network interface")
  }

  log.info("Sent Wake-on-LAN magic packet", { mac, host: options.host, targets: delivered })
  return { mac, targets: delivered }
}
