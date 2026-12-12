const vietnamOffsetMs = 7 * 60 * 60 * 1000;

// The admin scheduler uses Vietnam time regardless of the administrator's browser timezone.
export function voucherDateInput(value: string | number) {
  return new Date(new Date(value).getTime() + vietnamOffsetMs).toISOString().slice(0, 16);
}

export function parseVoucherDateInput(value: string) {
  return new Date(`${value}+07:00`);
}
