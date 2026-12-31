"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import CryptoJS from "crypto-js";
import {
  getVaultItems,
  getVaultStatus,
  updateVaultItem,
  verifyVault,
} from "@/app/vault/actions";
import {
  VaultItemSummary,
  decryptVaultPayload,
  encryptVaultPayload,
  hashItemPassword,
  isVaultSessionUnlocked,
  markVaultSessionUnlocked,
} from "@/lib/vault-event-link";
import {
  CommonDataEntry,
  DecryptedVaultData,
  TimelineEntry,
  VaultAttachment,
  convertDecryptedToMultiBlocks,
  serializeVaultPayload,
  sortTimelineEntries,
} from "@/lib/vault-types";
import { TimelineViewer } from "@/components/vault-timeline";
import { ChecklistBlock } from "@/components/vault-blocks/checklist-block";
import { LinksBlock } from "@/components/vault-blocks/links-block";
import { TableBlock } from "@/components/vault-blocks/table-block";
import { MultiBlockEditor } from "@/components/vault-blocks/multi-block-editor";

export interface VaultViewerTarget {
  id: string;
  title: string;
}

interface VaultItemViewerModalProps {
  target: VaultViewerTarget | null;
  onClose: () => void;
  onUnpin?: (id: string) => void;
}

const emptySubscribe = () => () => {};

function getTextSecuritySupported(): boolean {
  if (typeof window === "undefined") return true;
  return (
    "webkitTextSecurity" in document.documentElement.style ||
    "-webkit-text-security" in document.documentElement.style
  );
}

function attachClosedByFallback(dialog: HTMLDialogElement) {
  if ("closedBy" in HTMLDialogElement.prototype) return () => {};
  let pressedOutside = false;
  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };
  const onPointerDown = (e: PointerEvent) => {
    pressedOutside = isOutside(e);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (pressedOutside && isOutside(e)) {
      dialog.close();
    }
    pressedOutside = false;
  };
  dialog.addEventListener("pointerdown", onPointerDown);
  dialog.addEventListener("pointerup", onPointerUp);
  return () => {
    dialog.removeEventListener("pointerdown", onPointerDown);
    dialog.removeEventListener("pointerup", onPointerUp);
  };
}

