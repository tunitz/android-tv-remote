"use client"

import * as React from "react"
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  HandIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import type { TrackpadSensitivity } from "@/hooks/use-tv-remote"
import type { KeyAction, RemoteKeyName } from "@/lib/protocol"
import { cn } from "@/lib/utils"

interface TrackpadControlProps {
  disabled?: boolean
  sensitivity?: TrackpadSensitivity
  onKey: (key: RemoteKeyName, action?: KeyAction) => void
}

const SENSITIVITY_CONFIG: Record<
  TrackpadSensitivity,
  { stepPx: number; cooldownMs: number }
> = {
  low: { stepPx: 88, cooldownMs: 120 },
  medium: { stepPx: 64, cooldownMs: 100 },
  high: { stepPx: 46, cooldownMs: 75 },
}

const TAP_MAX_MOVE_PX = 14
const LONG_PRESS_MS = 450
const AXIS_SWITCH_BIAS = 1.3

const LABEL_MAP: Partial<Record<RemoteKeyName, string>> = {
  DPAD_UP: "Up",
  DPAD_DOWN: "Down",
  DPAD_LEFT: "Left",
  DPAD_RIGHT: "Right",
  DPAD_CENTER: "OK",
  BACK: "Back",
  MENU: "Options",
}

export function TrackpadControl({
  disabled,
  sensitivity = "medium",
  onKey,
}: TrackpadControlProps) {
  const [feedback, setFeedback] = React.useState<string | null>(null)
  const [isActive, setIsActive] = React.useState(false)

  const feedbackTimerRef = React.useRef<number | null>(null)
  const longPressTimerRef = React.useRef<number | null>(null)
  const pointersRef = React.useRef<Map<number, { x: number; y: number }>>(new Map())
  const anchorRef = React.useRef<{ x: number; y: number } | null>(null)
  const startRef = React.useRef<{ x: number; y: number } | null>(null)
  const swipedRef = React.useRef(false)
  const longPressedRef = React.useRef(false)
  const maxPointersRef = React.useRef(0)
  const lastEmitTimeRef = React.useRef(0)
  const lockedAxisRef = React.useRef<"x" | "y" | null>(null)

  const flash = React.useCallback((label: string, persist = false) => {
    setFeedback(label)
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current)
      feedbackTimerRef.current = null
    }
    if (!persist) {
      feedbackTimerRef.current = window.setTimeout(() => {
        setFeedback(null)
        feedbackTimerRef.current = null
      }, 550)
    }
  }, [])

  const clearLongPressTimer = React.useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }, [])

  const releaseLongPress = React.useCallback(() => {
    if (!longPressedRef.current) return
    longPressedRef.current = false
    swipedRef.current = true
    onKey("DPAD_CENTER", "end_long")
    flash("Options")
  }, [flash, onKey])

  React.useEffect(() => {
    return () => {
      clearLongPressTimer()
      if (longPressedRef.current) {
        longPressedRef.current = false
        onKey("DPAD_CENTER", "end_long")
      }
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
    }
  }, [clearLongPressTimer, onKey])

  const emitKey = React.useCallback(
    (key: RemoteKeyName) => {
      if (disabled) return
      onKey(key, "short")
      flash(LABEL_MAP[key] ?? key)
    },
    [disabled, flash, onKey]
  )

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    })
    maxPointersRef.current = Math.max(maxPointersRef.current, pointersRef.current.size)
    setIsActive(true)

    if (pointersRef.current.size === 1) {
      anchorRef.current = { x: event.clientX, y: event.clientY }
      startRef.current = { x: event.clientX, y: event.clientY }
      swipedRef.current = false
      longPressedRef.current = false
      lastEmitTimeRef.current = 0
      lockedAxisRef.current = null
      clearLongPressTimer()
      longPressTimerRef.current = window.setTimeout(() => {
        if (!swipedRef.current && pointersRef.current.size === 1 && !disabled) {
          longPressedRef.current = true
          onKey("DPAD_CENTER", "start_long")
          flash("Options", true)
        }
      }, LONG_PRESS_MS)
    } else {
      clearLongPressTimer()
      releaseLongPress()
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !pointersRef.current.has(event.pointerId)) return
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    })

    if (pointersRef.current.size !== 1 || !anchorRef.current || longPressedRef.current) {
      return
    }

    const { stepPx, cooldownMs } = SENSITIVITY_CONFIG[sensitivity]
    const dx = event.clientX - anchorRef.current.x
    const dy = event.clientY - anchorRef.current.y
    const absX = Math.abs(dx)
    const absY = Math.abs(dy)

    if (absX > TAP_MAX_MOVE_PX || absY > TAP_MAX_MOVE_PX) {
      clearLongPressTimer()
    }

    if (absX < stepPx && absY < stepPx) {
      return
    }

    const now = performance.now()
    if (now - lastEmitTimeRef.current < cooldownMs) {
      // Re-anchor suppressed momentum so resting a finger after a flick never fires a late step
      anchorRef.current = { x: event.clientX, y: event.clientY }
      return
    }

    let axis: "x" | "y"
    if (lockedAxisRef.current === "x") {
      axis = absY >= stepPx && absY > absX * AXIS_SWITCH_BIAS ? "y" : "x"
    } else if (lockedAxisRef.current === "y") {
      axis = absX >= stepPx && absX > absY * AXIS_SWITCH_BIAS ? "x" : "y"
    } else {
      axis = absX >= absY ? "x" : "y"
    }

    if ((axis === "x" && absX < stepPx) || (axis === "y" && absY < stepPx)) {
      return
    }

    swipedRef.current = true
    lockedAxisRef.current = axis
    lastEmitTimeRef.current = now

    if (axis === "x") {
      emitKey(dx > 0 ? "DPAD_RIGHT" : "DPAD_LEFT")
    } else {
      emitKey(dy > 0 ? "DPAD_DOWN" : "DPAD_UP")
    }
    anchorRef.current = { x: event.clientX, y: event.clientY }
  }

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId)
    clearLongPressTimer()

    if (pointersRef.current.size === 0) {
      setIsActive(false)
      const wasLongPressed = longPressedRef.current
      if (wasLongPressed) {
        releaseLongPress()
      } else if (!disabled && !swipedRef.current) {
        if (maxPointersRef.current >= 2) {
          emitKey("BACK")
        } else if (startRef.current) {
          const moved = Math.hypot(
            event.clientX - startRef.current.x,
            event.clientY - startRef.current.y
          )
          if (moved <= TAP_MAX_MOVE_PX) {
            emitKey("DPAD_CENTER")
          }
        }
      }
      maxPointersRef.current = 0
      anchorRef.current = null
      startRef.current = null
      swipedRef.current = false
      longPressedRef.current = false
      lastEmitTimeRef.current = 0
      lockedAxisRef.current = null
    }
  }

  return (
    <div className="flex h-full w-full flex-1 flex-col items-center justify-center">
      <div
        role="application"
        aria-label="Swipe trackpad. Swipe to navigate, tap for OK, two-finger tap for Back, long press for Options."
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onContextMenu={(e) => e.preventDefault()}
        className={cn(
          "relative flex h-full w-full flex-1 flex-col items-center justify-center rounded-3xl border border-border bg-card shadow-inner transition-colors select-none touch-none",
          isActive && "border-ring bg-accent/40",
          disabled && "pointer-events-none opacity-50"
        )}
      >
        <ChevronUpIcon className="absolute top-3 size-4 text-muted-foreground/50" />
        <ChevronDownIcon className="absolute bottom-3 size-4 text-muted-foreground/50" />
        <ChevronLeftIcon className="absolute left-3 size-4 text-muted-foreground/50" />
        <ChevronRightIcon className="absolute right-3 size-4 text-muted-foreground/50" />

        {feedback ? (
          <Badge variant="secondary" className="px-3 py-1 text-sm">
            {feedback}
          </Badge>
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-6 text-center text-muted-foreground">
            <HandIcon className="size-5 opacity-70" />
            <p className="text-xs font-medium">Swipe to move · Tap OK</p>
            <p className="text-xs opacity-70">Two-finger tap Back · Hold Options</p>
          </div>
        )}
      </div>
    </div>
  )
}
