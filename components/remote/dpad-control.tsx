"use client"

import * as React from "react"
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
} from "lucide-react"

import { useTactilePress } from "@/components/remote/tactile-button"
import { Button } from "@/components/ui/button"
import type { KeyAction, RemoteKeyName } from "@/lib/protocol"
import { cn } from "@/lib/utils"

interface DpadControlProps {
  disabled?: boolean
  onKey: (key: RemoteKeyName, action?: KeyAction) => void
}

const LONG_PRESS_MS = 320

function useHoldableKey(
  key: RemoteKeyName,
  onKey: (key: RemoteKeyName, action?: KeyAction) => void,
  disabled?: boolean
) {
  const { pressed, startPress, endPress } = useTactilePress()
  const timerRef = React.useRef<number | null>(null)
  const isLongRef = React.useRef(false)
  const activeRef = React.useRef(false)

  const cleanup = React.useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  React.useEffect(() => cleanup, [cleanup])

  const onPointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (disabled) return
      event.preventDefault()
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Ignore capture errors on synthetic events
      }
      startPress()
      activeRef.current = true
      isLongRef.current = false
      cleanup()
      timerRef.current = window.setTimeout(() => {
        isLongRef.current = true
        onKey(key, "start_long")
      }, LONG_PRESS_MS)
    },
    [cleanup, disabled, key, onKey, startPress]
  )

  const finish = React.useCallback(
    (cancelled: boolean) => {
      endPress()
      if (!activeRef.current) return
      activeRef.current = false
      cleanup()
      if (isLongRef.current) {
        isLongRef.current = false
        onKey(key, "end_long")
      } else if (!cancelled && !disabled) {
        onKey(key, "short")
      }
    },
    [cleanup, disabled, endPress, key, onKey]
  )

  return {
    pressed,
    handlers: {
      onPointerDown,
      onPointerUp: () => finish(false),
      onPointerCancel: () => finish(true),
      onPointerLeave: () => {
        if (isLongRef.current) finish(true)
      },
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    },
  }
}

export function DpadControl({ disabled, onKey }: DpadControlProps) {
  const up = useHoldableKey("DPAD_UP", onKey, disabled)
  const down = useHoldableKey("DPAD_DOWN", onKey, disabled)
  const left = useHoldableKey("DPAD_LEFT", onKey, disabled)
  const right = useHoldableKey("DPAD_RIGHT", onKey, disabled)
  const center = useHoldableKey("DPAD_CENTER", onKey, disabled)

  const dirClass =
    "size-[30%] rounded-full transition-all duration-100 data-[pressed=true]:scale-92 data-[pressed=true]:bg-accent data-[pressed=true]:text-accent-foreground data-[pressed=true]:ring-2 data-[pressed=true]:ring-ring/40"

  return (
    <div className="flex h-full w-full flex-1 items-center justify-center select-none touch-none [container-type:size]">
      <div className="relative flex size-[min(100cqw,100cqh,22rem)] items-center justify-center rounded-full border border-border bg-card shadow-inner">
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          disabled={disabled}
          aria-label="Up"
          data-pressed={up.pressed ? "true" : undefined}
          className={cn("absolute top-[4%] left-1/2 -translate-x-1/2", dirClass)}
          {...up.handlers}
        >
          <ChevronUpIcon />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          disabled={disabled}
          aria-label="Down"
          data-pressed={down.pressed ? "true" : undefined}
          className={cn("absolute bottom-[4%] left-1/2 -translate-x-1/2", dirClass)}
          {...down.handlers}
        >
          <ChevronDownIcon />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          disabled={disabled}
          aria-label="Left"
          data-pressed={left.pressed ? "true" : undefined}
          className={cn("absolute top-1/2 left-[4%] -translate-y-1/2", dirClass)}
          {...left.handlers}
        >
          <ChevronLeftIcon />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          disabled={disabled}
          aria-label="Right"
          data-pressed={right.pressed ? "true" : undefined}
          className={cn("absolute top-1/2 right-[4%] -translate-y-1/2", dirClass)}
          {...right.handlers}
        >
          <ChevronRightIcon />
        </Button>

        <Button
          type="button"
          variant="secondary"
          disabled={disabled}
          aria-label="Select OK"
          data-pressed={center.pressed ? "true" : undefined}
          className="size-[36%] rounded-full border border-border text-base font-semibold tracking-wide shadow-sm transition-all duration-100 data-[pressed=true]:scale-92 data-[pressed=true]:bg-primary data-[pressed=true]:text-primary-foreground data-[pressed=true]:ring-2 data-[pressed=true]:ring-ring/50"
          {...center.handlers}
        >
          OK
        </Button>
      </div>
    </div>
  )
}
