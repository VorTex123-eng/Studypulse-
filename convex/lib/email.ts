// StudyPulse account email: one small provider abstraction for email
// verification and password reset. Resend and Brevo are supported.
// Keys live only in Convex deployment environment variables. They are
// never read from the browser, never returned to the client, and never
// copied from another product. With no provider configured the caller
// gets configured:false and must say plainly that no email was sent.

export type EmailProvider = "resend" | "brevo";

export interface EmailConfig {
  provider: EmailProvider;
  apiKey: string;
  fromName: string;
  fromEmail: string;
  appUrl: string;
}

export interface EmailMessage {
  toEmail: string;
  toName?: string;
  subject: string;
  text: string;
  html: string;
}

type Env = Record<string, string | undefined>;

const DEFAULT_APP_URL = "https://studypulse-khaki.vercel.app";

export function parseSender(value: string): { name: string; email: string } | null {
  const raw = String(value || "").trim();
  const match = raw.match(/^(.*?)\s*<([^<>\s]+@[^<>\s]+\.[^<>\s]+)>$/);
  if (match) {
    return { name: match[1].replace(/^"|"$/g, "").trim() || "StudyPulse", email: match[2].trim() };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return { name: "StudyPulse", email: raw };
  return null;
}

export function emailConfig(env: Env = process.env as Env): EmailConfig | null {
  const from = parseSender(env.STUDYPULSE_EMAIL_FROM || "");
  if (!from) return null;
  const wanted = String(env.STUDYPULSE_EMAIL_PROVIDER || "").trim().toLowerCase();
  const resendKey = String(env.RESEND_API_KEY || "").trim();
  const brevoKey = String(env.BREVO_API_KEY || "").trim();
  let provider: EmailProvider | null = null;
  let apiKey = "";
  if (wanted === "resend" || (!wanted && resendKey)) {
    provider = "resend";
    apiKey = resendKey;
  } else if (wanted === "brevo" || (!wanted && brevoKey)) {
    provider = "brevo";
    apiKey = brevoKey;
  }
  if (!provider || !apiKey) return null;
  const appUrl = String(env.STUDYPULSE_APP_URL || DEFAULT_APP_URL).trim().replace(/\/+$/, "");
  if (!/^https:\/\/[^\s/]+/.test(appUrl)) return null;
  return { provider, apiKey, fromName: from.name, fromEmail: from.email, appUrl };
}

export function emailConfigured(env: Env = process.env as Env): boolean {
  return emailConfig(env) !== null;
}

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function firstName(name?: string): string {
  const first = String(name || "").trim().split(/\s+/)[0];
  return first || "there";
}

function htmlShell(lines: string[], link: string, buttonLabel: string): string {
  const paragraphs = lines.map((line) => `<p style="margin:0 0 14px">${escapeHtml(line)}</p>`).join("");
  return [
    '<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.55;color:#171719;max-width:560px;margin:0 auto;padding:24px">',
    '<p style="font-weight:700;font-size:20px;margin:0 0 18px">StudyPulse</p>',
    paragraphs,
    `<p style="margin:22px 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#171719;color:#d7fb6e;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:999px">${escapeHtml(buttonLabel)}</a></p>`,
    `<p style="font-size:13px;color:#55555c;word-break:break-all">Or open this link: ${escapeHtml(link)}</p>`,
    "</div>",
  ].join("");
}

export function verificationEmail(name: string, link: string): Omit<EmailMessage, "toEmail" | "toName"> {
  const lines = [
    `Hi ${firstName(name)},`,
    "Thanks for creating your StudyPulse account. Confirm this email so we know it is really yours.",
    "The link works once and expires in 24 hours. You can keep using StudyPulse before you confirm.",
    "If you did not create this account, ignore this email.",
  ];
  return {
    subject: "Confirm your StudyPulse email",
    text: [...lines.slice(0, 2), "", link, "", ...lines.slice(2)].join("\n"),
    html: htmlShell(lines, link, "Confirm my email"),
  };
}

export function passwordResetEmail(name: string, link: string): Omit<EmailMessage, "toEmail" | "toName"> {
  const lines = [
    `Hi ${firstName(name)},`,
    "You asked to reset your StudyPulse password. Use the link below within 30 minutes.",
    "The link works once. After you reset, other devices will be signed out.",
    "If you did not ask for this, ignore this email. Your password stays the same.",
  ];
  return {
    subject: "Reset your StudyPulse password",
    text: [...lines.slice(0, 2), "", link, "", ...lines.slice(2)].join("\n"),
    html: htmlShell(lines, link, "Reset my password"),
  };
}

export type FetchLike = (url: string, init: any) => Promise<{ ok: boolean; status: number }>;

export const EMAIL_SEND_TIMEOUT_MS = 10_000;

export async function sendEmail(
  config: EmailConfig,
  message: EmailMessage,
  fetchImpl: FetchLike = globalThis.fetch as FetchLike,
  timeoutMs: number = EMAIL_SEND_TIMEOUT_MS,
): Promise<void> {
  // A hung provider must not hang signup or reset with it. The abort
  // signal bounds the whole request; callers treat a timeout exactly
  // like any other provider failure (no false "sent").
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: { ok: boolean; status: number };
  try {
  if (config.provider === "resend") {
    response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      signal: controller.signal,
      headers: { authorization: `Bearer ${config.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: `${config.fromName} <${config.fromEmail}>`,
        to: [message.toEmail],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });
  } else {
    response = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal: controller.signal,
      headers: { "api-key": config.apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: config.fromName, email: config.fromEmail },
        to: [{ email: message.toEmail, ...(message.toName ? { name: message.toName } : {}) }],
        subject: message.subject,
        textContent: message.text,
        htmlContent: message.html,
      }),
    });
  }
  } catch (error: any) {
    if (controller.signal.aborted) {
      throw new Error("Email provider timed out");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    // Status only. Provider bodies can echo addresses or request data,
    // so they never reach logs or the client.
    throw new Error(`Email provider rejected the message (status ${response.status})`);
  }
}
