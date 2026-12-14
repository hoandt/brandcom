"use client"

import { Input } from "@/components/ui/input"

type OtpCodeInputProps = {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder: string
  invalid?: boolean
  disabled?: boolean
}

const OTP_LENGTH = 6

export function OtpCodeInput({
  value,
  onChange,
  label,
  placeholder,
  invalid = false,
  disabled = false,
}: OtpCodeInputProps) {
  return (
    <Input
      type="text"
      value={value}
      onChange={(event) => onChange(event.currentTarget.value.replace(/\D/g, "").slice(0, OTP_LENGTH))}
      onPaste={(event) => {
        event.preventDefault()
        onChange(event.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH))
      }}
      inputMode="numeric"
      autoComplete="one-time-code"
      enterKeyHint="done"
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={invalid}
      disabled={disabled}
      autoFocus
      className="rounded-sm tabular-nums"
    />
  )
}
