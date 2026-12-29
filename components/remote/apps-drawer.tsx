"use client"

import * as React from "react"
import {
  CheckIcon,
  ExternalLinkIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SparklesIcon,
  Trash2Icon,
  TvIcon,
} from "lucide-react"

import { TactileButton } from "@/components/remote/tactile-button"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import {
  Empty,
  EmptyContent,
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
import {
  DEFAULT_APPS,
  formatAppName,
  type TvAppShortcut,
} from "@/lib/protocol"
import { cn } from "@/lib/utils"

interface AppsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  disabled?: boolean
  currentApp: string | null
  apps: TvAppShortcut[]
  onLaunchApp: (link: string) => void
  onAddApp: (name: string, link: string, packageName?: string) => void
  onRemoveApp: (appId: string) => void
  onResetApps: () => void
}

export function AppsDrawer({
  open,
  onOpenChange,
  disabled,
  currentApp,
  apps,
  onLaunchApp,
  onAddApp,
  onRemoveApp,
  onResetApps,
}: AppsDrawerProps) {
  const [showAddForm, setShowAddForm] = React.useState(false)
  const [editMode, setEditMode] = React.useState(false)
  const [name, setName] = React.useState("")
  const [link, setLink] = React.useState("")

  const removedDefaults = React.useMemo(() => {
    const existingIds = new Set(apps.map((a) => a.id))
    const existingLinks = new Set(apps.map((a) => a.link))
    return DEFAULT_APPS.filter(
      (d) => !existingIds.has(d.id) && !existingLinks.has(d.link)
    )
  }, [apps])

  const runningAppLabel = formatAppName(currentApp)
  const canQuickAddRunning = Boolean(
    currentApp &&
      runningAppLabel &&
      !apps.some((a) => a.packageName === currentApp || a.link.includes(currentApp))
  )

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim() || !link.trim()) return
    onAddApp(name.trim(), link.trim())
    setName("")
    setLink("")
    setShowAddForm(false)
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setEditMode(false)
          setShowAddForm(false)
        }
        onOpenChange(next)
      }}
      showSwipeHandle
    >
      <DrawerContent className="mx-auto w-full max-w-md">
        <DrawerHeader className="flex flex-row items-center justify-between gap-2 text-left">
          <div className="flex min-w-0 flex-col gap-0.5">
            <DrawerTitle>Apps</DrawerTitle>
            <DrawerDescription>
              {editMode
                ? "Tap the trash icon to remove any app."
                : "Launch apps directly on your TV over Wi-Fi."}
            </DrawerDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant={showAddForm ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setShowAddForm((prev) => !prev)
                setEditMode(false)
              }}
            >
              <PlusIcon data-icon="inline-start" />
              {showAddForm ? "Close" : "Add"}
            </Button>
            <Button
              type="button"
              variant={editMode ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setEditMode((prev) => !prev)
                setShowAddForm(false)
              }}
            >
              {editMode ? (
                <>
                  <CheckIcon data-icon="inline-start" />
                  Done
                </>
              ) : (
                <>
                  <PencilIcon data-icon="inline-start" />
                  Edit
                </>
              )}
            </Button>
          </div>
        </DrawerHeader>

        <ScrollArea className="max-h-[70dvh]">
          <div className="flex flex-col gap-4 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            {showAddForm && (
              <>
                {canQuickAddRunning && currentApp && runningAppLabel && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium">
                        {runningAppLabel}
                      </span>
                      <span className="truncate font-mono text-xs text-muted-foreground">
                        {currentApp}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        onAddApp(runningAppLabel, currentApp, currentApp)
                        setShowAddForm(false)
                      }}
                    >
                      <SparklesIcon data-icon="inline-start" />
                      Add Open App
                    </Button>
                  </div>
                )}

                <form onSubmit={handleAdd}>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="custom-app-name">App Name</FieldLabel>
                      <Input
                        id="custom-app-name"
                        placeholder="e.g. Kodi"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="custom-app-link">
                        Package ID or Deep Link
                      </FieldLabel>
                      <Input
                        id="custom-app-link"
                        placeholder="org.xbmc.kodi or https://…"
                        value={link}
                        onChange={(e) => setLink(e.target.value)}
                      />
                      <FieldDescription>
                        Plain Android package IDs automatically open via market://launch.
                      </FieldDescription>
                    </Field>
                    <Button
                      type="submit"
                      disabled={!name.trim() || !link.trim()}
                    >
                      <PlusIcon data-icon="inline-start" />
                      Add App Shortcut
                    </Button>
                  </FieldGroup>
                </form>

                {removedDefaults.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                      Quick Re-add
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {removedDefaults.map((item) => (
                        <Button
                          key={item.id}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            onAddApp(item.name, item.link, item.packageName)
                          }
                        >
                          <PlusIcon data-icon="inline-start" />
                          {item.name}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <Separator />
              </>
            )}

            {apps.length === 0 ? (
              <Empty className="border py-6">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <TvIcon />
                  </EmptyMedia>
                  <EmptyTitle>No apps saved</EmptyTitle>
                  <EmptyDescription>
                    Add custom apps or restore the default shortcuts.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setShowAddForm(true)}
                    >
                      <PlusIcon data-icon="inline-start" />
                      Add App
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onResetApps}
                    >
                      <RotateCcwIcon data-icon="inline-start" />
                      Restore Defaults
                    </Button>
                  </div>
                </EmptyContent>
              </Empty>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {apps.map((app) => {
                  const isRunning = Boolean(
                    currentApp && app.packageName && currentApp === app.packageName
                  )

                  return (
                    <div key={app.id} className="relative flex items-stretch">
                      <TactileButton
                        type="button"
                        variant={isRunning ? "secondary" : "outline"}
                        disabled={disabled && !editMode}
                        onClick={() => {
                          if (editMode) return
                          onLaunchApp(app.link)
                          onOpenChange(false)
                        }}
                        className={cn(
                          "h-14 w-full justify-between px-3.5 text-left",
                          editMode && "pr-11"
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <TvIcon className="shrink-0 text-muted-foreground" />
                          <span className="truncate font-medium">{app.name}</span>
                        </span>
                        {!editMode &&
                          (isRunning ? (
                            <Badge variant="default">Live</Badge>
                          ) : (
                            <ExternalLinkIcon className="shrink-0 text-muted-foreground" />
                          ))}
                      </TactileButton>

                      {editMode && (
                        <Button
                          type="button"
                          variant="destructive"
                          size="icon-sm"
                          aria-label={`Remove ${app.name}`}
                          onClick={() => onRemoveApp(app.id)}
                          className="absolute top-1/2 right-1.5 -translate-y-1/2"
                        >
                          <Trash2Icon />
                        </Button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {editMode && removedDefaults.length > 0 && (
              <>
                <Separator />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onResetApps}
                >
                  <RotateCcwIcon data-icon="inline-start" />
                  Restore Removed Default Apps ({removedDefaults.length})
                </Button>
              </>
            )}
          </div>
        </ScrollArea>
      </DrawerContent>
    </Drawer>
  )
}
