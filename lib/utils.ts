import crypto from "crypto";

export function id(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function normalizePhone(value: string) {
  return value.replace(/[^\d]/g, "");
}

export function isValidPhone(value: string) {
  const phone = normalizePhone(value);
  return /^1\d{10}$/.test(phone) || /^\d{8,15}$/.test(phone);
}

export function eventComputedStatus(event: {
  startsAt: string;
  endsAt: string;
  manualStatus: "active" | "paused" | "ended" | "archived";
}) {
  if (event.manualStatus === "archived") return "ended";
  if (event.manualStatus === "paused") return "paused";
  if (event.manualStatus === "ended") return "ended";
  const now = Date.now();
  if (now < new Date(event.startsAt).getTime()) return "not_started";
  if (now > new Date(event.endsAt).getTime()) return "ended";
  return "active";
}

export function toLocalDatetimeValue(date: Date) {
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
}
