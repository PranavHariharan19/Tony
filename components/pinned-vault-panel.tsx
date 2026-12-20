"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { getVaultItems, toggleVaultItemPin } from "@/app/vault/actions";
import { VaultItemSummary } from "@/lib/vault-event-link";
import { usePinnedVaultItems } from "@/lib/pinned-vault-store";
import {
  VaultItemViewerModal,
  VaultViewerTarget,
} from "@/components/vault-item-viewer-modal";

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

interface VaultPinSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function VaultPinSelectorModal({ isOpen, onClose }: VaultPinSelectorModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { pinnedItems, togglePin, syncWithServerItems } = usePinnedVaultItems();
  const [vaultItems, setVaultItems] = useState<VaultItemSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return attachClosedByFallback(dialog);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    const load = async () => {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      setError(null);
      setSearch("");

      try {
        const res = await getVaultItems();
        if (!active) return;
        if (res.error) {
          setError(res.error);
          setVaultItems([]);
        } else {
          const items = (res.items || []) as VaultItemSummary[];
          setVaultItems(items);
          syncWithServerItems(items);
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
  }, [isOpen, syncWithServerItems]);

  const pinnedIdSet = new Set(pinnedItems.map((p) => p.id));
  const filtered = vaultItems.filter((item) =>
    item.title.toLowerCase().includes(search.trim().toLowerCase())
  );

  async function handleToggle(item: VaultItemSummary) {
    const nextPinned = togglePin(item);
    await toggleVaultItemPin(item.id, nextPinned);
  }

  const closedByProp = { closedby: "any" } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...closedByProp}
      onClose={onClose}
      className="vault-modal m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-[#17211f]/15 bg-[#f7f2ea] p-6 shadow-2xl open:flex flex-col max-h-[82vh]"
    >
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#17211f]/10 shrink-0">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
            Quick Access
          </p>
          <h1 id={titleId} className="text-lg font-bold text-[#17211f] mt-0.5">
            Pin Vault Items to Calendar
          </h1>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="p-1.5 rounded-full text-[#17211f]/50 hover:text-[#17211f] hover:bg-black/5 transition-colors cursor-pointer"
          aria-label="Close pin selector"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
            <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
          </svg>
        </button>
      </div>

      <div className="mt-3 shrink-0">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search vault lockers by title..."
          className="w-full rounded-xl border border-[#17211f]/15 bg-white/80 px-3.5 py-2.5 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
        />
      </div>

      <div className="flex-1 overflow-y-auto mt-3 space-y-2 pr-1 min-h-[160px] custom-scrollbar">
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
            const pinned = pinnedIdSet.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={pinned}
                onClick={() => void handleToggle(item)}
                className={`w-full text-left flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 transition-all cursor-pointer ${
                  pinned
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
                    pinned
                      ? "bg-[#00A19B] text-white"
                      : "bg-[#17211f]/5 text-[#17211f]/65"
                  }`}
                >
                  {pinned ? "Pinned ✓" : "Pin"}
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className="pt-3 mt-3 border-t border-[#17211f]/10 flex items-center justify-between gap-3 shrink-0">
        <span className="text-xs font-semibold text-[#17211f]/60">
          {pinnedItems.length} {pinnedItems.length === 1 ? "item" : "items"} pinned
        </span>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="rounded-xl bg-[#00A19B] px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#008984] transition-colors cursor-pointer"
        >
          Done
        </button>
      </div>
    </dialog>
  );
}

