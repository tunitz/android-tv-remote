export type RemoteKeyName =
  | "DPAD_UP"
  | "DPAD_DOWN"
  | "DPAD_LEFT"
  | "DPAD_RIGHT"
  | "DPAD_CENTER"
  | "BACK"
  | "HOME"
  | "MENU"
  | "APP_SWITCH"
  | "INFO"
  | "SETTINGS"
  | "POWER"
  | "VOLUME_UP"
  | "VOLUME_DOWN"
  | "VOLUME_MUTE"
  | "MEDIA_PLAY_PAUSE"
  | "MEDIA_REWIND"
  | "MEDIA_FAST_FORWARD"
  | "MEDIA_PREVIOUS"
  | "MEDIA_NEXT"
  | "CHANNEL_UP"
  | "CHANNEL_DOWN"
  | "TV_INPUT"
  | "GUIDE"
  | "CAPTIONS"
  | "SEARCH"
  | "ASSIST"
  | "DEL"
  | "ENTER"

export type KeyAction = "short" | "start_long" | "end_long"

export type DeviceConnectionStatus =
  | "disconnected"
  | "connecting"
  | "pairing"
  | "awaiting_pin"
  | "connected"
  | "unpaired"
  | "error"

export interface VolumeInfo {
  level: number
  maximum: number
  muted: boolean
}

export interface SavedDevicePublic {
  id: string
  name: string
  host: string
  mac?: string
  pairingPort: number
  remotePort: number
  paired: boolean
  createdAt: string
  lastConnectedAt?: string
}

export interface DiscoveredDevice {
  name: string
  host: string
  port: number
  txt?: Record<string, string>
  alreadySavedId?: string
}

export interface DeviceRuntimeState {
  deviceId: string
  status: DeviceConnectionStatus
  powered: boolean | null
  volume: VolumeInfo | null
  currentApp: string | null
  error: string | null
}

export interface TvAppShortcut {
  id: string
  name: string
  link: string
  packageName?: string
  builtin?: boolean
}

export const DEFAULT_APPS: TvAppShortcut[] = [
  {
    id: "youtube",
    name: "YouTube",
    link: "https://www.youtube.com",
    packageName: "com.google.android.youtube.tv",
    builtin: true,
  },
  {
    id: "netflix",
    name: "Netflix",
    link: "https://www.netflix.com/title",
    packageName: "com.netflix.ninja",
    builtin: true,
  },
  {
    id: "jellyfin",
    name: "Jellyfin",
    link: "market://launch?id=org.jellyfin.androidtv",
    packageName: "org.jellyfin.androidtv",
    builtin: true,
  },
  {
    id: "plex",
    name: "Plex",
    link: "market://launch?id=com.plexapp.android",
    packageName: "com.plexapp.android",
    builtin: true,
  },
  {
    id: "prime-video",
    name: "Prime Video",
    link: "https://app.primevideo.com",
    packageName: "com.amazon.amazonvideo.livingroom",
    builtin: true,
  },
  {
    id: "disney-plus",
    name: "Disney+",
    link: "https://www.disneyplus.com",
    packageName: "com.disney.disneyplus",
    builtin: true,
  },
  {
    id: "spotify",
    name: "Spotify",
    link: "https://open.spotify.com",
    packageName: "com.spotify.tv.android",
    builtin: true,
  },
  {
    id: "twitch",
    name: "Twitch",
    link: "market://launch?id=tv.twitch.android.app",
    packageName: "tv.twitch.android.app",
    builtin: true,
  },
  {
    id: "apple-tv",
    name: "Apple TV",
    link: "https://tv.apple.com",
    packageName: "com.apple.atve.androidtv.appletv",
    builtin: true,
  },
  {
    id: "stremio",
    name: "Stremio",
    link: "market://launch?id=com.stremio.one",
    packageName: "com.stremio.one",
    builtin: true,
  },
  {
    id: "smarttube",
    name: "SmartTube",
    link: "market://launch?id=com.teamsmart.videomanager.tv",
    packageName: "com.teamsmart.videomanager.tv",
    builtin: true,
  },
  {
    id: "max",
    name: "Max",
    link: "market://launch?id=com.wbd.stream",
    packageName: "com.wbd.stream",
    builtin: true,
  },
]

