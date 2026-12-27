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

export function cleanRequiredEmail(value: string): string {
  const email = cleanEmail(value);
  if (!email) throw new ConvexError("Email is required");
  return email;
}

const COMMON_PASSWORDS = new Set([
  "password123", "password1234", "1234567890", "qwerty12345", "letmein123",
  "studypulse1", "iloveyou12", "admin12345", "welcome123", "football12",
]);

// Strong password policy, mirrored in lib/account.js for instant UI
// feedback. The server copy is the one that counts.
export function cleanPassword(value: string, email = "", name = ""): string {
  const password = String(value || "");
  if (password.length < 10) throw new ConvexError("Password must be at least 10 characters");
  if (password.length > 128) throw new ConvexError("Password must be 128 characters or fewer");
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes < 3) throw new ConvexError("Password needs at least three of: lowercase, uppercase, number, symbol");
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) throw new ConvexError("That password is too common. Choose a different one");
  const emailLocal = email.split("@")[0]?.toLowerCase();
  if (emailLocal && emailLocal.length >= 4 && lower.includes(emailLocal)) {
    throw new ConvexError("Password must not contain your email name");
  }
  const firstName = name.trim().split(/\s+/)[0]?.toLowerCase();
  if (firstName && firstName.length >= 4 && lower.includes(firstName)) {
    throw new ConvexError("Password must not contain your name");
  }
  return password;
}