export function VaultItemViewerModal({
  target,
  onClose,
  onUnpin,
}: VaultItemViewerModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const lightboxRef = useRef<HTMLDialogElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
  const [copyFeedback, setCopyFeedback] = useState<"idle" | "copied" | "failed">("idle");
  const isTextSecuritySupported = useSyncExternalStore(
    emptySubscribe,
    getTextSecuritySupported,
    () => true
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Sync dialog open/close with target prop
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (target) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return attachClosedByFallback(dialog);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [target]);

  // Sync nested lightbox dialog open/close with previewMedia
  useEffect(() => {
    const lightbox = lightboxRef.current;
    if (!lightbox) return;

    if (previewMedia) {
      if (!lightbox.open) {
        lightbox.showModal();
      }
      return attachClosedByFallback(lightbox);
    } else if (lightbox.open) {
      lightbox.close();
    }
  }, [previewMedia]);

  async function fetchAndDecryptItem(itemId: string) {
    const res = await getVaultItems();
    if (res.error) {
      setErrorMsg(res.error);
      setStep("error");
      return;
    }

    const found = ((res.items || []) as VaultItemSummary[]).find(
      (i) => i.id === itemId
    );
    if (!found) {
      setVaultItem(null);
      setStep("missing");
      return;
    }

    setVaultItem(found);
    if (found.requires_item_password) {
      setPasswordInput("");
      setShowPassword(false);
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

  async function loadTargetItem(itemId: string) {
    setStep("loading");
    setErrorMsg(null);
    setPasswordInput("");
    setShowPassword(false);
    setDecrypted(null);
    setPreviewMedia(null);
    setCopyFeedback("idle");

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

      await fetchAndDecryptItem(itemId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load Vault item");
      setStep("error");
    }
  }

  useEffect(() => {
    if (!target) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadTargetItem(target.id);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id]);

  async function handleMasterPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordInput || !target) return;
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
        await fetchAndDecryptItem(target.id);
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
      setErrorMsg("Incorrect password");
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

  async function handleCopyContent(text: string) {
    if (!text) return;
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback("copied");
    } catch {
      setCopyFeedback("failed");
    }
    copyTimerRef.current = setTimeout(() => {
      setCopyFeedback("idle");
    }, 2000);
  }

  async function persistStructuredUpdate(
    nextDecrypted: DecryptedVaultData,
    errorLabel: string
  ) {
    if (!vaultItem) return;
    const payload = JSON.parse(serializeVaultPayload(nextDecrypted));
    const encryptedContent = encryptVaultPayload(payload);
    const fd = new FormData();
    fd.append("id", vaultItem.id);
    fd.append("title", vaultItem.title);
    fd.append("content", encryptedContent);
    fd.append("requires_item_password", String(vaultItem.requires_item_password));
    if (vaultItem.requires_item_password && vaultItem.item_password_hash) {
      fd.append("item_password_hash", vaultItem.item_password_hash);
    }

    const res = await updateVaultItem(fd);
    if (res.error) {
      alert(`Failed to save ${errorLabel}: ` + res.error);
      throw new Error(res.error);
    }

    try {
      sessionStorage.removeItem("vault_cached_items");
    } catch {}

    setVaultItem({ ...vaultItem, content: encryptedContent });
    setDecrypted(nextDecrypted);
  }

  async function persistTimelineUpdate(
    updatedEntries: TimelineEntry[],
    updatedCommonDataEntries: CommonDataEntry[],
    errorLabel: string
  ) {
    if (!vaultItem || !decrypted) return;
    await persistStructuredUpdate(
      {
        ...decrypted,
        category: "timeline",
        timelineEntries: updatedEntries,
        commonDataEntries: updatedCommonDataEntries,
      },
      errorLabel
    );
  }

  const galleryImages: VaultAttachment[] = decrypted
    ? (decrypted.category === "timeline"
        ? [
            ...sortTimelineEntries(decrypted.timelineEntries, "asc").flatMap(
              (e) => e.attachments
            ),
            ...decrypted.commonDataEntries.flatMap((e) => e.attachments),
          ]
        : decrypted.category === "multi"
        ? decrypted.blocks.flatMap((b) =>
            b.type === "attachments" ? b.attachments : []
          )
        : decrypted.attachments
      ).filter((att) => att.type.startsWith("image/"))
    : [];

  const currentPreviewIndex = previewMedia
    ? galleryImages.findIndex((a) => a.id === previewMedia.id)
    : -1;

  const isTimeline = step === "ready" && decrypted?.category === "timeline";
  const isWideBlock =
    step === "ready" &&
    (decrypted?.category === "table" || decrypted?.category === "multi");

  const categoryBadge = decrypted
    ? decrypted.category === "timeline"
      ? "⏳ Timeline"
      : decrypted.category === "checklist"
      ? "☑️ Checklist"
      : decrypted.category === "links"
      ? "🔗 Links"
      : decrypted.category === "table"
      ? "📊 Table"
      : decrypted.category === "multi"
      ? "🧩 Multi-Block"
      : decrypted.category === "receipt"
      ? "🧾 Receipt"
      : decrypted.category === "media"
      ? "🖼️ Media"
      : decrypted.category === "document"
      ? "📄 Document"
      : "📝 Note"
    : "";

  const closedByProp = { closedby: "any" } as Record<string, string>;

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        {...closedByProp}
        onClose={() => {
          setPreviewMedia(null);
          onClose();
        }}
        className={`vault-modal m-auto w-[calc(100%-1.5rem)] sm:w-[calc(100%-3rem)] rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-[#17211f]/10 open:flex flex-col ${
          isTimeline
            ? "max-w-6xl h-[88vh] overflow-hidden"
            : isWideBlock
            ? "max-w-4xl max-h-[90vh]"
            : "max-w-xl max-h-[90vh]"
        }`}
      >
        <div className="flex items-start justify-between gap-4 mb-4 pr-8 shrink-0 relative">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#00A19B]/10 text-[#00A19B]">
                {categoryBadge || "📌 Pinned Vault"}
              </span>
              {decrypted &&
                decrypted.category !== "timeline" &&
                decrypted.category !== "multi" &&
                decrypted.attachments.length > 0 && (
                  <span className="text-xs text-gray-400 font-medium">
                    {decrypted.attachments.length} attachment
                    {decrypted.attachments.length !== 1 ? "s" : ""}
                  </span>
                )}
            </div>
            <h1
              id={titleId}
              className="text-2xl font-bold text-[#17211F] truncate"
            >
              {vaultItem?.title || target?.title || "Vault Item"}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="absolute top-0 right-0 text-gray-400 hover:text-black p-1 rounded-full hover:bg-gray-100 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="22"
              height="22"
              fill="currentColor"
              viewBox="0 0 16 16"
            >
              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
            </svg>
          </button>
        </div>

        <div
          className={`flex-1 min-h-0 flex flex-col ${
            isTimeline ? "overflow-hidden" : "overflow-y-auto space-y-4 pr-1"
          }`}
        >
          {step === "loading" && (
            <div className="flex flex-col items-center justify-center py-14 gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#00A19B] border-t-transparent" />
              <p className="text-xs font-semibold text-[#17211f]/60">
                Decrypting Vault item...
              </p>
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
              autoComplete="off"
            >
              {/* Decoy hidden inputs to prevent Chrome autofill heuristics */}
              <div
                style={{
                  position: "absolute",
                  left: "-9999px",
                  opacity: 0,
                  height: 0,
                  width: 0,
                  overflow: "hidden",
                }}
                aria-hidden="true"
              >
                <input type="text" name="fake_user" tabIndex={-1} autoComplete="off" />
                <input type="password" name="fake_pass" tabIndex={-1} autoComplete="off" />
              </div>

              <div className="rounded-2xl bg-[#f7f2ea] border border-[#17211f]/10 p-4">
                <p className="text-sm font-bold text-[#17211F]">
                  {step === "master-password"
                    ? "Enter Vault Master Password"
                    : "Locker Protected"}
                </p>
                <p className="text-xs text-[#17211F]/60 mt-1">
                  {step === "master-password"
                    ? "Unlock your Vault for this session to view pinned items directly in Calendar."
                    : "Enter this locker's password to view its contents."}
                </p>
              </div>

              <div className="relative">
                <input
                  required
                  autoFocus
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  type={
                    isTextSecuritySupported
                      ? "text"
                      : showPassword
                      ? "text"
                      : "password"
                  }
                  placeholder={
                    step === "master-password"
                      ? "Enter master password"
                      : "Enter locker password"
                  }
                  autoComplete="one-time-code"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  aria-autocomplete="none"
                  style={
                    {
                      WebkitTextSecurity: showPassword ? "none" : "disc",
                    } as React.CSSProperties
                  }
                  className={`w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50 pr-10 ${
                    showPassword
                      ? "vault-secure-input-revealed"
                      : "vault-secure-input"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
                      <path d="M10.79 12.912l-1.614-1.615a3.5 3.5 0 0 1-4.474-4.474l-2.06-2.06C.938 6.278 0 8 0 8s3 5.5 8 5.5a7.029 7.029 0 0 0 2.79-.588zM5.21 3.088A7.028 7.028 0 0 1 8 2.5c5 0 8 5.5 8 5.5s-.939 1.721-2.641 3.238l-2.062-2.062a3.5 3.5 0 0 0-4.474-4.474L5.21 3.089z" />
                      <path d="M5.525 7.646a2.5 2.5 0 0 0 2.829 2.829l-2.83-2.829zm4.95.708-2.829-2.83a2.5 2.5 0 0 1 2.829 2.829zm3.171 6-12-12 .708-.708 12 12-.708.708z" />
                    </svg>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
                      <path d="M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z" />
                      <path d="M0 8s3-5.5 8-5.5S16 8 16 8s-3 5.5-8 5.5S0 8 0 8zm8 3.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" />
                    </svg>
                  )}
                </button>
              </div>

              {errorMsg && (
                <p className="text-red-500 text-xs font-bold text-center">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={verifying}
                className="w-full bg-[#00A19B] text-white font-bold py-3 rounded-xl shadow-[0_8px_20px_rgba(0,161,155,0.28)] hover:-translate-y-0.5 transition cursor-pointer disabled:opacity-50"
              >
                {verifying ? "Verifying..." : "Unlock"}
              </button>
            </form>
          )}

          {step === "missing" && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900 space-y-2">
              <p className="font-bold">Vault item not found</p>
              <p className="text-xs text-amber-800/80">
                This locker may have been deleted from your Vault. You can unpin it from Calendar.
              </p>
            </div>
          )}

          {step === "error" && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-700 font-medium">
              {errorMsg || "Unable to load this Vault item."}
            </div>
          )}

          {step === "ready" && decrypted && (
            <>
              {decrypted.category === "timeline" ? (
                <TimelineViewer
                  entries={decrypted.timelineEntries}
                  commonDataEntries={decrypted.commonDataEntries}
                  onPreviewMedia={setPreviewMedia}
                  onQuickAppend={async (newEntry) => {
                    await persistTimelineUpdate(
                      [...decrypted.timelineEntries, newEntry],
                      decrypted.commonDataEntries,
                      "entry"
                    );
                  }}
                  onImportCalendarEvents={async (newEntries) => {
                    if (newEntries.length === 0) return;
                    await persistTimelineUpdate(
                      [...decrypted.timelineEntries, ...newEntries],
                      decrypted.commonDataEntries,
                      "calendar events"
                    );
                  }}
                  onSaveCommonDataEntries={async (nextCommonEntries) => {
                    await persistTimelineUpdate(
                      decrypted.timelineEntries,
                      nextCommonEntries,
                      "common data"
                    );
                  }}
                />
              ) : decrypted.category === "checklist" ? (
                <ChecklistBlock
                  items={decrypted.checklistItems}
                  onChange={(nextItems) => {
                    void persistStructuredUpdate(
                      { ...decrypted, checklistItems: nextItems },
                      "checklist"
                    );
                  }}
                />
              ) : decrypted.category === "links" ? (
                <LinksBlock
                  entries={decrypted.bookmarkEntries}
                  onChange={(nextEntries) => {
                    void persistStructuredUpdate(
                      { ...decrypted, bookmarkEntries: nextEntries },
                      "bookmarks"
                    );
                  }}
                />
              ) : decrypted.category === "table" ? (
                <TableBlock
                  data={decrypted.tableData}
                  exportFilename={vaultItem?.title || target?.title || "vault-table"}
                  onChange={(nextTable) => {
                    void persistStructuredUpdate(
                      { ...decrypted, tableData: nextTable },
                      "table"
                    );
                  }}
                />
              ) : decrypted.category === "multi" ? (
                <MultiBlockEditor
                  blocks={decrypted.blocks}
                  onPreviewMedia={setPreviewMedia}
                  exportPrefix={vaultItem?.title || target?.title || "vault-combo"}
                  onChange={(nextBlocks) => {
                    void persistStructuredUpdate(
                      { ...decrypted, blocks: nextBlocks },
                      "blocks"
                    );
                  }}
                />
              ) : (
                <>
                  {decrypted.text && (
                    <div className="relative bg-gray-50 rounded-2xl p-4 pr-11 text-sm text-gray-800 whitespace-pre-wrap border border-gray-200">
                      {decrypted.text}
                      <span className="absolute right-2 top-2 inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopyContent(decrypted.text)}
                          className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-gray-400 hover:text-black p-1 rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00A19B]"
                          title="Copy content"
                          aria-label="Copy locker content"
                        >
                          {copyFeedback === "copied" ? (
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="16"
                              height="16"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                              className="text-[#00A19B]"
                            >
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          ) : (
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="16"
                              height="16"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <rect x="3" y="7" width="13" height="14" rx="2" ry="2" />
                              <path d="M8 7V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3" />
                            </svg>
                          )}
                        </button>
                        <span
                          role="status"
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md transition-opacity pointer-events-none ${
                            copyFeedback === "idle"
                              ? "opacity-0 sr-only"
                              : copyFeedback === "copied"
                              ? "opacity-100 bg-[#00A19B] text-white"
                              : "opacity-100 bg-red-600 text-white"
                          }`}
                        >
                          {copyFeedback === "copied"
                            ? "Copied"
                            : copyFeedback === "failed"
                            ? "Copy failed"
                            : ""}
                        </span>
                      </span>
                    </div>
                  )}

                  {decrypted.attachments.length > 0 && (
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                        Attached Media &amp; Receipts
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {decrypted.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="bg-gray-50 rounded-2xl p-3 border border-gray-200 flex flex-col justify-between group hover:border-[#00A19B]/40 transition-all"
                          >
                            {att.type.startsWith("image/") ? (
                              <button
                                type="button"
                                onClick={() => setPreviewMedia(att)}
                                className="relative h-36 w-full rounded-xl overflow-hidden bg-gray-200 cursor-pointer group mb-2 text-left"
                              >
                                <img
                                  src={att.dataUrl}
                                  alt={att.name}
                                  className="w-full h-full object-cover transition-transform group-hover:scale-105"
                                />
                                <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1">
                                  🔍 View Full
                                </span>
                              </button>
                            ) : (
                              <div className="h-28 w-full rounded-xl bg-red-50 text-red-600 flex flex-col items-center justify-center gap-1.5 mb-2">
                                <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" fill="currentColor" viewBox="0 0 16 16">
                                  <path d="M14 14V4.5L9.5 0H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2zM9.5 1.5 13 5h-3.5V1.5zM4.5 9h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1zm0 2h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1z" />
                                </svg>
                                <span className="text-xs font-bold uppercase tracking-wider">
                                  PDF Document
                                </span>
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 mt-1">
                              <div className="truncate">
                                <p
                                  className="text-xs font-bold text-gray-800 truncate"
                                  title={att.name}
                                >
                                  {att.name}
                                </p>
                                <p className="text-[10px] text-gray-400 font-medium">
                                  {Math.round(att.size / 1024)} KB
                                </p>
                              </div>

                              <a
                                href={att.dataUrl}
                                download={att.name}
                                className="px-2.5 py-1 rounded-lg bg-white border border-gray-200 hover:border-[#00A19B] text-gray-700 hover:text-[#00A19B] text-xs font-semibold flex items-center gap-1 shadow-sm transition-colors shrink-0"
                              >
                                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                                  <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z" />
                                  <path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z" />
                                </svg>
                                Save
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className="pt-3 mt-3 border-t border-gray-100 flex items-center justify-between gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            {onUnpin && target && (
              <button
                type="button"
                onClick={() => {
                  onUnpin(target.id);
                  dialogRef.current?.close();
                }}
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-100 transition-colors cursor-pointer"
              >
                Unpin from Calendar
              </button>
            )}
            {step === "ready" &&
              decrypted &&
              decrypted.category !== "multi" &&
              decrypted.category !== "timeline" && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !window.confirm(
                        "Convert this locker into a Multi-Block Smart Combo? All existing content will be preserved inside blocks."
                      )
                    ) {
                      return;
                    }
                    void persistStructuredUpdate(
                      {
                        ...decrypted,
                        category: "multi",
                        blocks: convertDecryptedToMultiBlocks(decrypted),
                      },
                      "multi-block conversion"
                    );
                  }}
                  className="rounded-xl border border-[#17211f]/15 bg-[#f7f2ea] px-3 py-2 text-xs font-bold text-[#17211f]/80 hover:border-[#00A19B] hover:text-[#00A19B] transition-colors cursor-pointer"
                >
                  🧩 Convert to Multi-Block
                </button>
              )}
          </div>
          <div className="flex items-center gap-2">
            {target && (
              <Link
                href={`/vault/dashboard?open=${encodeURIComponent(target.id)}`}
                className="rounded-xl border border-[#00A19B]/30 bg-[#00A19B]/10 px-3.5 py-2 text-xs font-bold text-[#00A19B] hover:bg-[#00A19B]/20 transition-colors"
              >
                Open in Vault
              </Link>
            )}
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-xl bg-[#17211F] px-4 py-2 text-xs font-bold text-white hover:bg-black transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </dialog>

      {/* Media Lightbox Dialog */}
      <dialog
        ref={lightboxRef}
        aria-label={previewMedia ? `Image preview: ${previewMedia.name}` : "Image preview"}
        {...closedByProp}
        onClose={() => setPreviewMedia(null)}
        className="vault-lightbox m-auto bg-transparent p-4 max-w-5xl w-full max-h-[95vh] open:flex flex-col items-center justify-center border-0 outline-none"
      >
        {previewMedia && (
          <>
            <div className="fixed top-5 right-5 flex items-center gap-3 z-10">
              <a
                href={previewMedia.dataUrl}
                download={previewMedia.name}
                className="px-4 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center gap-2 backdrop-blur-sm transition-colors"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                  <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z" />
                  <path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z" />
                </svg>
                Download File
              </a>
              <button
                type="button"
                onClick={() => lightboxRef.current?.close()}
                className="h-9 w-9 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Close Preview"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
                  <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
                </svg>
              </button>
            </div>

            <div className="relative flex items-center justify-center max-w-4xl max-h-[82vh]">
              {galleryImages.length > 1 && currentPreviewIndex !== -1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const prevIdx =
                        (currentPreviewIndex - 1 + galleryImages.length) %
                        galleryImages.length;
                      setPreviewMedia(galleryImages[prevIdx]);
                    }}
                    className="absolute left-3 sm:-left-12 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-white/20 hover:bg-white/35 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                    aria-label="Previous image"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
                      <path fillRule="evenodd" d="M11.354 1.646a.5.5 0 0 1 0 .708L5.707 8l5.647 5.646a.5.5 0 0 1-.708.708l-6-6a.5.5 0 0 1 0-.708l6-6a.5.5 0 0 1 .708 0z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx =
                        (currentPreviewIndex + 1) % galleryImages.length;
                      setPreviewMedia(galleryImages[nextIdx]);
                    }}
                    className="absolute right-3 sm:-right-12 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-white/20 hover:bg-white/35 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                    aria-label="Next image"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
                      <path fillRule="evenodd" d="M4.646 1.646a.5.5 0 0 1 .708 0l6 6a.5.5 0 0 1 0 .708l-6 6a.5.5 0 0 1-.708-.708L10.293 8 4.646 2.354a.5.5 0 0 1 0-.708z" />
                    </svg>
                  </button>
                </>
              )}
              <img
                src={previewMedia.dataUrl}
                alt={previewMedia.name}
                className="max-w-full max-h-[80vh] object-contain rounded-2xl shadow-2xl"
              />
            </div>

            {galleryImages.length > 1 && currentPreviewIndex !== -1 && (
              <div className="mt-3 text-xs font-bold text-white/80">
                {currentPreviewIndex + 1} / {galleryImages.length} — {previewMedia.name}
              </div>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
