import { Bonjour, type Service } from "bonjour-service"

import type { DiscoveredDevice } from "../lib/protocol"
import { createLogger } from "./logger"

const log = createLogger("discovery")

const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/

function pickIpv4(service: Service): string | null {
  const candidates: string[] = []
  if (Array.isArray(service.addresses)) {
    candidates.push(...service.addresses)
  }
  if (service.referer?.address) {
    candidates.push(service.referer.address)
  }
  const ipv4 = candidates.find((addr) => IPV4_REGEX.test(addr) && !addr.startsWith("127."))
  if (ipv4) return ipv4
  if (service.host) return service.host.replace(/\.$/, "")
  return null
}

function normalizeTxt(txt: unknown): Record<string, string> | undefined {
  if (!txt || typeof txt !== "object") return undefined
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(txt as Record<string, unknown>)) {
    if (typeof value === "string") {
      out[key] = value
    } else if (Buffer.isBuffer(value)) {
      out[key] = value.toString("utf8")
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export async function discoverAndroidTvs(timeoutMs = 3500): Promise<DiscoveredDevice[]> {
  return new Promise((resolve) => {
    const found = new Map<string, DiscoveredDevice>()
    let bonjour: Bonjour | null = null
    let finished = false

    const finish = () => {
      if (finished) return
      finished = true
      try {
        bonjour?.destroy()
      } catch {
        // Ignore cleanup errors on shutdown
      }
      resolve(Array.from(found.values()))
    }

    try {
      bonjour = new Bonjour(undefined, (err: unknown) => {
        log.warn("mDNS warning", { err })
      })

      const browser = bonjour.find({ type: "androidtvremote2", protocol: "tcp" })

      browser.on("up", (service: Service) => {
        const host = pickIpv4(service)
        if (!host) return
        const name = (service.name || host).trim()
        found.set(host, {
          name,
          host,
          port: service.port || 6466,
          txt: normalizeTxt(service.txt),
        })
      })

      setTimeout(() => {
        try {
          browser.stop()
        } catch {
          // Ignore stop errors
        }
        finish()
      }, timeoutMs)
    } catch (error) {
      log.warn("Failed to start mDNS scan", { err: error })
      finish()
    }
  })
}
