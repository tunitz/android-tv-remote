import { createServer } from "node:http"
import { networkInterfaces } from "node:os"
import next from "next"
import { WebSocket, WebSocketServer } from "ws"

import type { ClientWsMessage, ServerWsMessage } from "./lib/protocol"
import { createLogger, getLogLevel, getRecentLogs, type LogLevel } from "./server/logger"
import { TvManager } from "./server/tv-manager"

const log = createLogger("server")

const dev = process.env.NODE_ENV !== "production"
const hostname = process.env.HOSTNAME || "0.0.0.0"
const port = Number.parseInt(process.env.PORT || "3000", 10)

function getLanUrls(listenPort: number): string[] {
  const urls: string[] = []
  const nets = networkInterfaces()
  for (const entries of Object.values(nets)) {
    if (!entries) continue
    for (const info of entries) {
      if (info.family === "IPv4" && !info.internal) {
        urls.push(`http://${info.address}:${listenPort}`)
      }
    }
  }
  return urls
}

async function main() {
  const app = next({ dev, hostname, port })
  const handle = app.getRequestHandler()

  await app.prepare()

  const tvManager = new TvManager()
  const wss = new WebSocketServer({ noServer: true })

  const broadcast = (message: ServerWsMessage) => {
    const payload = JSON.stringify(message)
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload)
      }
    }
  }

  tvManager.on("message", broadcast)

  wss.on("connection", (ws, req) => {
    const remoteAddr = req.socket.remoteAddress || "unknown"
    log.info("WebSocket client connected", { remoteAddr, clients: wss.clients.size })
    ws.send(JSON.stringify(tvManager.getSnapshot()))

    ws.on("close", (code) => {
      log.info("WebSocket client disconnected", {
        remoteAddr,
        code,
        clients: wss.clients.size,
      })
    })

    ws.on("message", (raw) => {
      let msg: ClientWsMessage
      try {
        msg = JSON.parse(raw.toString("utf8")) as ClientWsMessage
      } catch {
        log.warn("Ignored malformed WebSocket payload", { remoteAddr })
        return
      }

      if (msg.type === "remote:text") {
        log.debug("WS command", {
          type: msg.type,
          deviceId: msg.deviceId,
          textLen: msg.text.length,
          submit: Boolean(msg.submit),
        })
      } else if (msg.type === "pair:submit") {
        log.info("WS command", { type: msg.type, deviceId: msg.deviceId })
      } else if (msg.type === "remote:key") {
        log.debug("WS command", {
          type: msg.type,
          deviceId: msg.deviceId,
          keyName: msg.key,
          action: msg.action ?? "short",
        })
      } else if (msg.type !== "sync") {
        log.info("WS command", {
          type: msg.type,
          ...("deviceId" in msg ? { deviceId: msg.deviceId } : {}),
        })
      }

      switch (msg.type) {
        case "sync":
          ws.send(JSON.stringify(tvManager.getSnapshot()))
          break
        case "discover":
          void tvManager.scanNetwork()
          break
        case "device:add":
          tvManager.addDevice({
            name: msg.name,
            host: msg.host,
            mac: msg.mac,
            pairingPort: msg.pairingPort,
            remotePort: msg.remotePort,
            autoPair: msg.autoPair,
          })
          break
        case "device:select":
          tvManager.selectDevice(msg.deviceId)
          break
        case "device:rename":
          tvManager.renameDevice(msg.deviceId, msg.name)
          break
        case "device:set-mac":
          tvManager.setDeviceMac(msg.deviceId, msg.mac)
          break
        case "device:wake":
          void tvManager.wakeDevice(msg.deviceId)
          break
        case "device:remove":
          tvManager.removeDevice(msg.deviceId)
          break
        case "device:connect":
          void tvManager.connectDevice(msg.deviceId)
          break
        case "device:disconnect":
          tvManager.disconnectDevice(msg.deviceId)
          break
        case "pair:start":
          void tvManager.startPairing(msg.deviceId)
          break
        case "pair:submit":
          tvManager.submitPairingCode(msg.deviceId, msg.code)
          break
        case "pair:cancel":
          tvManager.cancelPairing(msg.deviceId)
          break
        case "remote:key":
          tvManager.sendKey(msg.deviceId, msg.key, msg.action ?? "short")
          break
        case "remote:power":
          tvManager.sendPower(msg.deviceId)
          break
        case "remote:text":
          tvManager.sendText(msg.deviceId, msg.text, Boolean(msg.submit))
          break
        case "remote:app":
          tvManager.sendAppLink(msg.deviceId, msg.link)
          break
        case "apps:add":
          tvManager.addApp(msg.name, msg.link, msg.packageName)
          break
        case "apps:remove":
          tvManager.removeApp(msg.appId)
          break
        case "apps:reset":
          tvManager.resetApps()
          break
      }
    })
  })

  const server = createServer((req, res) => {
    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`)

    if (parsedUrl.pathname === "/api/health") {
      const snapshot = tvManager.getSnapshot()
      const states = snapshot.type === "snapshot" ? Object.values(snapshot.states) : []
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(
        JSON.stringify({
          status: "ok",
          uptime: Math.floor(process.uptime()),
          logLevel: getLogLevel(),
          wsClients: wss.clients.size,
          devices: tvManager.store.listDevices().length,
          connectedDevices: states.filter((s) => s.status === "connected").length,
          activeDeviceId: tvManager.store.getActiveDeviceId(),
        })
      )
      return
    }

    if (parsedUrl.pathname === "/api/logs") {
      const limitParam = Number.parseInt(parsedUrl.searchParams.get("limit") || "200", 10)
      const levelParam = parsedUrl.searchParams.get("level")?.toLowerCase()
      const level: LogLevel | undefined =
        levelParam === "debug" ||
        levelParam === "info" ||
        levelParam === "warn" ||
        levelParam === "error"
          ? levelParam
          : undefined
      const scope = parsedUrl.searchParams.get("scope") || undefined
      const entries = getRecentLogs({
        limit: Number.isFinite(limitParam) ? limitParam : 200,
        level,
        scope,
      })
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      res.end(
        JSON.stringify({
          logLevel: getLogLevel(),
          count: entries.length,
          entries,
        })
      )
      return
    }

    void handle(req, res)
  })

  const nextUpgradeHandler = app.getUpgradeHandler()

  server.on("upgrade", (req, socket, head) => {
    const pathname = (req.url || "").split("?")[0]
    if (pathname === "/ws") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req)
      })
      return
    }
    void nextUpgradeHandler(req, socket, head)
  })

  const shutdown = () => {
    log.info("Shutting down server")
    tvManager.stopAll()
    wss.close()
    server.close(() => process.exit(0))
  }

  process.on("SIGINT", shutdown)
  process.on("SIGTERM", shutdown)

  server.listen(port, hostname, () => {
    const lanUrls = getLanUrls(port)
    log.info("Server listening", {
      mode: dev ? "dev" : "prod",
      host: hostname,
      port,
      logLevel: getLogLevel(),
      local: `http://localhost:${port}`,
      network: lanUrls,
    })
    void tvManager.init()
  })
}

main().catch((err) => {
  log.error("Failed to start server", { err })
  process.exit(1)
})
