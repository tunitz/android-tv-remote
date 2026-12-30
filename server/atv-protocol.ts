import { createHash, randomBytes } from "node:crypto"
import { EventEmitter } from "node:events"
import os from "node:os"
import { dirname, join } from "node:path"
import tls, { type TLSSocket } from "node:tls"
import { fileURLToPath } from "node:url"
import forge from "node-forge"
import protobuf from "protobufjs"
import { createLogger } from "./logger"

export interface Certificate {
  key: string
  cert: string
}

export interface VolumeState {
  level: number
  maximum: number
  muted: boolean
}

export interface AndroidRemoteOptions {
  cert?: Partial<Certificate>
  pairing_port?: number
  remote_port?: number
  service_name?: string
  manufacturer?: string
  model?: string
  debug?: boolean
}

export interface AndroidRemoteEvents {
  secret: []
  ready: []
  disconnected: []
  powered: [boolean]
  volume: [VolumeState]
  current_app: [string]
  unpaired: []
  error: [Error]
}

export interface AndroidRemote extends EventEmitter {
  start(): Promise<boolean>
  sendCode(code: string): boolean
  sendPower(): void
  sendKey(keyCode: number, direction?: number): void
  sendAppLink(link: string): void
  sendText(text: string, submit?: boolean): void
  getCertificate(): Certificate
  isConnected(): boolean
  getLastRxAt(): number
  stop(): void
  on<K extends keyof AndroidRemoteEvents>(
    event: K,
    listener: (...args: AndroidRemoteEvents[K]) => void
  ): this
  once<K extends keyof AndroidRemoteEvents>(
    event: K,
    listener: (...args: AndroidRemoteEvents[K]) => void
  ): this
  off<K extends keyof AndroidRemoteEvents>(
    event: K,
    listener: (...args: AndroidRemoteEvents[K]) => void
  ): this
  emit<K extends keyof AndroidRemoteEvents>(
    event: K,
    ...args: AndroidRemoteEvents[K]
  ): boolean
}

const currentDir = dirname(fileURLToPath(import.meta.url))
const pairingRoot = protobuf.loadSync(join(currentDir, "proto", "pairingmessage.proto"))
const PairingMessage = pairingRoot.lookupType("pairing.PairingMessage")
const RoleType = pairingRoot.lookupEnum("RoleType").values
const EncodingType = pairingRoot.lookupEnum("pairing.PairingEncoding.EncodingType").values
const PairingStatus = pairingRoot.lookupEnum("pairing.PairingMessage.Status").values

const remoteRoot = protobuf.loadSync(join(currentDir, "proto", "remotemessage.proto"))
const RemoteMessage = remoteRoot.lookupType("remote.RemoteMessage")
export const RemoteKeyCode = remoteRoot.lookupEnum("remote.RemoteKeyCode").values as Record<
  string,
  number
>
export const RemoteDirection = remoteRoot.lookupEnum("remote.RemoteDirection").values as Record<
  string,
  number
>

const Feature = {
  PING: 1 << 0,
  KEY: 1 << 1,
  IME: 1 << 2,
  VOICE: 1 << 3,
  POWER: 1 << 5,
  VOLUME: 1 << 6,
  APP_LINK: 1 << 9,
} as const

// Feature flags supported by our client (Ping | Key | IME | Power | Volume | AppLink = 615)
const CLIENT_FEATURES =
  Feature.PING |
  Feature.KEY |
  Feature.IME |
  Feature.POWER |
  Feature.VOLUME |
  Feature.APP_LINK

const RETRYABLE_CONNECT_CODES = new Set([
  "EHOSTUNREACH",
  "EHOSTDOWN",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ECONNRESET",
])

