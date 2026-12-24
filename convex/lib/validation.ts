import { ConvexError } from "convex/values";

export function cleanText(value: string, max: number, label: string, required = false): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (required && !text) throw new ConvexError(`${label} is required`);
  if (text.length > max) throw new ConvexError(`${label} is too long`);
  return text;
}
export function cleanLongText(value: string, max: number, label: string): string {
  const text = value.trim();
  if (text.length > max) throw new ConvexError(`${label} is too long`);
  return text;
}
export function boundedNumber(value: number, min: number, max: number, label: string): number {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new ConvexError(`${label} must be between ${min} and ${max}`);
  }
  return value;
}
export function boundedInt(value: number, min: number, max: number, label: string): number {
  return Math.round(boundedNumber(value, min, max, label));
}
export function cleanCode(value: string): string {
  const code = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new ConvexError("Room codes are 6 characters");
  return code;
}
export function cleanEmail(value?: string): string | undefined {
  if (!value) return undefined;
  const email = value.trim().toLowerCase();
  if (!email) return undefined;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ConvexError("Email looks invalid");
  }
  return email;
}
export function cleanGuestId(value: string): string {
  const id = value.trim();
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(id)) throw new ConvexError("Guest identity is invalid");
  return id;
}
export function cleanGuestToken(value: string): string {
  const token = value.trim();
  if (!/^[A-Za-z0-9_-]{32,160}$/.test(token)) throw new ConvexError("Guest token is invalid");
  return token;
}
