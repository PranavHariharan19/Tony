import CryptoJS from "crypto-js";
import { DecryptedVaultData, parseDecryptedContent } from "./vault-types";

export interface LinkedVaultItemRef {
  id: string;
  title: string;
}

export interface VaultItemSummary {
  id: string;
  title: string;
  content: string;
  requires_item_password: boolean;
  item_password_hash: string | null;
  created_at: string;
  position?: number | null;
  is_pinned?: boolean | null;
}

const VAULT_TAG_REGEX = /\[Vault:\s*([^\]|]+?)(?:\|([^\]]*))?\]/gi;
export const VAULT_SESSION_UNLOCKED_KEY = "vault_session_unlocked";

export function getVaultEncryptionKey(): string {
  return process.env.NEXT_PUBLIC_ITEM_ENCRYPTION_KEY || "fallback_item_key";
}

export function decryptVaultPayload(encryptedContent: string): DecryptedVaultData | null {
  try {
    const bytes = CryptoJS.AES.decrypt(encryptedContent, getVaultEncryptionKey());
    const originalText = bytes.toString(CryptoJS.enc.Utf8);
    if (!originalText) return null;
    return parseDecryptedContent(originalText);
  } catch {
    return null;
  }
}

export function encryptVaultPayload(payload: unknown): string {
  return CryptoJS.AES.encrypt(JSON.stringify(payload), getVaultEncryptionKey()).toString();
}

export function hashItemPassword(password: string): string {
  return CryptoJS.SHA256(password).toString();
}

export function isVaultSessionUnlocked(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(VAULT_SESSION_UNLOCKED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markVaultSessionUnlocked(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(VAULT_SESSION_UNLOCKED_KEY, "1");
  } catch {}
}

export function buildVaultLinkTag(id: string, title?: string): string {
  const safeId = encodeURIComponent(String(id).trim());
  const safeTitle = title ? encodeURIComponent(title.trim()) : "";
  return safeTitle ? `[Vault: ${safeId}|${safeTitle}]` : `[Vault: ${safeId}]`;
}

export function parseVaultLinks(rawInfo?: string | null): LinkedVaultItemRef[] {
  if (!rawInfo) return [];
  const seen = new Set<string>();
  const results: LinkedVaultItemRef[] = [];

  for (const match of rawInfo.matchAll(VAULT_TAG_REGEX)) {
    const rawId = match[1]?.trim() || "";
    const rawTitle = match[2]?.trim() || "";
    let id = rawId;
    let title = rawTitle;
    try {
      id = decodeURIComponent(rawId);
    } catch {}
    try {
      title = rawTitle ? decodeURIComponent(rawTitle) : "";
    } catch {}

    if (id && !seen.has(id)) {
      seen.add(id);
      results.push({ id, title: title || "Linked Vault Item" });
    }
  }

  return results;
}

export function stripVaultLinkTags(rawInfo?: string | null): string {
  if (!rawInfo) return "";
  return rawInfo
    .replace(VAULT_TAG_REGEX, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function replaceVaultLinksInInfo(
  rawInfo: string | null | undefined,
  links: LinkedVaultItemRef[]
): string {
  const base = stripVaultLinkTags(rawInfo);
  if (links.length === 0) return base;
  const tags = links.map((l) => buildVaultLinkTag(l.id, l.title)).join("\n");
  return base ? `${base}\n${tags}` : tags;
}
