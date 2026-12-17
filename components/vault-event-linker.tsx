"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from "react";
import Link from "next/link";
import CryptoJS from "crypto-js";
import { getVaultItems, getVaultStatus, verifyVault } from "@/app/vault/actions";
import {
  LinkedVaultItemRef,
  VaultItemSummary,
  decryptVaultPayload,
  hashItemPassword,
  isVaultSessionUnlocked,
  markVaultSessionUnlocked,
} from "@/lib/vault-event-link";
import { DecryptedVaultData, VaultAttachment, sortTimelineEntries } from "@/lib/vault-types";
import { TimelineTrack } from "@/components/vault-timeline";

interface VaultLinkSelectorModalProps {
  isOpen: boolean;
  linkedItems: LinkedVaultItemRef[];
  onChange: (nextLinks: LinkedVaultItemRef[]) => void;
  onClose: () => void;
}

export function VaultLinkSelectorModal({
  isOpen,
  linkedItems,
  onChange,
  onClose,
}: VaultLinkSelectorModalProps) {
  const [vaultItems, setVaultItems] = useState<VaultItemSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    const load = async () => {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      setError(null);

      try {
        const res = await getVaultItems();
        if (!active) return;
        if (res.error) {
          setError(res.error);
          setVaultItems([]);
        } else {
          setVaultItems((res.items || []) as VaultItemSummary[]);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load Vault items");
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const linkedIdSet = new Set(linkedItems.map((l) => l.id));
  const filtered = vaultItems.filter((item) =>
    item.title.toLowerCase().includes(search.trim().toLowerCase())
  );

  function toggleItem(item: VaultItemSummary) {
    if (linkedIdSet.has(item.id)) {
      onChange(linkedItems.filter((l) => l.id !== item.id));
    } else {
      onChange([...linkedItems, { id: item.id, title: item.title }]);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#f7f2ea] border border-[#17211f]/15 rounded-3xl p-6 w-full max-w-md shadow-2xl flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#17211f]/10">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
              Optional Vault Link
            </p>
            <h3 className="text-lg font-bold text-[#17211f] mt-0.5">
              Link Vault Items to Event
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#17211f]/50 hover:text-[#17211f] hover:bg-black/5 transition-colors cursor-pointer"
            aria-label="Close Vault selector"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
            </svg>
          </button>
        </div>

        <div className="mt-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vault lockers by title..."
            className="w-full rounded-xl border border-[#17211f]/15 bg-white/80 px-3.5 py-2.5 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
        </div>

        <div className="flex-1 overflow-y-auto mt-3 space-y-2 pr-1 min-h-[160px]">
          {loading ? (
            <div className="flex items-center justify-center py-10">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#00A19B] border-t-transparent" />
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-[#e06a67]/30 bg-[#e06a67]/10 p-4 text-xs font-semibold text-[#b24845]">
              {error}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-10 text-xs font-medium text-[#17211f]/60">
              {vaultItems.length === 0 ? (
                <div className="space-y-2">
                  <p>No items in your Vault yet.</p>
                  <Link
                    href="/vault"
                    className="inline-block text-[#00A19B] font-bold hover:underline"
                  >
                    Open Vault to create one
                  </Link>
                </div>
              ) : (
                "No vault items match your search."
              )}
            </div>
          ) : (
            filtered.map((item) => {
              const isLinked = linkedIdSet.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleItem(item)}
                  className={`w-full text-left flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 transition-all cursor-pointer ${
                    isLinked
                      ? "border-[#00A19B] bg-[#00A19B]/10 shadow-xs"
                      : "border-[#17211f]/10 bg-white/75 hover:border-[#00A19B]/40 hover:bg-white"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {item.requires_item_password && (
                        <span className="text-xs" title="Item-password protected">
                          🔒
                        </span>
                      )}
                      <span className="text-sm font-bold text-[#17211f] truncate">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#17211f]/50 font-medium mt-0.5">
                      Created {new Date(item.created_at).toLocaleDateString("en-GB")}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      isLinked
                        ? "bg-[#00A19B] text-white"
                        : "bg-[#17211f]/5 text-[#17211f]/65"
                    }`}
                  >
                    {isLinked ? "Linked ✓" : "Link"}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="pt-3 mt-3 border-t border-[#17211f]/10 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold text-[#17211f]/60">
            {linkedItems.length} {linkedItems.length === 1 ? "item" : "items"} linked
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#00A19B] px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#008984] transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

interface VaultLinkedItemPreviewModalProps {
  linkedRef: LinkedVaultItemRef | null;
  onClose: () => void;
  onUnlink: (vaultItemId: string) => void;
}

export function VaultLinkedItemPreviewModal({
  linkedRef,
  onClose,
  onUnlink,
}: VaultLinkedItemPreviewModalProps) {
  const [step, setStep] = useState<
    "loading" | "master-password" | "item-password" | "ready" | "missing" | "error"
  >("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [vaultItem, setVaultItem] = useState<VaultItemSummary | null>(null);
  const [decrypted, setDecrypted] = useState<DecryptedVaultData | null>(null);
  const [previewMedia, setPreviewMedia] = useState<VaultAttachment | null>(null);
  const [copied, setCopied] = useState(false);

  async function loadTargetItem() {
    if (!linkedRef) return;
    setStep("loading");
    setErrorMsg(null);
    setPasswordInput("");
    setDecrypted(null);

    try {
      const statusRes = await getVaultStatus();
      if (statusRes.status === "unauthorized") {
        setErrorMsg("Please sign in again to access Vault items.");
        setStep("error");
        return;
      }

      if (statusRes.status === "ready" && !isVaultSessionUnlocked()) {
        setStep("master-password");
        return;
      }

      await fetchAndDecryptItem();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load linked item");
      setStep("error");
    }
  }

  async function fetchAndDecryptItem() {
    if (!linkedRef) return;
    const res = await getVaultItems();
    if (res.error) {
      setErrorMsg(res.error);
      setStep("error");
      return;
    }

    const found = ((res.items || []) as VaultItemSummary[]).find(
      (i) => i.id === linkedRef.id
    );
    if (!found) {
      setVaultItem(null);
      setStep("missing");
      return;
    }

    setVaultItem(found);
    if (found.requires_item_password) {
      setPasswordInput("");
      setStep("item-password");
      return;
    }

    const parsed = decryptVaultPayload(found.content);
    if (!parsed) {
      setErrorMsg("Could not decrypt this Vault item.");
      setStep("error");
      return;
    }
    setDecrypted(parsed);
    setStep("ready");
  }

  useEffect(() => {
    if (!linkedRef) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadTargetItem();
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedRef?.id]);

  if (!linkedRef) return null;

  async function handleMasterPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordInput) return;
    setVerifying(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append("password", CryptoJS.SHA256(passwordInput).toString());
      const res = await verifyVault(fd);
      if (res?.error) {
        setErrorMsg(res.error);
      } else {
        markVaultSessionUnlocked();
        setPasswordInput("");
        await fetchAndDecryptItem();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setVerifying(false);
    }
  }

  function handleItemPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!vaultItem || !passwordInput) return;
    setErrorMsg(null);

    if (hashItemPassword(passwordInput) !== vaultItem.item_password_hash) {
      setErrorMsg("Incorrect locker password");
      return;
    }

    const parsed = decryptVaultPayload(vaultItem.content);
    if (!parsed) {
      setErrorMsg("Could not decrypt this Vault item.");
      setStep("error");
      return;
    }
    setDecrypted(parsed);
    setPasswordInput("");
    setStep("ready");
  }

  const categoryLabel = decrypted
    ? decrypted.category === "timeline"
      ? "⏳ Timeline"
      : decrypted.category === "receipt"
      ? "🧾 Receipt"
      : decrypted.category === "media"
      ? "🖼️ Media"
      : decrypted.category === "document"
      ? "📄 Document"
      : "📝 Note"
    : "";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`bg-white border border-[#17211f]/10 rounded-3xl p-6 w-full shadow-2xl flex flex-col max-h-[86vh] ${
          decrypted?.category === "timeline" ? "max-w-3xl" : "max-w-lg"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#00A19B]/10 text-[#00A19B]">
                Linked Vault Item
              </span>
              {categoryLabel && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-700">
                  {categoryLabel}
                </span>
              )}
            </div>
            <h3 className="text-xl font-bold text-[#17211F] mt-1.5 truncate">
              {vaultItem?.title || linkedRef.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-black hover:bg-gray-100 transition-colors cursor-pointer"
            aria-label="Close Vault preview"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
            </svg>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto py-4 space-y-4">
          {step === "loading" && (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#00A19B] border-t-transparent" />
              <p className="text-xs font-semibold text-[#17211f]/60">Decrypting Vault item...</p>
            </div>
          )}

          {(step === "master-password" || step === "item-password") && (
            <form
              onSubmit={
                step === "master-password"
                  ? handleMasterPasswordSubmit
                  : handleItemPasswordSubmit
              }
              className="space-y-4 py-2"
            >
              <div className="rounded-2xl bg-[#f7f2ea] border border-[#17211f]/10 p-4">
                <p className="text-sm font-bold text-[#17211F]">
                  {step === "master-password"
                    ? "Enter Vault Master Password"
                    : "Enter Locker Item Password"}
                </p>
                <p className="text-xs text-[#17211F]/60 mt-1">
                  {step === "master-password"
                    ? "Unlock your Vault for this session to view linked items directly in Calendar."
                    : "This locker has an extra item-level password lock."}
                </p>
              </div>

              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  autoFocus
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Password..."
                  className="w-full rounded-xl border border-[#17211f]/15 bg-gray-50 px-4 py-3 pr-16 text-sm text-[#17211F] focus:border-[#00A19B] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#00A19B] cursor-pointer"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>

              {errorMsg && (
                <p className="text-xs font-bold text-red-600">{errorMsg}</p>
              )}

              <button
                type="submit"
                disabled={verifying}
                className="w-full rounded-xl bg-[#00A19B] py-3 text-sm font-bold text-white shadow-sm hover:bg-[#008984] transition-colors cursor-pointer disabled:opacity-50"
              >
                {verifying ? "Verifying..." : "Unlock & View"}
              </button>
            </form>
          )}

          {step === "missing" && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900 space-y-2">
              <p className="font-bold">Vault item not found</p>
              <p className="text-xs text-amber-800/80">
                This item may have been deleted from your Vault. You can unlink it from this event.
              </p>
            </div>
          )}

          {step === "error" && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-700 font-medium">
              {errorMsg || "Unable to load linked Vault item."}
            </div>
          )}

          {step === "ready" && decrypted && (
            <div className="space-y-4">
              {decrypted.category === "timeline" ? (
                <TimelineTrack
                  entries={sortTimelineEntries(decrypted.timelineEntries, "asc")}
                  onPreviewMedia={setPreviewMedia}
                  singleColumnImages
                />
              ) : (
                <>
                  {decrypted.text && (
                    <div className="relative bg-gray-50 rounded-2xl p-4 pr-14 text-sm text-gray-800 whitespace-pre-wrap border border-gray-200">
                      {decrypted.text}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(decrypted.text);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1800);
                          } catch {}
                        }}
                        className="absolute right-2.5 top-2.5 px-2 py-1 rounded-lg bg-white border border-gray-200 text-[11px] font-bold text-[#00A19B] hover:bg-[#00A19B]/10 cursor-pointer"
                      >
                        {copied ? "Copied" : "Copy"}
                      </button>
                    </div>
                  )}

                  {decrypted.attachments.length > 0 && (
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                        Attachments ({decrypted.attachments.length})
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {decrypted.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="bg-gray-50 rounded-2xl p-3 border border-gray-200 flex flex-col justify-between gap-2"
                          >
                            {att.type.startsWith("image/") ? (
                              <div
                                onClick={() => setPreviewMedia(att)}
                                className="relative h-32 w-full rounded-xl overflow-hidden bg-gray-200 cursor-pointer"
                              >
                                <img
                                  src={att.dataUrl}
                                  alt={att.name}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            ) : (
                              <div className="h-20 w-full rounded-xl bg-[#00A19B]/10 text-[#00A19B] flex items-center justify-center text-xs font-bold">
                                📄 Document
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-gray-800 truncate">
                                {att.name}
                              </span>
                              <a
                                href={att.dataUrl}
                                download={att.name}
                                className="text-xs font-bold text-[#00A19B] hover:underline shrink-0"
                              >
                                Download
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              onUnlink(linkedRef.id);
              onClose();
            }}
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-100 transition-colors cursor-pointer"
          >
            Unlink from Event
          </button>
          <div className="flex items-center gap-2">
            <Link
              href={`/vault/dashboard?open=${encodeURIComponent(linkedRef.id)}`}
              className="rounded-xl border border-[#00A19B]/30 bg-[#00A19B]/10 px-3.5 py-2 text-xs font-bold text-[#00A19B] hover:bg-[#00A19B]/20 transition-colors"
            >
              Open in Vault
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[#17211F] px-4 py-2 text-xs font-bold text-white hover:bg-black transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {previewMedia && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setPreviewMedia(null);
          }}
        >
          <img
            src={previewMedia.dataUrl}
            alt={previewMedia.name}
            className="max-w-full max-h-[88vh] object-contain rounded-xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