const CHAR_KEYCODE_MAP: Record<string, number> = {
  a: RemoteKeyCode.KEYCODE_A,
  b: RemoteKeyCode.KEYCODE_B,
  c: RemoteKeyCode.KEYCODE_C,
  d: RemoteKeyCode.KEYCODE_D,
  e: RemoteKeyCode.KEYCODE_E,
  f: RemoteKeyCode.KEYCODE_F,
  g: RemoteKeyCode.KEYCODE_G,
  h: RemoteKeyCode.KEYCODE_H,
  i: RemoteKeyCode.KEYCODE_I,
  j: RemoteKeyCode.KEYCODE_J,
  k: RemoteKeyCode.KEYCODE_K,
  l: RemoteKeyCode.KEYCODE_L,
  m: RemoteKeyCode.KEYCODE_M,
  n: RemoteKeyCode.KEYCODE_N,
  o: RemoteKeyCode.KEYCODE_O,
  p: RemoteKeyCode.KEYCODE_P,
  q: RemoteKeyCode.KEYCODE_Q,
  r: RemoteKeyCode.KEYCODE_R,
  s: RemoteKeyCode.KEYCODE_S,
  t: RemoteKeyCode.KEYCODE_T,
  u: RemoteKeyCode.KEYCODE_U,
  v: RemoteKeyCode.KEYCODE_V,
  w: RemoteKeyCode.KEYCODE_W,
  x: RemoteKeyCode.KEYCODE_X,
  y: RemoteKeyCode.KEYCODE_Y,
  z: RemoteKeyCode.KEYCODE_Z,
  "0": RemoteKeyCode.KEYCODE_0,
  "1": RemoteKeyCode.KEYCODE_1,
  "2": RemoteKeyCode.KEYCODE_2,
  "3": RemoteKeyCode.KEYCODE_3,
  "4": RemoteKeyCode.KEYCODE_4,
  "5": RemoteKeyCode.KEYCODE_5,
  "6": RemoteKeyCode.KEYCODE_6,
  "7": RemoteKeyCode.KEYCODE_7,
  "8": RemoteKeyCode.KEYCODE_8,
  "9": RemoteKeyCode.KEYCODE_9,
  " ": RemoteKeyCode.KEYCODE_SPACE,
  "-": RemoteKeyCode.KEYCODE_MINUS,
  ".": RemoteKeyCode.KEYCODE_PERIOD,
  ",": RemoteKeyCode.KEYCODE_COMMA,
  "/": RemoteKeyCode.KEYCODE_SLASH,
  "\\": RemoteKeyCode.KEYCODE_BACKSLASH,
  ";": RemoteKeyCode.KEYCODE_SEMICOLON,
  "'": RemoteKeyCode.KEYCODE_APOSTROPHE,
  "=": RemoteKeyCode.KEYCODE_EQUALS,
  "[": RemoteKeyCode.KEYCODE_LEFT_BRACKET,
  "]": RemoteKeyCode.KEYCODE_RIGHT_BRACKET,
  "`": RemoteKeyCode.KEYCODE_GRAVE,
  "@": RemoteKeyCode.KEYCODE_AT,
  "+": RemoteKeyCode.KEYCODE_PLUS,
  "#": RemoteKeyCode.KEYCODE_POUND,
  "*": RemoteKeyCode.KEYCODE_STAR,
  "\t": RemoteKeyCode.KEYCODE_TAB,
  "\n": RemoteKeyCode.KEYCODE_ENTER,
}

const KEYCODE_TYPING_INTERVAL_MS = 45

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Extracts all complete Base-128 varint-length-delimited protobuf payloads from a TCP stream buffer.
 * Handles split TCP packets, coalesced multi-frame packets, and payloads >= 128 bytes.
 */
function extractVarintFrames(buffer: Buffer): { frames: Buffer[]; remainder: Buffer } {
  const frames: Buffer[] = []
  let cursor = 0

  while (cursor < buffer.length) {
    let shift = 0
    let length = 0
    let pos = cursor
    let varintComplete = false

    while (pos < buffer.length) {
      const byte = buffer[pos++]
      length |= (byte & 0x7f) << shift
      if ((byte & 0x80) === 0) {
        varintComplete = true
        break
      }
      shift += 7
      if (shift > 35) {
        // Malformed varint — drop corrupted buffer
        return { frames, remainder: Buffer.alloc(0) }
      }
    }

    if (!varintComplete) break
    if (buffer.length < pos + length) break

    frames.push(buffer.subarray(pos, pos + length))
    cursor = pos + length
  }

  return {
    frames,
    remainder: cursor > 0 ? Buffer.from(buffer.subarray(cursor)) : buffer,
  }
}

function generateCertificate(serviceName: string): Certificate {
  const keys = forge.pki.rsa.generateKeyPair(2048)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = "01" + randomBytes(19).toString("hex")
  cert.validity.notBefore = new Date()
  const notAfter = new Date()
  notAfter.setUTCFullYear(2099)
  cert.validity.notAfter = notAfter
  cert.setSubject([
    { name: "commonName", value: serviceName },
    { name: "countryName", value: "US" },
    { shortName: "ST", value: "CA" },
    { name: "localityName", value: "Local" },
    { name: "organizationName", value: "AndroidTVWebRemote" },
    { shortName: "OU", value: "Remote" },
  ])
  cert.sign(keys.privateKey, forge.md.sha256.create())
  return {
    cert: forge.pki.certificateToPem(cert),
    key: forge.pki.privateKeyToPem(keys.privateKey),
  }
}

function encodePairing(payload: Record<string, unknown>): Uint8Array {
  const errMsg = PairingMessage.verify(payload)
  if (errMsg) throw new Error(errMsg)
  return PairingMessage.encodeDelimited(PairingMessage.create(payload)).finish()
}

