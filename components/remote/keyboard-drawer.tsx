"use client"

import * as React from "react"
import {
  CornerDownLeftIcon,
  DeleteIcon,
  PlayIcon,
  SearchIcon,
  SendHorizontalIcon,
  SpaceIcon,
  XIcon,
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
} from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import type { KeyAction, RemoteKeyName } from "@/lib/protocol"

interface KeyboardDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  disabled?: boolean
  onSendText: (text: string, submit?: boolean) => void
  onLaunchApp: (link: string) => void
  onKey: (key: RemoteKeyName, action?: KeyAction) => void
}

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
])

function isYouTubeUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim())
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      YOUTUBE_HOSTS.has(url.hostname.toLowerCase())
    )
  } catch {
    return false
  }
}

export function KeyboardDrawer({
  open,
  onOpenChange,
  disabled,
  onSendText,
  onLaunchApp,
  onKey,
}: KeyboardDrawerProps) {
  const [text, setText] = React.useState("")
  const [submitOnSend, setSubmitOnSend] = React.useState(true)

  const trimmed = text.trim()
  const isYtUrl = trimmed.length > 0 && isYouTubeUrl(trimmed)

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (disabled || text.length === 0) return
    onSendText(text, submitOnSend)
    setText("")
  }

  const handleYouTubeSearch = () => {
    if (disabled || trimmed.length === 0) return
    const targetUrl = isYtUrl
      ? trimmed
      : `https://www.youtube.com/results?search_query=${encodeURIComponent(trimmed)}`
    onLaunchApp(targetUrl)
    setText("")
    onOpenChange(false)
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent className="mx-auto w-full max-w-md">
        <DrawerHeader>
          <DrawerTitle>TV Keyboard</DrawerTitle>
          <DrawerDescription>
            Type to send to a TV input field, or search YouTube directly.
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex flex-col gap-4 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <form onSubmit={handleSubmit}>
            <FieldGroup>
              <Field data-disabled={disabled || undefined}>
                <FieldLabel htmlFor="tv-keyboard-input" className="sr-only">
                  Text to send to TV
                </FieldLabel>
                <InputGroup className="h-11">
                  <InputGroupInput
                    id="tv-keyboard-input"
                    placeholder="Type search query, URL, or password…"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    disabled={disabled}
                    autoFocus
                    autoComplete="off"
                  />
                  {text.length > 0 && (
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        size="icon-xs"
                        aria-label="Clear input"
                        onClick={() => setText("")}
                      >
                        <XIcon />
                      </InputGroupButton>
                    </InputGroupAddon>
                  )}
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      type="submit"
                      variant="default"
                      size="sm"
                      disabled={disabled || text.length === 0}
                    >
                      <SendHorizontalIcon data-icon="inline-start" />
                      Send
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </Field>

              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={disabled || trimmed.length === 0}
                onClick={handleYouTubeSearch}
                className="w-full"
              >
                {isYtUrl ? (
                  <PlayIcon data-icon="inline-start" />
                ) : (
                  <SearchIcon data-icon="inline-start" />
                )}
                {isYtUrl ? "Open YouTube Link on TV" : "Search on YouTube"}
              </Button>

              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="submit-after-send">
                    Press Enter after sending
                  </FieldLabel>
                  <FieldDescription>
                    Automatically submits TV search boxes.
                  </FieldDescription>
                </FieldContent>
                <Switch
                  id="submit-after-send"
                  checked={submitOnSend}
                  onCheckedChange={setSubmitOnSend}
                />
              </Field>
            </FieldGroup>
          </form>

          <Separator />

          <div className="grid grid-cols-3 gap-2">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("DEL")}
            >
              <DeleteIcon data-icon="inline-start" />
              Delete
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={disabled}
              onClick={() => onSendText(" ", false)}
            >
              <SpaceIcon data-icon="inline-start" />
              Space
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={disabled}
              onClick={() => onKey("ENTER")}
            >
              <CornerDownLeftIcon data-icon="inline-start" />
              Enter
            </Button>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
