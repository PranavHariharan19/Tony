"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useSyncExternalStore } from "react";
import { VaultItemSummary } from "./vault-event-link";

export interface PinnedVaultItem {
  id: string;
  title: string;
  requires_item_password: boolean;
  created_at: string;
  pinnedAt: number;
}

interface PinnedVaultState {
  pinnedItems: PinnedVaultItem[];
  pinItem: (item: Pick<VaultItemSummary, "id" | "title" | "requires_item_password" | "created_at">) => void;
  unpinItem: (id: string) => void;
  togglePin: (item: Pick<VaultItemSummary, "id" | "title" | "requires_item_password" | "created_at">) => boolean;
  isPinned: (id: string) => boolean;
  syncWithServerItems: (serverItems: VaultItemSummary[]) => void;
}

export const usePinnedVaultStore = create<PinnedVaultState>()(
  persist(
    (set, get) => ({
      pinnedItems: [],
      pinItem: (item) => {
        const current = get().pinnedItems;
        const exists = current.some((p) => p.id === item.id);
        if (exists) {
          set({
            pinnedItems: current.map((p) =>
              p.id === item.id
                ? {
                    ...p,
                    title: item.title,
                    requires_item_password: item.requires_item_password,
                    created_at: item.created_at,
                  }
                : p
            ),
          });
          return;
        }
        set({
          pinnedItems: [
            {
              id: item.id,
              title: item.title,
              requires_item_password: item.requires_item_password,
              created_at: item.created_at,
              pinnedAt: Date.now(),
            },
            ...current,
          ],
        });
      },
      unpinItem: (id) => {
        set((state) => ({
          pinnedItems: state.pinnedItems.filter((p) => p.id !== id),
        }));
      },
      togglePin: (item) => {
        const currentlyPinned = get().isPinned(item.id);
        if (currentlyPinned) {
          get().unpinItem(item.id);
          return false;
        }
        get().pinItem(item);
        return true;
      },
      isPinned: (id) => {
        return get().pinnedItems.some((p) => p.id === id);
      },
      syncWithServerItems: (serverItems) => {
        const current = get().pinnedItems;
        const serverById = new Map(serverItems.map((i) => [i.id, i]));
        const hasServerPinColumn = serverItems.some(
          (i) => typeof i.is_pinned === "boolean"
        );

        if (hasServerPinColumn) {
          const existingOrder = new Map(current.map((p, idx) => [p.id, idx]));
          const serverPinned = serverItems
            .filter((i) => i.is_pinned === true)
            .map((i) => {
              const prev = current.find((p) => p.id === i.id);
              return {
                id: i.id,
                title: i.title,
                requires_item_password: i.requires_item_password,
                created_at: i.created_at,
                pinnedAt: prev?.pinnedAt ?? Date.now(),
              };
            })
            .sort((a, b) => {
              const idxA = existingOrder.get(a.id);
              const idxB = existingOrder.get(b.id);
              if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
              if (idxA !== undefined) return -1;
              if (idxB !== undefined) return 1;
              return b.pinnedAt - a.pinnedAt;
            });

          set({ pinnedItems: serverPinned });
          return;
        }

        // Fallback when Supabase migration hasn't been applied yet:
        // prune deleted items and keep title/password flags in sync.
        const pruned = current
          .filter((p) => serverById.has(p.id))
          .map((p) => {
            const latest = serverById.get(p.id)!;
            return {
              ...p,
              title: latest.title,
              requires_item_password: latest.requires_item_password,
              created_at: latest.created_at,
            };
          });

        set({ pinnedItems: pruned });
      },
    }),
    {
      name: "pinned_vault_items",
    }
  )
);

const emptySubscribe = () => () => {};

/**
 * Hydration-safe hook matching usePinnedMatches pattern.
 */
export function usePinnedVaultItems() {
  const hasHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const store = usePinnedVaultStore();

  return {
    ...store,
    hasHydrated,
    pinnedItems: hasHydrated ? store.pinnedItems : [],
  };
}