function encodeRemote(payload: Record<string, unknown>): Uint8Array {
  const errMsg = RemoteMessage.verify(payload)
  if (errMsg) throw new Error(errMsg)
  return RemoteMessage.encodeDelimited(RemoteMessage.create(payload)).finish()
}

function exponentHexToBuffer(exponent: string): Buffer {
  const clean = exponent.replace(/^0x/i, "")
  const padded = clean.length % 2 === 1 ? `0${clean}` : clean
  return Buffer.from(padded, "hex")
}

interface PairingSession extends EventEmitter {
  start(): Promise<boolean>
  sendCode(code: string): boolean
  stop(): void
}

function createPairingSession(
  host: string,
  port: number,
  certs: Certificate,
  serviceName: string,
  clientName: string,
  debug: boolean
): PairingSession {
  const emitter = new EventEmitter()
  let client: TLSSocket | undefined
  let rxBuffer: Buffer = Buffer.alloc(0)
  let stopped = false

  const log = createLogger(`atv:pair:${host}`, { forceDebug: debug })

  const sendCode = (code: string): boolean => {
    if (!client || client.destroyed) return false
    const clean = code.trim().toUpperCase()
    if (!/^[0-9A-F]{6}$/.test(clean)) return false

    const clientCert = client.getCertificate() as { modulus?: string; exponent?: string } | null
    const serverCert = client.getPeerCertificate() as { modulus?: string; exponent?: string } | null
    if (!clientCert?.modulus || !clientCert?.exponent || !serverCert?.modulus || !serverCert?.exponent) {
      return false
    }

    const sha256 = createHash("sha256")
    sha256.update(Buffer.from(clientCert.modulus, "hex"))
    sha256.update(exponentHexToBuffer(clientCert.exponent))
    sha256.update(Buffer.from(serverCert.modulus, "hex"))
    sha256.update(exponentHexToBuffer(serverCert.exponent))
    sha256.update(Buffer.from(clean.slice(2), "hex"))

    const digest = sha256.digest()
    const expectedFirstByte = Number.parseInt(clean.slice(0, 2), 16)
    if (digest[0] !== expectedFirstByte) {
      log.warn("PIN checksum mismatch")
      client.destroy(new Error("Bad Code"))
      return false
    }

    client.write(
      encodePairing({
        pairingSecret: { secret: digest },
        status: PairingStatus.STATUS_OK,
        protocolVersion: 2,
      })
    )
    return true
  }

  const connectOnce = (): Promise<boolean> =>
    new Promise((resolve, reject) => {
      rxBuffer = Buffer.alloc(0)
      let sockError: NodeJS.ErrnoException | null = null
      let secure = false
      let pairedSuccess = false

      client = tls.connect({
        key: certs.key,
        cert: certs.cert,
        port,
        host,
        family: 4,
        rejectUnauthorized: false,
      } as tls.ConnectionOptions)

      client.on("secureConnect", () => {
        secure = true
        log.info("TLS connected, sending pairingRequest")
        client?.write(
          encodePairing({
            pairingRequest: { serviceName, clientName },
            status: PairingStatus.STATUS_OK,
            protocolVersion: 2,
          })
        )
      })

      client.on("data", (chunk: Buffer) => {
        rxBuffer = Buffer.concat([rxBuffer, Buffer.from(chunk)])
        const { frames, remainder } = extractVarintFrames(rxBuffer)
        rxBuffer = remainder

        for (const frame of frames) {
          let message: protobuf.Message<Record<string, unknown>>
          try {
            message = PairingMessage.decode(frame) as protobuf.Message<Record<string, unknown>>
          } catch (err) {
            log.warn("Failed to decode pairing frame", { err })
            continue
          }

          const obj = message.toJSON() as Record<string, unknown>
          log.debug("RX pairing frame", { keys: Object.keys(obj) })

          const msgStatus = (message as unknown as { status?: number }).status
          if (msgStatus !== PairingStatus.STATUS_OK) {
            client?.destroy(new Error(`Pairing status error: ${String(msgStatus)}`))
            return
          }

          if (obj.pairingRequestAck) {
            client?.write(
              encodePairing({
                pairingOption: {
                  preferredRole: RoleType.ROLE_TYPE_INPUT,
                  inputEncodings: [
                    {
                      type: EncodingType.ENCODING_TYPE_HEXADECIMAL,
                      symbolLength: 6,
                    },
                  ],
                },
                status: PairingStatus.STATUS_OK,
                protocolVersion: 2,
              })
            )
          } else if (obj.pairingOption) {
            client?.write(
              encodePairing({
                pairingConfiguration: {
                  clientRole: RoleType.ROLE_TYPE_INPUT,
                  encoding: {
                    type: EncodingType.ENCODING_TYPE_HEXADECIMAL,
                    symbolLength: 6,
                  },
                },
                status: PairingStatus.STATUS_OK,
                protocolVersion: 2,
              })
            )
          } else if (obj.pairingConfigurationAck) {
            emitter.emit("secret")
          } else if (obj.pairingSecretAck) {
            pairedSuccess = true
            log.info("Pairing complete")
            client?.destroy()
          }
        }
      })

      client.on("error", (err: NodeJS.ErrnoException) => {
        sockError = err
        log.warn("Pairing socket error", { err })
      })

      client.on("close", (hasError: boolean) => {
        if (pairedSuccess || (!hasError && !stopped)) {
          resolve(pairedSuccess)
          return
        }
        const err = new Error(sockError?.message || "Pairing connection closed with error") as NodeJS.ErrnoException & {
          retryable?: boolean
        }
        err.code = sockError?.code
        err.retryable =
          !stopped &&
          !secure &&
          sockError?.code !== undefined &&
          RETRYABLE_CONNECT_CODES.has(sockError.code)
        reject(err)
      })
    })

  const start = async (): Promise<boolean> => {
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        return await connectOnce()
      } catch (error) {
        const err = error as { retryable?: boolean; code?: string }
        if (!err.retryable || attempt >= 4 || stopped) throw error
        log.warn("Retrying pairing connect", { code: err.code, attempt })
        await wait(1000)
      }
    }
    return false
  }

  const stop = () => {
    stopped = true
    client?.destroy()
  }

  return Object.assign(emitter, { start, sendCode, stop })
}

