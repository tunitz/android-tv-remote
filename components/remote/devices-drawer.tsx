"use client"

import * as React from "react"
import {
  CheckIcon,
  KeyRoundIcon,
  PencilIcon,
  PlugIcon,
  PlusIcon,
  PowerIcon,
  RadarIcon,
  Trash2Icon,
  TvIcon,
  UnplugIcon,
} from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import type {
  DeviceConnectionStatus,
  DeviceRuntimeState,
  DiscoveredDevice,
  SavedDevicePublic,
} from "@/lib/protocol"
import { cn } from "@/lib/utils"

interface DevicesDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  devices: SavedDevicePublic[]
  activeDeviceId: string | null
  states: Record<string, DeviceRuntimeState>
  discovered: DiscoveredDevice[]
  discovering: boolean
  onDiscover: () => void
  onAddDevice: (input: { name: string; host: string; autoPair?: boolean }) => void
  onSelectDevice: (deviceId: string) => void
  onRenameDevice: (deviceId: string, name: string) => void
  onSetDeviceMac: (deviceId: string, mac: string) => void
  onWakeDevice: (deviceId: string) => void
  onRemoveDevice: (deviceId: string) => void
  onConnectDevice: (deviceId: string) => void
  onDisconnectDevice: (deviceId: string) => void
  onStartPairing: (deviceId: string) => void
}

function getStatusBadge(status: DeviceConnectionStatus | undefined, paired: boolean) {
  switch (status) {
    case "connected":
      return <Badge variant="default">Connected</Badge>
    case "connecting":
      return <Badge variant="secondary">Connecting</Badge>
    case "pairing":
    case "awaiting_pin":
      return <Badge variant="secondary">Pairing</Badge>
    case "unpaired":
      return <Badge variant="destructive">Unpaired</Badge>
    case "error":
      return <Badge variant="destructive">Error</Badge>
    default:
      return <Badge variant="outline">{paired ? "Offline" : "Not paired"}</Badge>
  }
}

