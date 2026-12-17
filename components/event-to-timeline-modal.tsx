"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CryptoJS from "crypto-js";
import {
  createVaultItem,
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
import { stripEventMetadataTags } from "@/lib/sports-event";
import {
  CommonDataEntry,
  TimelineEntry,
  VaultAttachment,
  buildTimelineEntryFromDraft,
  fileToDataUrl,
  formatTimelineDate,
  isValidDisplayDate,
} from "@/lib/vault-types";

export interface CalendarEventForTimeline {
  id: string | number;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string;
  additionalInformation?: string;
  status?: string;
}

interface TimelineVaultCandidate {
  item: VaultItemSummary;
  category: "timeline" | "locked-unknown" | "other";
  entryCount: number;
  timelineEntries: TimelineEntry[];
  commonDataEntries: CommonDataEntry[];
  legacyText: string;
  legacyAttachments: VaultAttachment[];
}

interface EventToTimelineModalProps {
  event: CalendarEventForTimeline | null;
  onClose: () => void;
}

export function EventToTimelineModal({ event, onClose }: EventToTimelineModalProps) {
  const [step, setStep] = useState<
    "loading" | "needs-setup" | "master-password" | "select" | "item-password" | "success" | "error"
  >("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [masterPassword, setMasterPassword] = useState("");
  const [showMasterPassword, setShowMasterPassword] = useState(false);
  const [verifyingMaster, setVerifyingMaster] = useState(false);

  const [candidates, setCandidates] = useState<TimelineVaultCandidate[]>([]);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [selectedVaultId, setSelectedVaultId] = useState<string>("");
  const [newVaultTitle, setNewVaultTitle] = useState("");
  const [newVaultPassword, setNewVaultPassword] = useState("");
  const [showNewVaultPassword, setShowNewVaultPassword] = useState(false);

  const [itemPasswordInput, setItemPasswordInput] = useState("");
  const [pendingLockedCandidate, setPendingLockedCandidate] = useState<TimelineVaultCandidate | null>(null);

  const [entryDate, setEntryDate] = useState("");
  const [entryTime, setEntryTime] = useState("");
  const [entryTitle, setEntryTitle] = useState("");
  const [entryText, setEntryText] = useState("");
  const [entryAttachments, setEntryAttachments] = useState<VaultAttachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedVaultId, setSavedVaultId] = useState<string | null>(null);
  const [savedVaultTitle, setSavedVaultTitle] = useState<string>("");

  async function loadTimelineVaults() {
    setStep("loading");
    setErrorMsg(null);
    try {
      const statusRes = await getVaultStatus();
      if (statusRes.status === "unauthorized") {
        setErrorMsg("Please sign in again to access Vault.");
        setStep("error");
        return;
      }
      if (statusRes.status === "needs_setup") {
        setStep("needs-setup");
        return;
      }
      if (statusRes.status === "ready" && !isVaultSessionUnlocked()) {
        setStep("master-password");
        return;
      }
      await fetchAndClassifyVaults();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load Vault");
      setStep("error");
    }
  }

  async function fetchAndClassifyVaults() {
    const res = await getVaultItems();
    if (res.error) {
      setErrorMsg(res.error);
      setStep("error");
      return;
    }

    const rawItems = (res.items || []) as VaultItemSummary[];
    const classified: TimelineVaultCandidate[] = [];

    for (const item of rawItems) {
      if (item.requires_item_password) {
        classified.push({
          item,
          category: "locked-unknown",
          entryCount: 0,
          timelineEntries: [],
          commonDataEntries: [],
          legacyText: "",
          legacyAttachments: [],
        });
        continue;
      }

      const parsed = decryptVaultPayload(item.content);
      if (!parsed) continue;
      if (parsed.category === "timeline") {
        classified.push({
          item,
          category: "timeline",
          entryCount: parsed.timelineEntries.length,
          timelineEntries: parsed.timelineEntries,
          commonDataEntries: parsed.commonDataEntries,
          legacyText: parsed.text,
          legacyAttachments: parsed.attachments,
        });
      }
    }

    setCandidates(classified);
    const unlockedTimelines = classified.filter((c) => c.category === "timeline");
    if (unlockedTimelines.length > 0) {
      setMode("existing");
      setSelectedVaultId(unlockedTimelines[0].item.id);
    } else if (classified.length > 0) {
      setMode("existing");
      setSelectedVaultId(classified[0].item.id);
    } else {
      setMode("new");
    }
    setStep("select");
  }

  useEffect(() => {
    if (!event) return;
    let active = true;

    void Promise.resolve().then(() => {
      if (!active) return;
      setEntryDate(formatTimelineDate(event.date));
      setEntryTime(event.time || "");
      setEntryTitle(event.title);
      setEntryText(stripEventMetadataTags(event.additionalInformation));
      setEntryAttachments([]);
      setNewVaultTitle("");
      setNewVaultPassword("");
      setMasterPassword("");
      setItemPasswordInput("");
      setPendingLockedCandidate(null);
      setSavedVaultId(null);
      setSavedVaultTitle("");
      void loadTimelineVaults();
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?.id]);

  if (!event) return null;

  async function handleMasterPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!masterPassword) return;
    setVerifyingMaster(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append("password", CryptoJS.SHA256(masterPassword).toString());
      const res = await verifyVault(fd);
      if (res?.error) {
        setErrorMsg(res.error);
      } else {
        markVaultSessionUnlocked();
        setMasterPassword("");
        await fetchAndClassifyVaults();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setVerifyingMaster(false);
    }
  }

  async function handleAttachmentUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      const added: VaultAttachment[] = [];
      for (let i = 0; i < files.length; i++) {
        added.push(await fileToDataUrl(files[i]));
      }
      setEntryAttachments((prev) => [...prev, ...added]);
    } catch {
      setErrorMsg("Failed to attach file.");
    } finally {
      setIsUploading(false);
    }
  }

  async function saveToVaultCandidate(candidate: TimelineVaultCandidate) {
    const newEntry = buildTimelineEntryFromDraft({
      date: entryDate,
      time: entryTime,
      title: entryTitle,
      text: entryText,
      attachments: entryAttachments,
    });

    const payload = {
      version: 3,
      text: candidate.legacyText,
      category: "timeline",
      attachments: candidate.legacyAttachments,
      timelineEntries: [...candidate.timelineEntries, newEntry],
      commonDataEntries: candidate.commonDataEntries,
    };

    const encrypted = encryptVaultPayload(payload);
    const fd = new FormData();
    fd.append("id", candidate.item.id);
    fd.append("title", candidate.item.title);
    fd.append("content", encrypted);
    fd.append("requires_item_password", String(candidate.item.requires_item_password));
    if (candidate.item.requires_item_password && candidate.item.item_password_hash) {
      fd.append("item_password_hash", candidate.item.item_password_hash);
    }

    const res = await updateVaultItem(fd);
    if (res.error) {
      throw new Error(res.error);
    }
    try {
      sessionStorage.removeItem("vault_cached_items");
    } catch {}
    setSavedVaultId(candidate.item.id);
    setSavedVaultTitle(candidate.item.title);
    setStep("success");
  }

  async function handleSaveClick(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!isValidDisplayDate(entryDate)) {
      setErrorMsg("Please enter a valid date in dd/mm/yyyy format.");
      return;
    }

    if (!entryTitle.trim() && !entryText.trim() && entryAttachments.length === 0) {
      setErrorMsg("Please provide a title, notes, or attachment for the timeline entry.");
      return;
    }

    if (mode === "new") {
      if (!newVaultTitle.trim()) {
        setErrorMsg("Please enter a name for the new Timeline Vault.");
        return;
      }

      setIsSaving(true);
      try {
        const newEntry = buildTimelineEntryFromDraft({
          date: entryDate,
          time: entryTime,
          title: entryTitle,
          text: entryText,
          attachments: entryAttachments,
        });

        const payload = {
          version: 3,
          text: "",
          category: "timeline",
          attachments: [],
          timelineEntries: [newEntry],
          commonDataEntries: [],
        };

        const encrypted = encryptVaultPayload(payload);
        const requiresPassword = Boolean(newVaultPassword);
        const passwordHash = requiresPassword ? hashItemPassword(newVaultPassword) : null;

        const fd = new FormData();
        fd.append("title", newVaultTitle.trim());
        fd.append("content", encrypted);
        fd.append("requires_item_password", String(requiresPassword));
        if (passwordHash) {
          fd.append("item_password_hash", passwordHash);
        }

        const res = await createVaultItem(fd);
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          try {
            sessionStorage.removeItem("vault_cached_items");
          } catch {}
          setSavedVaultId(res.item?.id || null);
          setSavedVaultTitle(newVaultTitle.trim());
          setStep("success");
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to create Timeline Vault");
      } finally {
        setIsSaving(false);
      }
      return;
    }

    const chosen = candidates.find((c) => c.item.id === selectedVaultId);
    if (!chosen) {
      setErrorMsg("Select a Timeline Vault or create a new one.");
      return;
    }

    if (chosen.category === "locked-unknown") {
      setPendingLockedCandidate(chosen);
      setItemPasswordInput("");
      setStep("item-password");
      return;
    }

    setIsSaving(true);
    try {
      await saveToVaultCandidate(chosen);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to add event to Timeline Vault");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleUnlockAndSaveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingLockedCandidate || !itemPasswordInput) return;
    setErrorMsg(null);

    if (hashItemPassword(itemPasswordInput) !== pendingLockedCandidate.item.item_password_hash) {
      setErrorMsg("Incorrect locker password.");
      return;
    }

    const parsed = decryptVaultPayload(pendingLockedCandidate.item.content);
    if (!parsed) {
      setErrorMsg("Could not decrypt this Vault item.");
      return;
    }
    if (parsed.category !== "timeline") {
      setErrorMsg("This locked locker is not a Timeline Vault. Please choose a Timeline Vault or create a new one.");
      return;
    }

    setIsSaving(true);
    try {
      await saveToVaultCandidate({
        item: pendingLockedCandidate.item,
        category: "timeline",
        entryCount: parsed.timelineEntries.length,
        timelineEntries: parsed.timelineEntries,
        commonDataEntries: parsed.commonDataEntries,
        legacyText: parsed.text,
        legacyAttachments: parsed.attachments,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save to Timeline Vault");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#f7f2ea] border border-[#17211f]/15 rounded-3xl p-6 w-full max-w-lg shadow-2xl flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#17211f]/10">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
              Calendar → Timeline Vault
            </p>
            <h3 className="text-lg font-bold text-[#17211f] mt-0.5">
              Add Event to Timeline Vault
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#17211f]/50 hover:text-[#17211f] hover:bg-black/5 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
            </svg>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto py-4 space-y-4 pr-1">
          {step === "loading" && (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#00A19B] border-t-transparent" />
              <p className="text-xs font-semibold text-[#17211f]/60">Loading Timeline Vaults...</p>
            </div>
          )}

          {step === "needs-setup" && (
            <div className="rounded-2xl bg-white/80 border border-[#17211f]/10 p-5 text-center space-y-3">
              <p className="text-sm font-bold text-[#17211f]">Set up your Vault first</p>
              <p className="text-xs text-[#17211f]/60">
                Create a Vault master password before saving calendar events into Timeline Vaults.
              </p>
              <Link
                href="/vault"
                className="inline-block rounded-xl bg-[#00A19B] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#008984]"
              >
                Open Vault Setup
              </Link>
            </div>
          )}

          {step === "master-password" && (
            <form onSubmit={handleMasterPasswordSubmit} className="space-y-4">
              <div className="rounded-2xl bg-white/80 border border-[#17211f]/10 p-4">
                <p className="text-sm font-bold text-[#17211f]">Unlock Vault to Continue</p>
                <p className="text-xs text-[#17211f]/60 mt-1">
                  Enter your Vault master password once for this session to pick a Timeline Vault.
                </p>
              </div>
              <div className="relative">
                <input
                  type={showMasterPassword ? "text" : "password"}
                  autoFocus
                  required
                  value={masterPassword}
                  onChange={(e) => setMasterPassword(e.target.value)}
                  placeholder="Master password..."
                  className="w-full rounded-xl border border-[#17211f]/15 bg-white px-4 py-3 pr-16 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowMasterPassword(!showMasterPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#00A19B] cursor-pointer"
                >
                  {showMasterPassword ? "Hide" : "Show"}
                </button>
              </div>
              {errorMsg && <p className="text-xs font-bold text-red-600">{errorMsg}</p>}
              <button
                type="submit"
                disabled={verifyingMaster}
                className="w-full rounded-xl bg-[#00A19B] py-3 text-sm font-bold text-white shadow-sm hover:bg-[#008984] cursor-pointer disabled:opacity-50"
              >
                {verifyingMaster ? "Verifying..." : "Unlock Vault"}
              </button>
            </form>
          )}

          {step === "item-password" && pendingLockedCandidate && (
            <form onSubmit={handleUnlockAndSaveItem} className="space-y-4">
              <div className="rounded-2xl bg-white/80 border border-[#17211f]/10 p-4">
                <p className="text-sm font-bold text-[#17211f]">
                  Unlock &ldquo;{pendingLockedCandidate.item.title}&rdquo;
                </p>
                <p className="text-xs text-[#17211f]/60 mt-1">
                  This locker is item-password protected. Enter its password to append this event.
                </p>
              </div>
              <input
                type="password"
                autoFocus
                required
                value={itemPasswordInput}
                onChange={(e) => setItemPasswordInput(e.target.value)}
                placeholder="Locker password..."
                className="w-full rounded-xl border border-[#17211f]/15 bg-white px-4 py-3 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none"
              />
              {errorMsg && <p className="text-xs font-bold text-red-600">{errorMsg}</p>}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep("select");
                  }}
                  className="flex-1 rounded-xl border border-[#17211f]/15 bg-white py-2.5 text-xs font-bold text-[#17211f] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 rounded-xl bg-[#00A19B] py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#008984] cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? "Saving..." : "Unlock & Add Event"}
                </button>
              </div>
            </form>
          )}

          {step === "select" && (
            <form id="event-to-timeline-form" onSubmit={handleSaveClick} className="space-y-4">
              {/* Target Timeline Vault Mode */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#17211f]/70">
                    Destination Timeline Vault
                  </span>
                  <div className="flex rounded-lg bg-white/70 border border-[#17211f]/10 p-0.5">
                    {candidates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setMode("existing")}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                          mode === "existing"
                            ? "bg-[#00A19B] text-white"
                            : "text-[#17211f]/65 hover:text-[#17211f]"
                        }`}
                      >
                        Existing ({candidates.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMode("new")}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                        mode === "new"
                          ? "bg-[#00A19B] text-white"
                          : "text-[#17211f]/65 hover:text-[#17211f]"
                      }`}
                    >
                      + New Timeline
                    </button>
                  </div>
                </div>

                {mode === "existing" && candidates.length > 0 ? (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {candidates.map((cand) => {
                      const active = selectedVaultId === cand.item.id;
                      return (
                        <button
                          key={cand.item.id}
                          type="button"
                          onClick={() => setSelectedVaultId(cand.item.id)}
                          className={`w-full text-left flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-all cursor-pointer ${
                            active
                              ? "border-[#00A19B] bg-[#00A19B]/10"
                              : "border-[#17211f]/10 bg-white/80 hover:border-[#00A19B]/40"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#17211f] truncate">
                              {cand.category === "locked-unknown" ? "🔒 " : "⏳ "}
                              {cand.item.title}
                            </p>
                            <p className="text-[11px] text-[#17211f]/55">
                              {cand.category === "locked-unknown"
                                ? "Password-protected locker"
                                : `${cand.entryCount} ${cand.entryCount === 1 ? "milestone" : "milestones"}`}
                            </p>
                          </div>
                          {active && (
                            <span className="text-xs font-bold text-[#00A19B] shrink-0">Selected</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2.5 rounded-2xl bg-white/80 border border-[#17211f]/10 p-3.5">
                    <input
                      type="text"
                      value={newVaultTitle}
                      onChange={(e) => setNewVaultTitle(e.target.value)}
                      placeholder="New Timeline Vault name (e.g. 2026 Highlights)..."
                      className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3.5 py-2 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                    />
                    <div className="relative">
                      <input
                        type={showNewVaultPassword ? "text" : "password"}
                        value={newVaultPassword}
                        onChange={(e) => setNewVaultPassword(e.target.value)}
                        placeholder="Optional item password..."
                        className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3.5 py-2 pr-14 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewVaultPassword(!showNewVaultPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[#00A19B] cursor-pointer"
                      >
                        {showNewVaultPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Milestone Details */}
              <div className="space-y-2.5 rounded-2xl bg-white/80 border border-[#17211f]/10 p-3.5">
                <span className="text-xs font-bold uppercase tracking-wider text-[#17211f]/70 block">
                  Timeline Entry Details
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-[#17211f]/60 block mb-1">
                      Date (dd/mm/yyyy)
                    </label>
                    <input
                      type="text"
                      value={entryDate}
                      onChange={(e) => setEntryDate(e.target.value)}
                      className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3 py-2 text-xs font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#17211f]/60 block mb-1">
                      Time (optional)
                    </label>
                    <input
                      type="text"
                      value={entryTime}
                      onChange={(e) => setEntryTime(e.target.value)}
                      placeholder="HH:MM"
                      className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3 py-2 text-xs font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-[#17211f]/60 block mb-1">
                    Title
                  </label>
                  <input
                    type="text"
                    value={entryTitle}
                    onChange={(e) => setEntryTitle(e.target.value)}
                    className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3 py-2 text-sm font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-[#17211f]/60 block mb-1">
                    Notes / Reflection (optional)
                  </label>
                  <textarea
                    rows={3}
                    value={entryText}
                    onChange={(e) => setEntryText(e.target.value)}
                    placeholder="Add memories, outcome, or notes..."
                    className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3 py-2 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#00A19B]/30 bg-[#00A19B]/10 px-3 py-1.5 text-xs font-bold text-[#00A19B] hover:bg-[#00A19B]/20 cursor-pointer">
                    <span>{isUploading ? "Uploading..." : "+ Attach File (Optional)"}</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,application/pdf,.doc,.docx,.txt"
                      className="hidden"
                      onChange={(e) => handleAttachmentUpload(e.target.files)}
                    />
                  </label>
                  {entryAttachments.length > 0 && (
                    <span className="text-xs font-semibold text-[#17211f]/60">
                      {entryAttachments.length} attached
                    </span>
                  )}
                </div>
              </div>

              {errorMsg && <p className="text-xs font-bold text-red-600">{errorMsg}</p>}
            </form>
          )}

          {step === "success" && (
            <div className="rounded-2xl bg-white/85 border border-[#00A19B]/30 p-6 text-center space-y-3">
              <div className="mx-auto w-11 h-11 rounded-full bg-[#00A19B] text-white flex items-center justify-center font-bold text-lg">
                ✓
              </div>
              <h4 className="text-base font-bold text-[#17211f]">
                Added to &ldquo;{savedVaultTitle}&rdquo;
              </h4>
              <p className="text-xs text-[#17211f]/60">
                Your calendar event is now saved inside your encrypted Timeline Vault.
              </p>
              <div className="flex items-center justify-center gap-2 pt-2">
                {savedVaultId && (
                  <Link
                    href={`/vault/dashboard?open=${encodeURIComponent(savedVaultId)}`}
                    className="rounded-xl bg-[#00A19B] px-4 py-2 text-xs font-bold text-white hover:bg-[#008984]"
                  >
                    Open in Vault
                  </Link>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-[#17211f]/15 bg-white px-4 py-2 text-xs font-bold text-[#17211f] cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}

          {step === "error" && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs font-semibold text-red-700">
              {errorMsg || "Something went wrong."}
            </div>
          )}
        </div>

        {step === "select" && (
          <div className="pt-3 border-t border-[#17211f]/10 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#17211f]/15 bg-white px-4 py-2 text-xs font-bold text-[#17211f] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="event-to-timeline-form"
              disabled={isSaving || isUploading}
              className="rounded-xl bg-[#00A19B] px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#008984] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSaving ? "Saving..." : "Add to Timeline"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
