"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import {
  CalendarDaysIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  HdmiPortIcon,
  InfoIcon,
  LayoutGridIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SubtitlesIcon,
  SunIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { TrackpadSensitivity } from "@/hooks/use-tv-remote"
import type { KeyAction, RemoteKeyName } from "@/lib/protocol"

interface MoreDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  disabled?: boolean
  hapticsEnabled: boolean
  onHapticsChange: (enabled: boolean) => void
  trackpadSensitivity: TrackpadSensitivity
  onTrackpadSensitivityChange: (sensitivity: TrackpadSensitivity) => void
  onKey: (key: RemoteKeyName, action?: KeyAction) => void
}

export function MoreDrawer({
  open,
  onOpenChange,
  disabled,
  hapticsEnabled,
  onHapticsChange,
  trackpadSensitivity,
  onTrackpadSensitivityChange,
  onKey,
}: MoreDrawerProps) {
  const { theme, setTheme } = useTheme()

  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent className="mx-auto w-full max-w-md">
        <DrawerHeader>
          <DrawerTitle>More Controls &amp; Preferences</DrawerTitle>
          <DrawerDescription>
            Extra TV inputs, channels, and remote preferences.
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex flex-col gap-5 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("CHANNEL_UP")}
            >
              <ChevronUpIcon data-icon="inline-start" />
              Channel +
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("CHANNEL_DOWN")}
            >
              <ChevronDownIcon data-icon="inline-start" />
              Channel -
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("MEDIA_PREVIOUS")}
            >
              <SkipBackIcon data-icon="inline-start" />
              Previous
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("MEDIA_NEXT")}
            >
              <SkipForwardIcon data-icon="inline-start" />
              Next
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("TV_INPUT")}
            >
              <HdmiPortIcon data-icon="inline-start" />
              Input / HDMI
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("CAPTIONS")}
            >
              <SubtitlesIcon data-icon="inline-start" />
              Captions
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("GUIDE")}
            >
              <CalendarDaysIcon data-icon="inline-start" />
              TV Guide
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("APP_SWITCH")}
            >
              <LayoutGridIcon data-icon="inline-start" />
              Recents
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("INFO")}
            >
              <InfoIcon data-icon="inline-start" />
              Info
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("SETTINGS")}
            >
              <SettingsIcon data-icon="inline-start" />
              TV Settings
            </Button>
          </div>

          <Separator />

          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="haptics-switch">Haptic Feedback</FieldLabel>
                <FieldDescription>
                  Subtle vibration on supported mobile browsers.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="haptics-switch"
                checked={hapticsEnabled}
                onCheckedChange={onHapticsChange}
              />
            </Field>

            <Field orientation="horizontal">
              <FieldTitle id="trackpad-sensitivity-label">
                Trackpad Sensitivity
              </FieldTitle>
              <ToggleGroup
                aria-labelledby="trackpad-sensitivity-label"
                variant="outline"
                size="sm"
                spacing={0}
                value={[trackpadSensitivity]}
                onValueChange={(values) => {
                  const next = values[0]
                  if (next === "low" || next === "medium" || next === "high") {
                    onTrackpadSensitivityChange(next)
                  }
                }}
              >
                <ToggleGroupItem value="low">Low</ToggleGroupItem>
                <ToggleGroupItem value="medium">Med</ToggleGroupItem>
                <ToggleGroupItem value="high">High</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field orientation="horizontal">
              <FieldTitle id="appearance-label">Theme</FieldTitle>
              <ToggleGroup
                aria-labelledby="appearance-label"
                variant="outline"
                size="sm"
                spacing={0}
                value={[theme ?? "dark"]}
                onValueChange={(values) => {
                  const next = values[0]
                  if (typeof next === "string") setTheme(next)
                }}
              >
                <ToggleGroupItem value="light" aria-label="Light theme">
                  <SunIcon />
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" aria-label="Dark theme">
                  <MoonIcon />
                </ToggleGroupItem>
                <ToggleGroupItem value="system" aria-label="System theme">
                  <MonitorIcon />
                </ToggleGroupItem>
              </ToggleGroup>
            </Field>
          </FieldGroup>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