export function DevicesDrawer({
  open,
  onOpenChange,
  devices,
  activeDeviceId,
  states,
  discovered,
  discovering,
  onDiscover,
  onAddDevice,
  onSelectDevice,
  onRenameDevice,
  onSetDeviceMac,
  onWakeDevice,
  onRemoveDevice,
  onConnectDevice,
  onDisconnectDevice,
  onStartPairing,
}: DevicesDrawerProps) {
  const [manualName, setManualName] = React.useState("")
  const [manualHost, setManualHost] = React.useState("")
  const [editTarget, setEditTarget] = React.useState<SavedDevicePublic | null>(null)
  const [editNameValue, setEditNameValue] = React.useState("")
  const [editMacValue, setEditMacValue] = React.useState("")
  const [deleteTarget, setDeleteTarget] = React.useState<SavedDevicePublic | null>(null)

  const handleManualAdd = (event: React.FormEvent) => {
    event.preventDefault()
    if (!manualHost.trim()) return
    onAddDevice({
      name: manualName.trim() || manualHost.trim(),
      host: manualHost.trim(),
      autoPair: true,
    })
    setManualName("")
    setManualHost("")
    onOpenChange(false)
  }

  const handleEditSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!editTarget || !editNameValue.trim()) return
    const nextName = editNameValue.trim()
    const nextMac = editMacValue.trim()
    if (nextName !== editTarget.name) {
      onRenameDevice(editTarget.id, nextName)
    }
    if (nextMac !== (editTarget.mac ?? "")) {
      onSetDeviceMac(editTarget.id, nextMac)
    }
    setEditTarget(null)
  }

  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
        <DrawerContent className="mx-auto w-full max-w-md">
          <DrawerHeader>
            <DrawerTitle>TVs & Pairing</DrawerTitle>
            <DrawerDescription>
              Switch between saved TVs, scan Wi-Fi, or add by IP address.
            </DrawerDescription>
          </DrawerHeader>

          <ScrollArea className="max-h-[72dvh]">
            <div className="flex flex-col gap-5 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              <section className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                    Saved TVs
                  </h3>
                  <Badge variant="outline">{devices.length}</Badge>
                </div>

                {devices.length === 0 ? (
                  <Empty className="border py-6">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <TvIcon />
                      </EmptyMedia>
                      <EmptyTitle>No TVs saved yet</EmptyTitle>
                      <EmptyDescription>
                        Scan your Wi-Fi network below or enter your TV&apos;s IP address.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className="flex flex-col gap-2">
                    {devices.map((device) => {
                      const state = states[device.id]
                      const isActive = device.id === activeDeviceId
                      const isConnected = state?.status === "connected"

                      return (
                        <Card
                          key={device.id}
                          className={cn(
                            "gap-3 py-3",
                            isActive && "border-primary/60"
                          )}
                        >
                          <CardHeader className="flex flex-row items-center justify-between gap-2 px-3.5 py-0">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectDevice(device.id)
                                onOpenChange(false)
                              }}
                              className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left"
                            >
                              <CardTitle className="flex items-center gap-1.5 text-sm">
                                {isActive && <CheckIcon className="size-3.5 shrink-0" />}
                                <span className="truncate">{device.name}</span>
                              </CardTitle>
                              <CardDescription className="truncate font-mono text-xs">
                                {device.mac ? `${device.host} · ${device.mac}` : device.host}
                              </CardDescription>
                            </button>
                            {getStatusBadge(state?.status, device.paired)}
                          </CardHeader>

                          <CardContent className="flex flex-wrap items-center gap-1.5 px-3.5 py-0">
                            {device.paired ? (
                              isConnected ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => onDisconnectDevice(device.id)}
                                >
                                  <UnplugIcon data-icon="inline-start" />
                                  Disconnect
                                </Button>
                              ) : (
                                <>
                                  {device.mac && (
                                    <Button
                                      type="button"
                                      variant="default"
                                      size="sm"
                                      onClick={() => {
                                        onSelectDevice(device.id)
                                        onWakeDevice(device.id)
                                        onOpenChange(false)
                                      }}
                                    >
                                      <PowerIcon data-icon="inline-start" />
                                      Wake
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => onConnectDevice(device.id)}
                                  >
                                    <PlugIcon data-icon="inline-start" />
                                    Connect
                                  </Button>
                                </>
                              )
                            ) : (
                              <Button
                                type="button"
                                variant="default"
                                size="sm"
                                onClick={() => {
                                  onSelectDevice(device.id)
                                  onStartPairing(device.id)
                                  onOpenChange(false)
                                }}
                              >
                                <KeyRoundIcon data-icon="inline-start" />
                                Pair
                              </Button>
                            )}

                            {device.paired && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  onSelectDevice(device.id)
                                  onStartPairing(device.id)
                                  onOpenChange(false)
                                }}
                              >
                                <KeyRoundIcon data-icon="inline-start" />
                                Re-pair
                              </Button>
                            )}

                            <div className="ml-auto flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Edit ${device.name}`}
                                onClick={() => {
                                  setEditTarget(device)
                                  setEditNameValue(device.name)
                                  setEditMacValue(device.mac ?? "")
                                }}
                              >
                                <PencilIcon />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Remove ${device.name}`}
                                onClick={() => setDeleteTarget(device)}
                              >
                                <Trash2Icon />
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      )
                    })}
                  </div>
                )}
              </section>

              <Separator />

              <section className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                    Discovered on Wi-Fi
                  </h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={discovering}
                    onClick={onDiscover}
                  >
                    {discovering ? (
                      <Spinner data-icon="inline-start" />
                    ) : (
                      <RadarIcon data-icon="inline-start" />
                    )}
                    {discovering ? "Scanning…" : "Scan"}
                  </Button>
                </div>

                {discovered.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {discovering
                      ? "Listening for Android TV / Google TV devices via mDNS…"
                      : "No TVs found automatically. Make sure the TV is awake, or add it by IP below."}
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {discovered.map((item) => (
                      <div
                        key={item.host}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-medium">
                            {item.name}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {item.host}
                          </span>
                        </div>
                        {item.alreadySavedId ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              onSelectDevice(item.alreadySavedId!)
                              onOpenChange(false)
                            }}
                          >
                            Select
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              onAddDevice({
                                name: item.name,
                                host: item.host,
                                autoPair: true,
                              })
                              onOpenChange(false)
                            }}
                          >
                            <PlusIcon data-icon="inline-start" />
                            Pair
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <Separator />

              <section className="flex flex-col gap-3">
                <h3 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  Add TV by IP Address
                </h3>
                <form onSubmit={handleManualAdd}>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="tv-name">Name</FieldLabel>
                      <Input
                        id="tv-name"
                        placeholder="Living Room TV"
                        value={manualName}
                        onChange={(e) => setManualName(e.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="tv-host">TV IP Address</FieldLabel>
                      <Input
                        id="tv-host"
                        placeholder="192.168.1.50"
                        inputMode="decimal"
                        value={manualHost}
                        onChange={(e) => setManualHost(e.target.value)}
                        required
                      />
                      <FieldDescription>
                        Find this on your TV under Settings → Network &amp; Internet.
                      </FieldDescription>
                    </Field>
                    <Button type="submit" disabled={!manualHost.trim()}>
                      <PlusIcon data-icon="inline-start" />
                      Add &amp; Pair TV
                    </Button>
                  </FieldGroup>
                </form>
              </section>
            </div>
          </ScrollArea>
        </DrawerContent>
      </Drawer>

      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(next) => {
          if (!next) setEditTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit TV</DialogTitle>
            <DialogDescription>
              Update settings for {editTarget?.host}.
            </DialogDescription>
          </DialogHeader>
          <form id="edit-tv-form" onSubmit={handleEditSubmit}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="edit-tv-name">Display Name</FieldLabel>
                <Input
                  id="edit-tv-name"
                  value={editNameValue}
                  onChange={(e) => setEditNameValue(e.target.value)}
                  autoFocus
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="edit-tv-mac">MAC Address (Wake-on-LAN)</FieldLabel>
                <Input
                  id="edit-tv-mac"
                  className="font-mono"
                  placeholder="AA:BB:CC:DD:EE:FF"
                  value={editMacValue}
                  onChange={(e) => setEditMacValue(e.target.value)}
                />
                <FieldDescription>
                  Auto-detected when connected on Wi-Fi. Used to wake the TV from deep
                  sleep.
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="edit-tv-form"
              disabled={!editNameValue.trim()}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {deleteTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes the saved pairing certificate. You will need to pair with a
              PIN again to reconnect.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget) onRemoveDevice(deleteTarget.id)
                setDeleteTarget(null)
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