export function PinnedVaultPanel() {
  const { pinnedItems, unpinItem, syncWithServerItems, hasHydrated } =
    usePinnedVaultItems();
  const [viewerTarget, setViewerTarget] = useState<VaultViewerTarget | null>(null);
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);

  // Sync pinned metadata and server-side is_pinned state quietly when mounted
  useEffect(() => {
    let active = true;
    void getVaultItems().then((res) => {
      if (!active || !res.items) return;
      syncWithServerItems(res.items as VaultItemSummary[]);
    });
    return () => {
      active = false;
    };
  }, [syncWithServerItems]);

  async function handleUnpin(id: string) {
    unpinItem(id);
    await toggleVaultItemPin(id, false);
  }

  return (
    <>
      <section className="side-panel animate-rise delay-200 shrink-0 py-3 px-4">
        <div
          className={`flex items-center justify-between gap-2 ${
            hasHydrated && pinnedItems.length > 0
              ? "border-b border-[#17211f]/10 pb-2 mb-2.5"
              : ""
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="13"
              height="13"
              fill="currentColor"
              viewBox="0 0 16 16"
              className="text-[#00A19B] shrink-0"
              aria-hidden="true"
            >
              <path d="M4.146.146A.5.5 0 0 1 4.5 0h7a.5.5 0 0 1 .5.5c0 .68-.342 1.174-.646 1.479-.126.125-.25.224-.354.298v4.431l.078.048c.203.127.476.314.751.555C12.36 7.775 13 8.527 13 9.5a.5.5 0 0 1-.5.5h-4v4.5c0 .276-.224 1.5-.5 1.5s-.5-1.224-.5-1.5V10h-4a.5.5 0 0 1-.5-.5c0-.973.64-1.725 1.17-2.189A6 6 0 0 1 5 6.708V2.277a3 3 0 0 1-.354-.298C4.342 1.674 4 1.179 4 .5a.5.5 0 0 1 .146-.354" />
            </svg>
            <p className="text-xs font-bold uppercase tracking-wider text-[#00A19B] truncate">
              Pinned Vault
            </p>
            {hasHydrated && pinnedItems.length > 0 && (
              <span className="rounded-full bg-[#17211f] px-2 py-0.2 text-[10px] font-bold text-[#E4DDD3] shrink-0">
                {pinnedItems.length}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsSelectorOpen(true)}
            className="rounded-full border border-[#00A19B]/30 bg-white/70 px-2.5 py-1 text-[11px] font-bold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-colors cursor-pointer shrink-0"
            title="Pin or manage Vault items"
          >
            {hasHydrated && pinnedItems.length > 0 ? "+ Manage" : "+ Pin item"}
          </button>
        </div>

        {hasHydrated && pinnedItems.length > 0 && (
          <div className="flex flex-wrap gap-1.5 max-h-[84px] overflow-y-auto custom-scrollbar pr-0.5">
            {pinnedItems.map((item) => (
              <div
                key={item.id}
                className="group inline-flex items-center rounded-xl border border-[#17211f]/12 bg-white/75 hover:border-[#00A19B]/50 hover:bg-white shadow-2xs transition-all overflow-hidden max-w-full"
              >
                <button
                  type="button"
                  onClick={() =>
                    setViewerTarget({ id: item.id, title: item.title })
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-[#17211f] hover:text-[#00A19B] transition-colors cursor-pointer min-w-0"
                  title={`Open "${item.title}"`}
                >
                  {item.requires_item_password ? (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="11"
                      height="11"
                      fill="currentColor"
                      viewBox="0 0 16 16"
                      className="text-[#00A19B] shrink-0"
                      aria-hidden="true"
                    >
                      <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z" />
                    </svg>
                  ) : (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="11"
                      height="11"
                      fill="currentColor"
                      viewBox="0 0 16 16"
                      className="text-[#17211f]/45 shrink-0"
                      aria-hidden="true"
                    >
                      <path d="M14 4.5V14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2h5.5zm-3 0A1.5 1.5 0 0 1 9.5 3V1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4.5z" />
                    </svg>
                  )}
                  <span className="truncate max-w-[165px]">{item.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleUnpin(item.id)}
                  className="pr-2 pl-1 py-1.5 text-xs font-bold text-[#17211f]/35 hover:text-red-500 transition-colors cursor-pointer shrink-0"
                  title={`Unpin ${item.title}`}
                  aria-label={`Unpin ${item.title}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <VaultItemViewerModal
        target={viewerTarget}
        onClose={() => setViewerTarget(null)}
        onUnpin={(id) => void handleUnpin(id)}
      />

      <VaultPinSelectorModal
        isOpen={isSelectorOpen}
        onClose={() => setIsSelectorOpen(false)}
      />
    </>
  );
}
