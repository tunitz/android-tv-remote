"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"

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
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { TrackpadSensitivity } from "@/hooks/use-tv-remote"

interface MoreDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  hapticsEnabled: boolean
  onHapticsChange: (enabled: boolean) => void
  trackpadSensitivity: TrackpadSensitivity
  onTrackpadSensitivityChange: (sensitivity: TrackpadSensitivity) => void
}

export function MoreDrawer({
  open,
  onOpenChange,
  hapticsEnabled,
  onHapticsChange,
  trackpadSensitivity,
  onTrackpadSensitivityChange,
}: MoreDrawerProps) {
  const { theme, setTheme } = useTheme()

  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent className="mx-auto w-full max-w-md">
        <DrawerHeader>
          <DrawerTitle>Preferences</DrawerTitle>
          <DrawerDescription>
            Customize haptics, trackpad sensitivity, and appearance.
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex flex-col gap-5 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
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
