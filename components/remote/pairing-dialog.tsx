"use client"

import * as React from "react"
import { AlertCircleIcon, KeyRoundIcon, RefreshCwIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@/components/ui/input-otp"
import { Spinner } from "@/components/ui/spinner"
import type { DeviceRuntimeState, SavedDevicePublic } from "@/lib/protocol"

interface PairingDialogProps {
  device: SavedDevicePublic | null
  state: DeviceRuntimeState | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmitCode: (deviceId: string, code: string) => void
  onRetry: (deviceId: string) => void
  onCancel: (deviceId: string) => void
}

const HEX_ONLY = /^[0-9A-Fa-f]*$/

export function PairingDialog({
  device,
  state,
  open,
  onOpenChange,
  onSubmitCode,
  onRetry,
  onCancel,
}: PairingDialogProps) {
  const [code, setCode] = React.useState("")

  if (!device) return null

  const isWaitingForTv = state?.status === "pairing"
  const isAwaitingPin = state?.status === "awaiting_pin"
  const hasError = state?.status === "error" || Boolean(state?.error)

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (code.length !== 6) return
    onSubmitCode(device.id, code)
    setCode("")
  }

  const handleClose = (nextOpen: boolean) => {
    setCode("")
    if (!nextOpen && (isWaitingForTv || isAwaitingPin)) {
      onCancel(device.id)
    }
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pair with {device.name}</DialogTitle>
          <DialogDescription>
            {isAwaitingPin
              ? "Enter the 6-character code shown on your TV screen."
              : isWaitingForTv
                ? `Connecting to ${device.host}… watch your TV screen for the pairing code.`
                : `Pair this web remote with ${device.host} over Wi-Fi.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-2">
          {isWaitingForTv && (
            <div className="flex flex-col items-center justify-center gap-3 py-6 text-center">
              <Spinner className="size-7" />
              <p className="text-sm text-muted-foreground">
                Waiting for {device.name} to display the pairing PIN…
              </p>
            </div>
          )}

          {isAwaitingPin && (
            <form id="tv-pairing-form" onSubmit={handleSubmit}>
              <FieldGroup>
                <Field data-invalid={Boolean(state?.error) || undefined}>
                  <FieldLabel htmlFor="pairing-pin" className="justify-center">
                    TV Pairing Code
                  </FieldLabel>
                  <div className="flex justify-center pt-1">
                    <InputOTP
                      id="pairing-pin"
                      maxLength={6}
                      pattern={HEX_ONLY.source}
                      inputMode="text"
                      autoComplete="one-time-code"
                      autoFocus
                      value={code}
                      onChange={(value) => setCode(value.toUpperCase())}
                      aria-invalid={Boolean(state?.error) || undefined}
                    >
                      <InputOTPGroup>
                        <InputOTPSlot index={0} className="size-11 font-mono text-lg uppercase" />
                        <InputOTPSlot index={1} className="size-11 font-mono text-lg uppercase" />
                        <InputOTPSlot index={2} className="size-11 font-mono text-lg uppercase" />
                      </InputOTPGroup>
                      <InputOTPSeparator />
                      <InputOTPGroup>
                        <InputOTPSlot index={3} className="size-11 font-mono text-lg uppercase" />
                        <InputOTPSlot index={4} className="size-11 font-mono text-lg uppercase" />
                        <InputOTPSlot index={5} className="size-11 font-mono text-lg uppercase" />
                      </InputOTPGroup>
                    </InputOTP>
                  </div>
                  <FieldDescription className="text-center">
                    Hexadecimal characters only (0–9, A–F).
                  </FieldDescription>
                </Field>
              </FieldGroup>
            </form>
          )}

          {hasError && state?.error && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>Pairing Error</AlertTitle>
              <AlertDescription>{state.error}</AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleClose(false)}
          >
            Cancel
          </Button>
          {isAwaitingPin ? (
            <Button
              type="submit"
              form="tv-pairing-form"
              disabled={code.length !== 6}
            >
              <KeyRoundIcon data-icon="inline-start" />
              Confirm PIN
            </Button>
          ) : (
            <Button
              type="button"
              disabled={isWaitingForTv}
              onClick={() => onRetry(device.id)}
            >
              {isWaitingForTv ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCwIcon data-icon="inline-start" />
              )}
              {isWaitingForTv ? "Connecting…" : "Retry Pairing"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