interface RemoteSession extends EventEmitter {
  start(): Promise<boolean>
  sendPower(): void
  sendKey(keyCode: number, direction?: number): void
  sendAppLink(link: string): void
  sendText(text: string, submit?: boolean): void
  isConnected(): boolean
  getLastRxAt(): number
  stop(): void
}

function createRemoteSession(
  host: string,
  port: number,
  certs: Certificate,
  deviceMeta: { model: string; vendor: string },
  debug: boolean
): RemoteSession {
  const emitter = new EventEmitter()
  let client: TLSSocket | undefined
  let rxBuffer: Buffer = Buffer.alloc(0)
  let imeCounter = 0
  let fieldCounter = 0
  let hasImeCounter = false
  let hasFieldCounter = false
  let hasTextField = false
  let textFieldValue = ""
  let textFieldStart = 0
  let textFieldEnd = 0
  let currentAppPackage = ""
  let stopped = false
  let ready = false
  let activeFeatures = CLIENT_FEATURES
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let rxWatchdogTimer: ReturnType<typeof setInterval> | null = null
  let keycodeQueue: Promise<void> = Promise.resolve()
  let lastRxAt = 0
  let lastTxAt = 0
  let reconnectAttempts = 0

  const log = createLogger(`atv:remote:${host}`, { forceDebug: debug })

  const sanitizeRxForLog = (obj: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(obj)) {
      if (key === "remoteImeKeyInject" && val && typeof val === "object") {
        const ime = val as {
          appInfo?: Record<string, unknown>
          textFieldStatus?: {
            counterField?: number
            value?: string
            start?: number
            end?: number
            int5?: number
            label?: string
          }
        }
        out[key] = {
          appInfo: ime.appInfo,
          ...(ime.textFieldStatus !== undefined
            ? {
                textFieldStatus: {
                  counterField: ime.textFieldStatus.counterField ?? 0,
                  valueLen: ime.textFieldStatus.value?.length ?? 0,
                  ...(process.env.ATV_LOG_TEXT === "1"
                    ? { value: ime.textFieldStatus.value ?? "" }
                    : {}),
                  start: ime.textFieldStatus.start,
                  end: ime.textFieldStatus.end,
                  label: ime.textFieldStatus.label,
                },
              }
            : {}),
        }
      } else if (key === "remoteImeShowRequest" && val && typeof val === "object") {
        const show = val as {
          remoteTextFieldStatus?: {
            counterField?: number
            value?: string
            start?: number
            end?: number
            int5?: number
            label?: string
          }
        }
        out[key] = {
          ...(show.remoteTextFieldStatus !== undefined
            ? {
                remoteTextFieldStatus: {
                  counterField: show.remoteTextFieldStatus.counterField ?? 0,
                  valueLen: show.remoteTextFieldStatus.value?.length ?? 0,
                  ...(process.env.ATV_LOG_TEXT === "1"
                    ? { value: show.remoteTextFieldStatus.value ?? "" }
                    : {}),
                  start: show.remoteTextFieldStatus.start,
                  end: show.remoteTextFieldStatus.end,
                  label: show.remoteTextFieldStatus.label,
                },
              }
            : {}),
        }
      } else {
        out[key] = val
      }
    }
    return out
  }

  const clearReconnect = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  const clearRxWatchdog = () => {
    if (rxWatchdogTimer) {
      clearInterval(rxWatchdogTimer)
      rxWatchdogTimer = null
    }
  }

  const writeFrame = (payload: Record<string, unknown>): boolean => {
    if (!client || client.destroyed || !client.writable) {
      log.warn("Cannot write frame — socket not writable", {
        keys: Object.keys(payload),
      })
      return false
    }
    try {
      const encoded = encodeRemote(payload)
      client.write(encoded)
      if (!("remotePingResponse" in payload)) {
        lastTxAt = Date.now()
      }
      return true
    } catch (err) {
      log.error("Failed to encode/write remote frame", {
        keys: Object.keys(payload),
        err,
      })
      return false
    }
  }

  const updateTextFieldStatus = (
    status: {
      counterField?: number
      value?: string
      start?: number
      end?: number
    },
    markHasFieldCounter: boolean
  ) => {
    fieldCounter = status.counterField ?? 0
    hasFieldCounter = markHasFieldCounter || fieldCounter !== 0
    hasTextField = true
    textFieldValue = status.value ?? ""
    const rawStart = status.start
    const rawEnd = status.end
    if (
      typeof rawStart === "number" &&
      typeof rawEnd === "number" &&
      rawStart >= 0 &&
      rawEnd >= 0
    ) {
      textFieldStart = rawStart
      textFieldEnd = Math.max(rawStart, rawEnd)
    } else {
      const len = textFieldValue.length
      textFieldStart = len
      textFieldEnd = len
    }
  }

  const resetImeState = () => {
    imeCounter = 0
    fieldCounter = 0
    hasImeCounter = false
    hasFieldCounter = false
    hasTextField = false
    textFieldValue = ""
    textFieldStart = 0
    textFieldEnd = 0
    currentAppPackage = ""
  }

  const scheduleReconnect = () => {
    if (stopped || reconnectTimer) return
    reconnectAttempts += 1
    const delay = Math.min(1000 * Math.pow(1.5, Math.min(reconnectAttempts - 1, 5)), 10_000)
    log.info("Scheduling reconnect", {
      delayMs: Math.round(delay),
      attempt: reconnectAttempts,
    })
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (!stopped) {
        void start().catch((err) => log.warn("Reconnect attempt failed", { err }))
      }
    }, delay)
  }

  const start = (): Promise<boolean> =>
    new Promise((resolve, reject) => {
      if (stopped) {
        resolve(false)
        return
      }
      clearReconnect()
      clearRxWatchdog()
      rxBuffer = Buffer.alloc(0)
      ready = false
      lastRxAt = 0
      lastTxAt = 0
      resetImeState()
      let sockError: NodeJS.ErrnoException | null = null
      let settled = false

      const socket = tls.connect({
        key: certs.key,
        cert: certs.cert,
        port,
        host,
        family: 4,
        rejectUnauthorized: false,
      } as tls.ConnectionOptions)
      client = socket

      // 25s socket idle timeout (also bounds initial TLS handshake against sleeping TVs)
      socket.setTimeout(25_000)
      socket.setKeepAlive(true, 10_000)

      socket.on("timeout", () => {
        log.warn("Socket idle timeout, reconnecting")
        socket.destroy(new Error("Connection timed out"))
      })

      socket.on("secureConnect", () => {
        log.info("TLS secureConnect established", { port })
        lastRxAt = Date.now()
        lastTxAt = 0
        reconnectAttempts = 0

        // Detect half-open sockets once idle: TVs reset their own ping timer while receiving
        // client keys, so only treat RX silence as dead once client TX has also been idle >10s.
        clearRxWatchdog()
        rxWatchdogTimer = setInterval(() => {
          if (client !== socket || socket.destroyed) {
            clearRxWatchdog()
            return
          }
          const now = Date.now()
          const rxSilentMs = lastRxAt > 0 ? now - lastRxAt : 0
          const txIdleMs = lastTxAt > 0 ? now - lastTxAt : Infinity
          if (rxSilentMs > 22_000 && txIdleMs > 10_000) {
            log.warn("No RX frames from TV while idle (half-open socket), reconnecting", {
              rxSilentMs,
              txIdleMs: Number.isFinite(txIdleMs) ? txIdleMs : null,
            })
            clearRxWatchdog()
            socket.destroy(new Error("Connection timed out"))
          }
        }, 5_000)

        if (!settled) {
          settled = true
          resolve(true)
        }
      })

      socket.on("data", (chunk: Buffer) => {
        lastRxAt = Date.now()
        rxBuffer = Buffer.concat([rxBuffer, Buffer.from(chunk)])
        const { frames, remainder } = extractVarintFrames(rxBuffer)
        rxBuffer = remainder

        for (const frame of frames) {
          let message: protobuf.Message<Record<string, unknown>>
          try {
            message = RemoteMessage.decode(frame) as protobuf.Message<Record<string, unknown>>
          } catch (err) {
            log.warn("Failed to decode remote frame", { err })
            continue
          }

          const obj = message.toJSON() as Record<string, unknown>
          if (!obj.remotePingRequest) {
            log.debug("RX remote frame", sanitizeRxForLog(obj))
          }

          if (obj.remoteConfigure) {
            const tvConfig = obj.remoteConfigure as { code1?: number }
            const negotiated =
              typeof tvConfig.code1 === "number" && (tvConfig.code1 & CLIENT_FEATURES) > 0
                ? tvConfig.code1 & CLIENT_FEATURES
                : CLIENT_FEATURES
            activeFeatures = negotiated
            log.info("Negotiated features", {
              tvFeatures: tvConfig.code1,
              activeFeatures,
              imeEnabled: (activeFeatures & Feature.IME) === Feature.IME,
            })

            writeFrame({
              remoteConfigure: {
                code1: activeFeatures,
                deviceInfo: {
                  model: deviceMeta.model,
                  vendor: deviceMeta.vendor,
                  unknown1: 1,
                  unknown2: "1",
                  packageName: "androidtv-remote",
                  appVersion: "1.0.0",
                },
              },
            })
          } else if (obj.remoteSetActive !== undefined) {
            writeFrame({
              remoteSetActive: { active: activeFeatures },
            })
            if (!ready) {
              ready = true
              emitter.emit("ready")
            }
          } else if (obj.remotePingRequest) {
            const ping = obj.remotePingRequest as { val1?: number }
            writeFrame({
              remotePingResponse: { val1: ping.val1 ?? 0 },
            })
          } else if (obj.remoteStart) {
            const startMsg = obj.remoteStart as { started?: boolean }
            if (!ready) {
              ready = true
              emitter.emit("ready")
            }
            emitter.emit("powered", Boolean(startMsg.started))
          } else if (obj.remoteSetVolumeLevel) {
            const vol = obj.remoteSetVolumeLevel as {
              volumeLevel?: number
              volumeMax?: number
              volumeMuted?: boolean
            }
            emitter.emit("volume", {
              level: vol.volumeLevel ?? 0,
              maximum: vol.volumeMax ?? 100,
              muted: Boolean(vol.volumeMuted),
            })
          } else if (obj.remoteError) {
            log.error("Received remoteError from TV", {
              remoteError: obj.remoteError,
            })
            emitter.emit(
              "error",
              new Error(`TV error: ${JSON.stringify(obj.remoteError)}`)
            )
          }

          // Decode IME fields (20, 22, 21) independently in precedence order.
          // RemoteImeKeyInject carries the authoritative ime_counter (app_info.counter)
          // and field_counter (text_field_status.counter_field).
          // RemoteImeShowRequest carries the authoritative field_counter when shown.
          // RemoteImeBatchEdit is only a fallback when key inject/show request carried no counter,
          // and zero values are ignored since TVs emit 0 on focus loss or post-edit.
          if (obj.remoteImeKeyInject) {
            const ime = obj.remoteImeKeyInject as {
              appInfo?: { counter?: number; appPackage?: string }
              textFieldStatus?: {
                counterField?: number
                value?: string
                start?: number
                end?: number
                label?: string
              }
            }
            const nextApp = ime.appInfo?.appPackage ?? ""
            const appChanged = Boolean(nextApp && nextApp !== currentAppPackage)
            if (nextApp) {
              currentAppPackage = nextApp
              emitter.emit("current_app", nextApp)
            }

            const appCounter = ime.appInfo?.counter ?? 0
            if (appCounter !== 0) {
              imeCounter = appCounter
              hasImeCounter = true
            } else if (hasImeCounter) {
              imeCounter = 0
              hasImeCounter = false
            }

            if (ime.textFieldStatus !== undefined) {
              updateTextFieldStatus(ime.textFieldStatus, false)
              log.info("IME state from key_inject", {
                appPackage: currentAppPackage || undefined,
                imeCounter,
                fieldCounter,
                valueLen: textFieldValue.length,
                start: textFieldStart,
                end: textFieldEnd,
                label: ime.textFieldStatus.label,
              })
            } else if (appChanged) {
              fieldCounter = 0
              hasFieldCounter = false
              hasTextField = false
              textFieldValue = ""
              textFieldStart = 0
              textFieldEnd = 0
              log.info("Foreground app changed (IME field cleared)", {
                appPackage: currentAppPackage,
                imeCounter,
              })
            }
          }

          if (obj.remoteImeShowRequest) {
            const show = obj.remoteImeShowRequest as {
              remoteTextFieldStatus?: {
                counterField?: number
                value?: string
                start?: number
                end?: number
                label?: string
              }
            }
            if (show.remoteTextFieldStatus !== undefined) {
              updateTextFieldStatus(show.remoteTextFieldStatus, true)
              log.info("IME state from show_request", {
                imeCounter,
                fieldCounter,
                valueLen: textFieldValue.length,
                start: textFieldStart,
                end: textFieldEnd,
                label: show.remoteTextFieldStatus.label,
              })
            } else {
              log.info("IME show_request received without textFieldStatus", {
                imeCounter,
                fieldCounter,
              })
            }
          }

          if (obj.remoteImeBatchEdit) {
            const batch = obj.remoteImeBatchEdit as {
              imeCounter?: number
              fieldCounter?: number
            }
            let updated = false
            if (!hasImeCounter && typeof batch.imeCounter === "number" && batch.imeCounter !== 0) {
              imeCounter = batch.imeCounter
              updated = true
            }
            if (
              !hasFieldCounter &&
              typeof batch.fieldCounter === "number" &&
              batch.fieldCounter !== 0
            ) {
              fieldCounter = batch.fieldCounter
              updated = true
            }
            if (updated) {
              log.info("IME counters from batch_edit fallback", {
                imeCounter,
                fieldCounter,
              })
            } else {
              log.debug("IME batch_edit received from TV", {
                rxImeCounter: batch.imeCounter ?? 0,
                rxFieldCounter: batch.fieldCounter ?? 0,
                activeImeCounter: imeCounter,
                activeFieldCounter: fieldCounter,
              })
            }
          }
        }
      })

      socket.on("error", (err: NodeJS.ErrnoException) => {
        sockError = err
        log.warn("Remote socket error", { err })
      })

      socket.on("close", (hasError: boolean) => {
        if (client !== socket) return
        clearRxWatchdog()
        const wasReady = ready
        ready = false
        log.info("Remote socket closed", {
          hasError,
          wasReady,
          code: sockError?.code,
        })

        if (!settled) {
          settled = true
          reject(new Error(sockError?.code || sockError?.message || "Connection closed"))
        }

        if (stopped) return

        // ECONNRESET before handshake usually means the TV revoked the client certificate
        if (hasError && !wasReady && sockError?.code === "ECONNRESET") {
          emitter.emit("unpaired")
          return
        }

        if (wasReady) {
          emitter.emit("disconnected")
        }

        scheduleReconnect()
      })
    })

  const sendPower = () => {
    writeFrame({
      remoteKeyInject: {
        keyCode: RemoteKeyCode.KEYCODE_POWER,
        direction: RemoteDirection.SHORT,
      },
    })
  }

  const sendKey = (keyCode: number, direction = RemoteDirection.SHORT) => {
    const written = writeFrame({
      remoteKeyInject: {
        keyCode,
        direction,
      },
    })
    log.debug("TX sendKey", { keyCode, direction, written })
  }

  const sendAppLink = (appLink: string) => {
    const written = writeFrame({
      remoteAppLinkLaunchRequest: { appLink },
    })
    log.info("TX sendAppLink", { appLink, written })
  }

  const sendText = (text: string, submit = false) => {
    if (!text) return

    // When the TV has an active Android system IME field (reported via RemoteImeShowRequest /
    // RemoteImeKeyInject), use RemoteImeBatchEdit for full Unicode / exact-case injection.
    if (hasTextField) {
      let start: number
      let end: number
      if (textFieldStart < textFieldEnd) {
        start = textFieldStart
        end = textFieldEnd
      } else {
        const pos = Math.max(textFieldValue.length, textFieldEnd)
        start = pos
        end = pos
      }
      textFieldValue =
        textFieldValue.slice(0, start) + text + textFieldValue.slice(end)
      const nextCursor = start + text.length
      textFieldStart = nextCursor
      textFieldEnd = nextCursor

      const written = writeFrame({
        remoteImeBatchEdit: {
          imeCounter,
          fieldCounter,
          editInfo: [
            {
              insert: 1,
              textFieldStatus: { start, end, value: text },
            },
          ],
        },
      })

      log.info("TX sendText", {
        mode: "ime",
        len: text.length,
        ...(process.env.ATV_LOG_TEXT === "1" ? { text } : {}),
        imeCounter,
        fieldCounter,
        hasImeCounter,
        hasFieldCounter,
        hasTextField,
        start,
        end,
        submit,
        written,
      })

      if (submit && written) {
        const activeSocket = client
        setTimeout(() => {
          if (!stopped && client === activeSocket && isConnected()) {
            log.debug("Sending post-text ENTER (ime)")
            sendKey(RemoteKeyCode.KEYCODE_ENTER, RemoteDirection.SHORT)
          }
        }, 150)
      }
      return
    }

    // No system IME text field is active (e.g. YouTube / Netflix custom on-screen keyboards).
    // Inject individual hardware character keycodes sequentially instead.
    const keyCodes: number[] = []
    let skippedChars = 0
    for (const ch of text) {
      const code = CHAR_KEYCODE_MAP[ch.toLowerCase()]
      if (code !== undefined) {
        keyCodes.push(code)
      } else {
        skippedChars += 1
      }
    }

    log.info("TX sendText", {
      mode: "keycode_fallback",
      len: text.length,
      ...(process.env.ATV_LOG_TEXT === "1" ? { text } : {}),
      keyCount: keyCodes.length,
      skippedChars,
      submit,
    })

    const activeSocket = client
    keycodeQueue = keycodeQueue.then(async () => {
      for (const code of keyCodes) {
        if (stopped || client !== activeSocket || !isConnected()) return
        writeFrame({
          remoteKeyInject: {
            keyCode: code,
            direction: RemoteDirection.SHORT,
          },
        })
        await wait(KEYCODE_TYPING_INTERVAL_MS)
      }
      if (submit && !stopped && client === activeSocket && isConnected()) {
        await wait(120)
        if (!stopped && client === activeSocket && isConnected()) {
          log.debug("Sending post-text ENTER (keycode_fallback)")
          sendKey(RemoteKeyCode.KEYCODE_ENTER, RemoteDirection.SHORT)
        }
      }
    })
  }

  const isConnected = () => Boolean(ready && client && !client.destroyed && client.writable)
  const getLastRxAt = () => lastRxAt

  const stop = () => {
    stopped = true
    ready = false
    clearReconnect()
    clearRxWatchdog()
    client?.destroy()
  }

  return Object.assign(emitter, {
    start,
    sendPower,
    sendKey,
    sendAppLink,
    sendText,
    isConnected,
    getLastRxAt,
    stop,
  })
}

