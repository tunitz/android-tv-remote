"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

const MIN_FLASH_MS = 130

export function useTactilePress() {
  const [pressed, setPressed] = React.useState(false)
  const pressedAtRef = React.useRef(0)
  const releaseTimerRef = React.useRef<number | null>(null)

  const clearTimer = React.useCallback(() => {
    if (releaseTimerRef.current !== null) {
      window.clearTimeout(releaseTimerRef.current)
      releaseTimerRef.current = null
    }
  }, [])

  React.useEffect(() => clearTimer, [clearTimer])

  const startPress = React.useCallback(() => {
    clearTimer()
    pressedAtRef.current = Date.now()
    setPressed(true)
  }, [clearTimer])

  const endPress = React.useCallback(() => {
    clearTimer()
    const elapsed = Date.now() - pressedAtRef.current
    const remaining = Math.max(0, MIN_FLASH_MS - elapsed)
    if (remaining === 0) {
      setPressed(false)
    } else {
      releaseTimerRef.current = window.setTimeout(() => {
        setPressed(false)
        releaseTimerRef.current = null
      }, remaining)
    }
  }, [clearTimer])

  return { pressed, startPress, endPress }
}

export function TactileButton({
  className,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  onKeyDown,
  onKeyUp,
  disabled,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { pressed, startPress, endPress } = useTactilePress()

  return (
    <Button
      disabled={disabled}
      data-pressed={pressed ? "true" : undefined}
      className={cn(
        "transition-transform duration-100 select-none data-[pressed=true]:scale-95 data-[pressed=true]:bg-accent data-[pressed=true]:text-accent-foreground data-[pressed=true]:ring-2 data-[pressed=true]:ring-ring/40",
        className
      )}
      onPointerDown={(event) => {
        if (!disabled) startPress()
        onPointerDown?.(event)
      }}
      onPointerUp={(event) => {
        endPress()
        onPointerUp?.(event)
      }}
      onPointerCancel={(event) => {
        endPress()
        onPointerCancel?.(event)
      }}
      onPointerLeave={(event) => {
        endPress()
        onPointerLeave?.(event)
      }}
      onKeyDown={(event) => {
        if (!disabled && (event.key === "Enter" || event.key === " ")) {
          startPress()
        }
        onKeyDown?.(event)
      }}
      onKeyUp={(event) => {
        endPress()
        onKeyUp?.(event)
      }}
      {...props}
    />
  )
}