const KNOWN_APP_PACKAGES: Record<string, string> = {
  "com.google.android.tvlauncher": "Home",
  "com.google.android.apps.tv.launcherx": "Google TV Home",
  "com.google.android.youtube.tv": "YouTube",
  "com.google.android.youtube.tvkids": "YouTube Kids",
  "com.netflix.ninja": "Netflix",
  "org.jellyfin.androidtv": "Jellyfin",
  "com.plexapp.android": "Plex",
  "com.amazon.amazonvideo.livingroom": "Prime Video",
  "com.disney.disneyplus": "Disney+",
  "com.spotify.tv.android": "Spotify",
  "tv.twitch.android.app": "Twitch",
  "com.apple.atve.androidtv.appletv": "Apple TV",
  "com.stremio.one": "Stremio",
  "com.teamsmart.videomanager.tv": "SmartTube",
  "com.wbd.stream": "Max",
  "com.android.tv.settings": "Settings",
  "com.google.android.apps.mediashell": "Chromecast",
}

const IGNORED_APP_PACKAGES = new Set([
  "com.google.android.tv.remote.service",
])

export function formatAppName(pkg: string | null): string | null {
  if (!pkg || IGNORED_APP_PACKAGES.has(pkg)) return null
  if (KNOWN_APP_PACKAGES[pkg]) return KNOWN_APP_PACKAGES[pkg]
  const last = pkg.split(".").filter(Boolean).pop()
  if (!last) return pkg
  return last.charAt(0).toUpperCase() + last.slice(1)
}

export type ClientWsMessage =
  | { type: "sync" }
  | { type: "discover" }
  | {
      type: "device:add"
      name: string
      host: string
      mac?: string
      pairingPort?: number
      remotePort?: number
      autoPair?: boolean
    }
  | { type: "device:select"; deviceId: string }
  | { type: "device:rename"; deviceId: string; name: string }
  | { type: "device:set-mac"; deviceId: string; mac: string }
  | { type: "device:wake"; deviceId: string }
  | { type: "device:remove"; deviceId: string }
  | { type: "device:connect"; deviceId: string }
  | { type: "device:disconnect"; deviceId: string }
  | { type: "pair:start"; deviceId: string }
  | { type: "pair:submit"; deviceId: string; code: string }
  | { type: "pair:cancel"; deviceId: string }
  | {
      type: "remote:key"
      deviceId: string
      key: RemoteKeyName
      action?: KeyAction
    }
  | { type: "remote:power"; deviceId: string }
  | { type: "remote:text"; deviceId: string; text: string; submit?: boolean }
  | { type: "remote:app"; deviceId: string; link: string }
  | { type: "apps:add"; name: string; link: string; packageName?: string }
  | { type: "apps:remove"; appId: string }
  | { type: "apps:reset" }

export type ServerWsMessage =
  | {
      type: "snapshot"
      buildId?: string
      devices: SavedDevicePublic[]
      activeDeviceId: string | null
      states: Record<string, DeviceRuntimeState>
      discovered: DiscoveredDevice[]
      apps: TvAppShortcut[]
      discovering: boolean
    }
  | { type: "device:state"; state: DeviceRuntimeState }
  | {
      type: "devices:updated"
      devices: SavedDevicePublic[]
      activeDeviceId: string | null
    }
  | {
      type: "discovered:updated"
      discovered: DiscoveredDevice[]
      discovering: boolean
    }
  | { type: "apps:updated"; apps: TvAppShortcut[] }
  | {
      type: "toast"
      level: "info" | "success" | "warning" | "error"
      title: string
      description?: string
    }