export function createAndroidRemote(
  host: string,
  options: AndroidRemoteOptions = {}
): AndroidRemote {
  const emitter = new EventEmitter()
  const pairingPort = options.pairing_port ?? 6467
  const remotePort = options.remote_port ?? 6466
  const serviceName = options.service_name ?? "Android TV Web Remote"
  const model = options.model ?? (os.hostname() || "AndroidTVWebRemote")
  const vendor = options.manufacturer ?? "WebRemote"
  const debug = Boolean(options.debug)

  let cert: Certificate = {
    key: options.cert?.key ?? "",
    cert: options.cert?.cert ?? "",
  }
  let pairingSession: PairingSession | undefined
  let remoteSession: RemoteSession | undefined

  const start = async (): Promise<boolean> => {
    if (!cert.key || !cert.cert) {
      cert = generateCertificate(serviceName)
      pairingSession = createPairingSession(
        host,
        pairingPort,
        cert,
        serviceName,
        model,
        debug
      )
      pairingSession.on("secret", () => emitter.emit("secret"))

      const paired = await pairingSession.start().catch(() => false)
      if (!paired) return false
      await wait(600)
    }

    remoteSession = createRemoteSession(
      host,
      remotePort,
      cert,
      { model, vendor },
      debug
    )
    remoteSession.on("ready", () => emitter.emit("ready"))
    remoteSession.on("disconnected", () => emitter.emit("disconnected"))
    remoteSession.on("powered", (powered: boolean) => emitter.emit("powered", powered))
    remoteSession.on("volume", (volume: VolumeState) => emitter.emit("volume", volume))
    remoteSession.on("current_app", (app: string) => emitter.emit("current_app", app))
    remoteSession.on("unpaired", () => emitter.emit("unpaired"))
    remoteSession.on("error", (err: Error) => emitter.emit("error", err))

    return remoteSession.start().catch(() => false)
  }

  const sendCode = (code: string) => pairingSession?.sendCode(code) ?? false
  const sendPower = () => remoteSession?.sendPower()
  const sendKey = (keyCode: number, direction?: number) =>
    remoteSession?.sendKey(keyCode, direction)
  const sendAppLink = (link: string) => remoteSession?.sendAppLink(link)
  const sendText = (text: string, submit?: boolean) =>
    remoteSession?.sendText(text, submit)
  const getCertificate = () => ({ key: cert.key, cert: cert.cert })
  const isConnected = () => remoteSession?.isConnected() ?? false
  const getLastRxAt = () => remoteSession?.getLastRxAt() ?? 0
  const stop = () => {
    pairingSession?.stop()
    remoteSession?.stop()
  }

  return Object.assign(emitter, {
    start,
    sendCode,
    sendPower,
    sendKey,
    sendAppLink,
    sendText,
    getCertificate,
    isConnected,
    getLastRxAt,
    stop,
  }) as AndroidRemote
}
