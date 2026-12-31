"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import CryptoJS from "crypto-js";
import {
  DndContext,
  DragOverlay,
  DragStartEvent,
  DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import {
  getVaultItems,
  createVaultItem,
  updateVaultItem,
  deleteVaultItem,
  updateVaultItemsOrder,
  toggleVaultItemPin,
} from "../actions";
import { SortableVaultCard, VaultCardContent } from "@/components/vault-sortable-card";
import { AppSidebar } from "@/components/app-sidebar";
import { usePinnedVaultItems } from "@/lib/pinned-vault-store";
import {
  VaultCategory,
  VaultAttachment,
  TimelineEntry,
  TimelineDraft,
  CommonDataEntry,
  ChecklistItem,
  BookmarkEntry,
  VaultTableData,
  VaultBlock,
  createEmptyTableData,
  createEmptyTimelineDraft,
  convertDecryptedToMultiBlocks,
  hasTimelineDraftContent,
  buildTimelineEntryFromDraft,
  parseDecryptedContent,
  serializeVaultPayload,
  fileToDataUrl,
  sortTimelineEntries,
  isValidDisplayDate,
  formatTimelineDate,
} from "@/lib/vault-types";
import { TimelineEntriesPanel, TimelineEntryComposer, TimelineViewer } from "@/components/vault-timeline";
import { ChecklistBlock } from "@/components/vault-blocks/checklist-block";
import { LinksBlock } from "@/components/vault-blocks/links-block";
import { TableBlock } from "@/components/vault-blocks/table-block";
import { MultiBlockEditor } from "@/components/vault-blocks/multi-block-editor";

interface VaultItem {
  id: string;
  title: string;
  content: string; // Encrypted text from server
  requires_item_password: boolean;
  item_password_hash: string | null;
  created_at: string;
  position?: number | null;
  is_pinned?: boolean | null;
}

const VAULT_ORDER_STORAGE_KEY = "vault_items_order";

function applySavedOrder(serverItems: VaultItem[]): VaultItem[] {
  const hasServerPositions = serverItems.some(
    (item) => typeof item.position === "number" && item.position !== 0
  );
  if (hasServerPositions) {
    return serverItems;
  }

  try {
    const raw = localStorage.getItem(VAULT_ORDER_STORAGE_KEY);
    if (!raw) return serverItems;
    const savedOrder: string[] = JSON.parse(raw);
    if (!Array.isArray(savedOrder) || savedOrder.length === 0) return serverItems;

    const orderIndex = new Map(savedOrder.map((id, idx) => [id, idx]));
    const newItems = serverItems.filter((item) => !orderIndex.has(item.id));
    const existingItems = serverItems
      .filter((item) => orderIndex.has(item.id))
      .sort((a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0));
    return [...newItems, ...existingItems];
  } catch {
    return serverItems;
  }
}

const VAULT_CATEGORIES: { id: VaultCategory; label: string; icon: string }[] = [
  { id: "note", label: "Note", icon: "📝" },
  { id: "checklist", label: "Checklist", icon: "☑️" },
  { id: "links", label: "Links", icon: "🔗" },
  { id: "table", label: "Table", icon: "📊" },
  { id: "multi", label: "Multi-Block", icon: "🧩" },
  { id: "receipt", label: "Receipt", icon: "🧾" },
  { id: "media", label: "Media", icon: "🖼️" },
  { id: "document", label: "Document", icon: "📄" },
  { id: "timeline", label: "Timeline", icon: "⏳" },
];

function getFormatBadgeLabel(category?: VaultCategory): string | undefined {
  if (!category || category === "note") return undefined;
  switch (category) {
    case "checklist":
      return "Checklist";
    case "links":
      return "Links";
    case "table":
      return "Table";
    case "multi":
      return "Multi";
    case "timeline":
      return "Timeline";
    case "receipt":
      return "Receipt";
    case "media":
      return "Media";
    case "document":
      return "Document";
    default:
      return undefined;
  }
}

export default function VaultDashboard() {
  const [items, setItems] = useState<VaultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { pinnedItems, togglePin, unpinItem, syncWithServerItems } =
    usePinnedVaultItems();
  const pinnedIdSet = new Set(pinnedItems.map((p) => p.id));
  
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createFormLoading, setCreateFormLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createCategory, setCreateCategory] = useState<VaultCategory>("note");
  const [createAttachments, setCreateAttachments] = useState<VaultAttachment[]>([]);
  const [createTimelineEntries, setCreateTimelineEntries] = useState<TimelineEntry[]>([]);
  const [createChecklistItems, setCreateChecklistItems] = useState<ChecklistItem[]>([]);
  const [createBookmarkEntries, setCreateBookmarkEntries] = useState<BookmarkEntry[]>([]);
  const [createTableData, setCreateTableData] = useState<VaultTableData>(() => createEmptyTableData());
  const [createBlocks, setCreateBlocks] = useState<VaultBlock[]>([]);
  const [knownFormats, setKnownFormats] = useState<Record<string, VaultCategory>>({});
  const [structuredSaving, setStructuredSaving] = useState(false);
  const [createTimelineDraft, setCreateTimelineDraft] = useState<TimelineDraft>(() =>
    createEmptyTimelineDraft()
  );
  const [createEditingEntryId, setCreateEditingEntryId] = useState<string | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<VaultAttachment | null>(null);

  const [viewItem, setViewItem] = useState<{
    id: string;
    title: string;
    content: string;
    category: VaultCategory;
    attachments: VaultAttachment[];
    timelineEntries: TimelineEntry[];
    commonDataEntries: CommonDataEntry[];
    checklistItems: ChecklistItem[];
    bookmarkEntries: BookmarkEntry[];
    tableData: VaultTableData;
    blocks: VaultBlock[];
    requires_item_password: boolean;
    item_password_hash: string | null;
    created_at: string;
  } | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyLockerContent = async (text: string) => {
    if (!text) return;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback("copied");
    } catch {
      setCopyFeedback("failed");
    }
    copyTimerRef.current = setTimeout(() => {
      setCopyFeedback("idle");
    }, 2000);
  };
  
  const [passwordPromptItem, setPasswordPromptItem] = useState<{ item: VaultItem, action: "view" | "edit" } | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);

  const [editItem, setEditItem] = useState<VaultItem & {
    decryptedContent: string;
    category: VaultCategory;
    attachments: VaultAttachment[];
    timelineEntries: TimelineEntry[];
    commonDataEntries: CommonDataEntry[];
    checklistItems: ChecklistItem[];
    bookmarkEntries: BookmarkEntry[];
    tableData: VaultTableData;
    blocks: VaultBlock[];
    enteredPassword?: string;
  } | null>(null);
  const [editTimelineDraft, setEditTimelineDraft] = useState<TimelineDraft>(() =>
    createEmptyTimelineDraft()
  );
  const [editEditingEntryId, setEditEditingEntryId] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editFormLoading, setEditFormLoading] = useState(false);

  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [showPromptPassword, setShowPromptPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [isTextSecuritySupported, setIsTextSecuritySupported] = useState(true);

  useEffect(() => {
    setIsTextSecuritySupported(
      typeof window !== "undefined" &&
      ("webkitTextSecurity" in document.documentElement.style || "-webkit-text-security" in document.documentElement.style)
    );
  }, []);

  const [itemToDelete, setItemToDelete] = useState<VaultItem | null>(null);

  const [isBackupMode, setIsBackupMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [showBackupConfirm, setShowBackupConfirm] = useState(false);

  const [restoreErrors, setRestoreErrors] = useState<string[]>([]);
  const [isRestoring, setIsRestoring] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "pinned" | "locked" | "open">("all");
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const vaultSensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 200,
        tolerance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const ENCRYPTION_KEY = process.env.NEXT_PUBLIC_ITEM_ENCRYPTION_KEY || "fallback_item_key";

  const lockedCount = items.filter((item) => item.requires_item_password).length;
  const openCount = items.length - lockedCount;
  const pinnedCount = items.filter((item) => pinnedIdSet.has(item.id)).length;

  const searchFilteredItems = items.filter((item) =>
    item.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredItems = searchFilteredItems.filter((item) => {
    if (statusFilter === "pinned") return pinnedIdSet.has(item.id);
    if (statusFilter === "locked") return item.requires_item_password;
    if (statusFilter === "open") return !item.requires_item_password;
    return true;
  });

  const showPinnedSection = statusFilter === "all" && filteredItems.some((i) => pinnedIdSet.has(i.id));
  const pinnedSectionItems = showPinnedSection
    ? filteredItems.filter((i) => pinnedIdSet.has(i.id))
    : [];
  const mainGridItems = showPinnedSection
    ? filteredItems.filter((i) => !pinnedIdSet.has(i.id))
    : filteredItems;

  const dragEnabled =
    !isBackupMode && searchQuery.trim().length === 0 && statusFilter === "all";
  const activeDragItem = activeDragId ? items.find((i) => i.id === activeDragId) ?? null : null;

  const handledOpenParamRef = useRef(false);

  useEffect(() => {
    let hasCached = false;
    try {
      const cached = sessionStorage.getItem("vault_cached_items");
      if (cached) {
        setItems(applySavedOrder(JSON.parse(cached)));
        setLoading(false);
        hasCached = true;
      }
    } catch {}
    loadItems(hasCached);
  }, []);

  useEffect(() => {
    if (handledOpenParamRef.current || items.length === 0 || typeof window === "undefined") {
      return;
    }
    const openId = new URLSearchParams(window.location.search).get("open");
    if (!openId) {
      handledOpenParamRef.current = true;
      return;
    }
    const target = items.find((i) => i.id === openId);
    if (target) {
      handledOpenParamRef.current = true;
      handleCardClick(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  async function loadItems(silent = false) {
    if (!silent) setLoading(true);
    const res = await getVaultItems();
    if (res.items) {
      const ordered = applySavedOrder(res.items as VaultItem[]);
      setItems(ordered);
      syncWithServerItems(ordered);
      try {
        sessionStorage.setItem("vault_cached_items", JSON.stringify(ordered));
        localStorage.setItem(
          VAULT_ORDER_STORAGE_KEY,
          JSON.stringify(ordered.map((i) => i.id))
        );
      } catch {}
    }
    setLoading(false);
  }

  async function handleTogglePinItem(item: Pick<VaultItem, "id" | "title" | "requires_item_password" | "created_at">) {
    const nextPinned = togglePin(item);
    setItems((prev) => {
      const updated = prev.map((i) =>
        i.id === item.id ? { ...i, is_pinned: nextPinned } : i
      );
      try {
        sessionStorage.setItem("vault_cached_items", JSON.stringify(updated));
      } catch {}
      return updated;
    });
    await toggleVaultItemPin(item.id, nextPinned);
  }

  async function handleCardDragEnd(event: DragEndEvent) {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = items.findIndex((item) => item.id === active.id);
    const newIndex = items.findIndex((item) => item.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(items, oldIndex, newIndex).map((item, idx) => ({
      ...item,
      position: idx,
    }));

    setItems(reordered);
    const orderedIds = reordered.map((i) => i.id);
    try {
      sessionStorage.setItem("vault_cached_items", JSON.stringify(reordered));
      localStorage.setItem(VAULT_ORDER_STORAGE_KEY, JSON.stringify(orderedIds));
    } catch {}

    await updateVaultItemsOrder(orderedIds);
  }

  async function handleFileUpload(files: FileList | null, isEdit = false) {
    if (!files || files.length === 0) return;
    setIsUploadingMedia(true);
    try {
      const newAttachments: VaultAttachment[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const att = await fileToDataUrl(file);
        newAttachments.push(att);
      }

      if (isEdit && editItem) {
        setEditItem({
          ...editItem,
          attachments: [...editItem.attachments, ...newAttachments],
        });
      } else {
        setCreateAttachments((prev) => [...prev, ...newAttachments]);
      }
    } catch (err) {
      console.error("Error reading attachment:", err);
      alert("Failed to process attachment file.");
    } finally {
      setIsUploadingMedia(false);
    }
  }

  async function handleCreateSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateFormLoading(true);
    setCreateError(null);

    const formData = new FormData(e.currentTarget);
    const title = formData.get("title") as string;
    const rawContent = (formData.get("content") as string) || "";
    const password = (formData.get("locker_token") || formData.get("password") || "") as string;

    if (!title) {
      setCreateError("Title is required.");
      setCreateFormLoading(false);
      return;
    }

    let finalTimelineEntries = [...createTimelineEntries];
    if (createCategory === "timeline") {
      if (hasTimelineDraftContent(createTimelineDraft)) {
        if (!isValidDisplayDate(createTimelineDraft.date)) {
          setCreateError("Please enter the timeline date in dd/mm/yyyy format.");
          setCreateFormLoading(false);
          return;
        }
        if (createEditingEntryId) {
          const existing = finalTimelineEntries.find((e) => e.id === createEditingEntryId);
          const updated = buildTimelineEntryFromDraft(
            createTimelineDraft,
            createEditingEntryId,
            existing?.createdAt
          );
          finalTimelineEntries = finalTimelineEntries.map((e) =>
            e.id === createEditingEntryId ? updated : e
          );
        } else {
          finalTimelineEntries.push(buildTimelineEntryFromDraft(createTimelineDraft));
        }
      }
      if (finalTimelineEntries.length === 0) {
        setCreateError("Please add at least one timeline entry (text or media).");
        setCreateFormLoading(false);
        return;
      }
    } else if (createCategory === "checklist") {
      if (createChecklistItems.length === 0) {
        setCreateError("Please add at least one checklist item.");
        setCreateFormLoading(false);
        return;
      }
    } else if (createCategory === "links") {
      if (createBookmarkEntries.length === 0) {
        setCreateError("Please add at least one bookmark link.");
        setCreateFormLoading(false);
        return;
      }
    } else if (createCategory === "table") {
      if (createTableData.columns.length === 0) {
        setCreateError("Please add at least one column.");
        setCreateFormLoading(false);
        return;
      }
    } else if (createCategory === "multi") {
      if (createBlocks.length === 0) {
        setCreateError("Please add at least one block to this locker.");
        setCreateFormLoading(false);
        return;
      }
    } else if (!rawContent && createAttachments.length === 0) {
      setCreateError("Please provide some notes or upload at least one attachment.");
      setCreateFormLoading(false);
      return;
    }

    try {
      const payload = serializeVaultPayload({
        text: createCategory === "timeline" || createCategory === "multi" ? "" : rawContent,
        category: createCategory,
        attachments: createCategory === "timeline" || createCategory === "multi" ? [] : createAttachments,
        timelineEntries: finalTimelineEntries,
        commonDataEntries: [],
        checklistItems: createChecklistItems,
        bookmarkEntries: createBookmarkEntries,
        tableData: createTableData,
        blocks: createBlocks,
      });

      const encryptedContent = CryptoJS.AES.encrypt(payload, ENCRYPTION_KEY).toString();
      const requires_item_password = !!password;
      const item_password_hash = requires_item_password ? CryptoJS.SHA256(password).toString() : null;

      const newFormData = new FormData();
      newFormData.append("title", title);
      newFormData.append("content", encryptedContent);
      newFormData.append("requires_item_password", requires_item_password.toString());
      if (item_password_hash) {
        newFormData.append("item_password_hash", item_password_hash);
      }

      const res = await createVaultItem(newFormData);
      if (res.error) {
        setCreateError(res.error);
      } else {
        setShowCreateModal(false);
        setCreateAttachments([]);
        setCreateTimelineEntries([]);
        setCreateChecklistItems([]);
        setCreateBookmarkEntries([]);
        setCreateTableData(createEmptyTableData());
        setCreateBlocks([]);
        setCreateTimelineDraft(createEmptyTimelineDraft());
        setCreateEditingEntryId(null);
        setCreateCategory("note");
        loadItems(true);
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      setCreateError(errorMessage || "Encryption failed");
    } finally {
      setCreateFormLoading(false);
    }
  }

  function handleCardClick(item: VaultItem) {
    if (item.requires_item_password) {
      setPasswordPromptItem({ item, action: "view" });
      setPromptError(null);
    } else {
      openView(item);
    }
  }

  function openView(item: VaultItem) {
    try {
      const bytes = CryptoJS.AES.decrypt(item.content, ENCRYPTION_KEY);
      const originalText = bytes.toString(CryptoJS.enc.Utf8);
      if (!originalText) throw new Error("Decryption resulted in empty string (wrong key?)");
      const parsed = parseDecryptedContent(originalText);
      setKnownFormats((prev) => ({ ...prev, [item.id]: parsed.category }));
      setViewItem({
        id: item.id,
        title: item.title,
        content: parsed.text,
        category: parsed.category,
        attachments: parsed.attachments,
        timelineEntries: parsed.timelineEntries,
        commonDataEntries: parsed.commonDataEntries,
        checklistItems: parsed.checklistItems,
        bookmarkEntries: parsed.bookmarkEntries,
        tableData: parsed.tableData,
        blocks: parsed.blocks,
        requires_item_password: item.requires_item_password,
        item_password_hash: item.item_password_hash,
        created_at: item.created_at,
      });
    } catch {
      alert("Failed to decrypt content.");
    }
  }

  function openEdit(item: VaultItem, enteredPassword?: string) {
    try {
      const bytes = CryptoJS.AES.decrypt(item.content, ENCRYPTION_KEY);
      const originalText = bytes.toString(CryptoJS.enc.Utf8);
      if (!originalText) throw new Error("Decryption resulted in empty string");
      const parsed = parseDecryptedContent(originalText);
      setKnownFormats((prev) => ({ ...prev, [item.id]: parsed.category }));
      setEditItem({
        ...item,
        decryptedContent: parsed.text,
        category: parsed.category,
        attachments: parsed.attachments,
        timelineEntries: parsed.timelineEntries,
        commonDataEntries: parsed.commonDataEntries,
        checklistItems: parsed.checklistItems,
        bookmarkEntries: parsed.bookmarkEntries,
        tableData: parsed.tableData,
        blocks: parsed.blocks,
        enteredPassword,
      });
      setEditTimelineDraft(createEmptyTimelineDraft());
      setEditEditingEntryId(null);
    } catch {
      alert("Failed to decrypt content for editing.");
    }
  }

  function handlePasswordSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!passwordPromptItem) return;
    setPromptError(null);

    const formData = new FormData(e.currentTarget);
    const password = (formData.get("locker_auth_token") || formData.get("password") || "") as string;
    const hash = CryptoJS.SHA256(password).toString();

    if (hash === passwordPromptItem.item.item_password_hash) {
      if (passwordPromptItem.action === "edit") {
        openEdit(passwordPromptItem.item, password);
      } else {
        openView(passwordPromptItem.item);
      }
      setPasswordPromptItem(null);
    } else {
      setPromptError("Incorrect password");
    }
  }

  async function handleEditSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editItem) return;
    setEditFormLoading(true);
    setEditError(null);

    const formData = new FormData(e.currentTarget);
    const title = formData.get("title") as string;
    const rawContent = (formData.get("content") as string) || "";
    const newPassword = (formData.get("edit_locker_token") || formData.get("password") || "") as string;

    if (!title) {
      setEditError("Title is required.");
      setEditFormLoading(false);
      return;
    }

    let finalTimelineEntries = [...editItem.timelineEntries];
    if (editItem.category === "timeline") {
      if (hasTimelineDraftContent(editTimelineDraft)) {
        if (!isValidDisplayDate(editTimelineDraft.date)) {
          setEditError("Please enter the timeline date in dd/mm/yyyy format.");
          setEditFormLoading(false);
          return;
        }
        if (editEditingEntryId) {
          const existing = finalTimelineEntries.find((e) => e.id === editEditingEntryId);
          const updated = buildTimelineEntryFromDraft(
            editTimelineDraft,
            editEditingEntryId,
            existing?.createdAt
          );
          finalTimelineEntries = finalTimelineEntries.map((e) =>
            e.id === editEditingEntryId ? updated : e
          );
        } else {
          finalTimelineEntries.push(buildTimelineEntryFromDraft(editTimelineDraft));
        }
      }
      if (finalTimelineEntries.length === 0) {
        setEditError("Please add at least one timeline entry (text or media).");
        setEditFormLoading(false);
        return;
      }
    } else if (editItem.category === "checklist") {
      if (editItem.checklistItems.length === 0) {
        setEditError("Please add at least one checklist item.");
        setEditFormLoading(false);
        return;
      }
    } else if (editItem.category === "links") {
      if (editItem.bookmarkEntries.length === 0) {
        setEditError("Please add at least one bookmark link.");
        setEditFormLoading(false);
        return;
      }
    } else if (editItem.category === "table") {
      if (editItem.tableData.columns.length === 0) {
        setEditError("Please add at least one column.");
        setEditFormLoading(false);
        return;
      }
    } else if (editItem.category === "multi") {
      if (editItem.blocks.length === 0) {
        setEditError("Please add at least one block to this locker.");
        setEditFormLoading(false);
        return;
      }
    } else if (!rawContent && editItem.attachments.length === 0) {
      setEditError("Please provide some content or upload at least one attachment.");
      setEditFormLoading(false);
      return;
    }

    try {
      const payload = serializeVaultPayload({
        text: editItem.category === "timeline" || editItem.category === "multi" ? "" : rawContent,
        category: editItem.category,
        attachments: editItem.category === "timeline" || editItem.category === "multi" ? [] : editItem.attachments,
        timelineEntries: finalTimelineEntries,
        commonDataEntries: editItem.commonDataEntries,
        checklistItems: editItem.checklistItems,
        bookmarkEntries: editItem.bookmarkEntries,
        tableData: editItem.tableData,
        blocks: editItem.blocks,
      });

      const encryptedContent = CryptoJS.AES.encrypt(payload, ENCRYPTION_KEY).toString();
      const requires_item_password = !!newPassword;
      const item_password_hash = requires_item_password ? CryptoJS.SHA256(newPassword).toString() : null;

      const newFormData = new FormData();
      newFormData.append("id", editItem.id);
      newFormData.append("title", title);
      newFormData.append("content", encryptedContent);
      newFormData.append("requires_item_password", requires_item_password.toString());
      if (item_password_hash) {
        newFormData.append("item_password_hash", item_password_hash);
      }

      const res = await updateVaultItem(newFormData);
      if (res.error) {
        setEditError(res.error);
      } else {
        setEditItem(null);
        setEditTimelineDraft(createEmptyTimelineDraft());
        setEditEditingEntryId(null);
        loadItems(true);
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      setEditError(errorMessage || "Update failed");
    } finally {
      setEditFormLoading(false);
    }
  }

  async function persistTimelineViewUpdate(
    updatedEntries: TimelineEntry[],
    updatedCommonDataEntries: CommonDataEntry[],
    errorLabel: string
  ) {
    if (!viewItem) return;
    const payload = JSON.stringify({
      version: 3,
      text: viewItem.content,
      category: "timeline",
      attachments: viewItem.attachments,
      timelineEntries: updatedEntries,
      commonDataEntries: updatedCommonDataEntries,
    });

    const encryptedContent = CryptoJS.AES.encrypt(payload, ENCRYPTION_KEY).toString();
    const newFormData = new FormData();
    newFormData.append("id", viewItem.id);
    newFormData.append("title", viewItem.title);
    newFormData.append("content", encryptedContent);
    newFormData.append("requires_item_password", viewItem.requires_item_password.toString());
    if (viewItem.requires_item_password && viewItem.item_password_hash) {
      newFormData.append("item_password_hash", viewItem.item_password_hash);
    }

    const res = await updateVaultItem(newFormData);
    if (res.error) {
      alert(`Failed to save ${errorLabel}: ` + res.error);
      throw new Error(res.error);
    }

    setViewItem({
      ...viewItem,
      timelineEntries: updatedEntries,
      commonDataEntries: updatedCommonDataEntries,
    });
    loadItems(true);
  }

  async function persistStructuredViewUpdate(
    updates: Partial<
      Pick<
        NonNullable<typeof viewItem>,
        "category" | "checklistItems" | "bookmarkEntries" | "tableData" | "blocks"
      >
    >,
    errorLabel: string
  ) {
    if (!viewItem) return;
    const nextItem = { ...viewItem, ...updates };
    setViewItem(nextItem);
    if (updates.category) {
      setKnownFormats((prev) => ({ ...prev, [nextItem.id]: updates.category! }));
    }
    setStructuredSaving(true);
    try {
      const payload = serializeVaultPayload({
        text: nextItem.content,
        category: nextItem.category,
        attachments: nextItem.attachments,
        timelineEntries: nextItem.timelineEntries,
        commonDataEntries: nextItem.commonDataEntries,
        checklistItems: nextItem.checklistItems,
        bookmarkEntries: nextItem.bookmarkEntries,
        tableData: nextItem.tableData,
        blocks: nextItem.blocks,
      });
      const encryptedContent = CryptoJS.AES.encrypt(payload, ENCRYPTION_KEY).toString();
      const fd = new FormData();
      fd.append("id", nextItem.id);
      fd.append("title", nextItem.title);
      fd.append("content", encryptedContent);
      fd.append("requires_item_password", nextItem.requires_item_password.toString());
      if (nextItem.requires_item_password && nextItem.item_password_hash) {
        fd.append("item_password_hash", nextItem.item_password_hash);
      }
      const res = await updateVaultItem(fd);
      if (res.error) {
        alert(`Failed to save ${errorLabel}: ` + res.error);
      } else {
        loadItems(true);
      }
    } finally {
      setStructuredSaving(false);
    }
  }

  async function handleQuickAppendTimeline(newEntry: TimelineEntry) {
    if (!viewItem) return;
    await persistTimelineViewUpdate(
      [...viewItem.timelineEntries, newEntry],
      viewItem.commonDataEntries,
      "entry"
    );
  }

  async function handleImportCalendarEvents(newEntries: TimelineEntry[]) {
    if (!viewItem || newEntries.length === 0) return;
    await persistTimelineViewUpdate(
      [...viewItem.timelineEntries, ...newEntries],
      viewItem.commonDataEntries,
      "calendar events"
    );
  }

  async function handleSaveCommonDataEntries(nextCommonEntries: CommonDataEntry[]) {
    if (!viewItem) return;
    await persistTimelineViewUpdate(
      viewItem.timelineEntries,
      nextCommonEntries,
      "common data"
    );
  }

  function handleEditCategoryChange(newCategory: VaultCategory) {
    if (!editItem) return;
    if (
      newCategory === "timeline" &&
      editItem.timelineEntries.length === 0 &&
      (editItem.decryptedContent.trim() || editItem.attachments.length > 0)
    ) {
      const createdDate = new Date(editItem.created_at);
      const y = createdDate.getFullYear();
      const m = String(createdDate.getMonth() + 1).padStart(2, "0");
      const d = String(createdDate.getDate()).padStart(2, "0");
      setEditItem({
        ...editItem,
        category: newCategory,
        timelineEntries: [
          {
            id: `tl_seed_${Date.now()}`,
            date: `${y}-${m}-${d}`,
            text: editItem.decryptedContent.trim(),
            attachments: editItem.attachments,
            createdAt: editItem.created_at,
          },
        ],
      });
      return;
    }
    if (
      newCategory === "multi" &&
      editItem.category !== "multi" &&
      editItem.blocks.length === 0
    ) {
      setEditItem({
        ...editItem,
        category: "multi",
        blocks: convertDecryptedToMultiBlocks({
          text: editItem.decryptedContent,
          category: editItem.category,
          attachments: editItem.attachments,
          timelineEntries: editItem.timelineEntries,
          commonDataEntries: editItem.commonDataEntries,
          checklistItems: editItem.checklistItems,
          bookmarkEntries: editItem.bookmarkEntries,
          tableData: editItem.tableData,
          blocks: editItem.blocks,
        }),
      });
      return;
    }
    setEditItem({ ...editItem, category: newCategory });
  }

  async function confirmDelete() {
    if (!itemToDelete) return;
    const res = await deleteVaultItem(itemToDelete.id);
    if (res.error) {
      alert("Failed to delete: " + res.error);
    } else {
      unpinItem(itemToDelete.id);
      setItemToDelete(null);
      loadItems(true);
    }
  }

  function executeBackup() {
    const itemsToExport = items.filter(i => selectedItems.has(i.id));
    
    itemsToExport.forEach((item, index) => {
      setTimeout(() => {
        try {
          const bytes = CryptoJS.AES.decrypt(item.content, ENCRYPTION_KEY);
          const originalText = bytes.toString(CryptoJS.enc.Utf8);
          
          const fileContent = `Locker: ${item.title}\nCreated: ${new Date(item.created_at).toLocaleString()}\n\n${originalText || "Failed to decrypt content"}`;
          
          const blob = new Blob([fileContent], { type: "text/plain" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `${item.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_backup.txt`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        } catch {
          console.error("Backup decryption failed for item:", item.title);
        }
      }, index * 200); // slight delay to prevent browser blocking multiple downloads
    });

    setIsBackupMode(false);
    setSelectedItems(new Set());
  }

  async function handleRestore(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setIsRestoring(true);
    setRestoreErrors([]);
    const errors: string[] = [];

    for (const file of files) {
      try {
        const text = await file.text();
        const lines = text.split('\n');
        
        if (lines.length < 3 || !lines[0].startsWith('Locker: ') || !lines[1].startsWith('Created: ')) {
          errors.push(`'${file.name}' is incompatible. (Missing Locker/Created headers)`);
          continue;
        }

        const title = lines[0].replace('Locker: ', '').trim();
        const content = lines.slice(3).join('\n').trim();

        if (!title || !content) {
          errors.push(`'${file.name}' is incompatible. (Empty title or content)`);
          continue;
        }

        const encryptedContent = CryptoJS.AES.encrypt(content, ENCRYPTION_KEY).toString();

        const newFormData = new FormData();
        newFormData.append("title", title);
        newFormData.append("content", encryptedContent);
        newFormData.append("requires_item_password", "false");

        const res = await createVaultItem(newFormData);
        if (res.error) {
          errors.push(`'${file.name}': Server error - ${res.error}`);
        }
      } catch {
        errors.push(`'${file.name}': Failed to read file`);
      }
    }

    if (errors.length > 0) {
      setRestoreErrors(errors);
    }
    
    // Clear input
    e.target.value = '';
    
    await loadItems(true);
    setIsRestoring(false);
  }

  function commitCreateTimelineDraft() {
    if (!hasTimelineDraftContent(createTimelineDraft)) return;
    if (createEditingEntryId) {
      const existing = createTimelineEntries.find((e) => e.id === createEditingEntryId);
      const updated = buildTimelineEntryFromDraft(
        createTimelineDraft,
        createEditingEntryId,
        existing?.createdAt
      );
      setCreateTimelineEntries((prev) =>
        prev.map((e) => (e.id === createEditingEntryId ? updated : e))
      );
      setCreateEditingEntryId(null);
    } else {
      setCreateTimelineEntries((prev) => [
        ...prev,
        buildTimelineEntryFromDraft(createTimelineDraft),
      ]);
    }
    setCreateTimelineDraft(createEmptyTimelineDraft());
  }

  function commitEditTimelineDraft() {
    if (!editItem || !hasTimelineDraftContent(editTimelineDraft)) return;
    if (editEditingEntryId) {
      const existing = editItem.timelineEntries.find((e) => e.id === editEditingEntryId);
      const updated = buildTimelineEntryFromDraft(
        editTimelineDraft,
        editEditingEntryId,
        existing?.createdAt
      );
      setEditItem({
        ...editItem,
        timelineEntries: editItem.timelineEntries.map((e) =>
          e.id === editEditingEntryId ? updated : e
        ),
      });
      setEditEditingEntryId(null);
    } else {
      setEditItem({
        ...editItem,
        timelineEntries: [
          ...editItem.timelineEntries,
          buildTimelineEntryFromDraft(editTimelineDraft),
        ],
      });
    }
    setEditTimelineDraft(createEmptyTimelineDraft());
  }

  const galleryImages: VaultAttachment[] = (
    viewItem
      ? viewItem.category === "timeline"
        ? [
            ...sortTimelineEntries(viewItem.timelineEntries, "asc").flatMap((e) => e.attachments),
            ...viewItem.commonDataEntries.flatMap((e) => e.attachments),
          ]
        : viewItem.attachments
      : showCreateModal && createCategory === "timeline"
      ? sortTimelineEntries(createTimelineEntries, "asc").flatMap((e) => e.attachments)
      : editItem && editItem.category === "timeline"
      ? [
          ...sortTimelineEntries(editItem.timelineEntries, "asc").flatMap((e) => e.attachments),
          ...editItem.commonDataEntries.flatMap((e) => e.attachments),
        ]
      : []
  ).filter((att) => att.type.startsWith("image/"));
  const currentPreviewIndex = previewMedia
    ? galleryImages.findIndex((a) => a.id === previewMedia.id)
    : -1;

  const showCreateTimelineSplit =
    createCategory === "timeline" && createTimelineEntries.length > 0;
  const showEditTimelineSplit =
    Boolean(editItem && editItem.category === "timeline" && editItem.timelineEntries.length > 0);

  return (
    <div className="min-h-screen flex flex-col xl:flex-row bg-[#E4DDD3]">
      <AppSidebar />
      <div className="flex-1 min-w-0 p-4 sm:p-8">
      <header className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center pb-5 mb-6 border-b border-[#17211F]/10 max-w-6xl mx-auto">
        <div>
          <h1 className="text-3xl font-bold text-[#17211F]">Vault Dashboard</h1>
          {!loading && (
            <p className="text-sm font-medium text-[#17211F]/60 mt-1">
              {items.length} {items.length === 1 ? "locker" : "lockers"} · {lockedCount} locked · {pinnedCount} pinned to Calendar
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setIsBackupMode(!isBackupMode);
                setSelectedItems(new Set());
              }}
              className={`px-5 py-2 rounded-full text-sm font-bold inline-flex items-center gap-2 transition cursor-pointer ${
                isBackupMode
                  ? "bg-red-500 text-white shadow-[0_8px_20px_rgba(239,68,68,0.28)]"
                  : "bg-white/70 border border-[#17211F]/10 text-[#17211F] hover:bg-white hover:border-[#00A19B]/40 shadow-sm"
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z" />
                <path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z" />
              </svg>
              <span>{isBackupMode ? "Cancel Backup" : "Backup"}</span>
            </button>
          )}
          <label className={`cursor-pointer px-5 py-2 rounded-full text-sm font-bold transition inline-flex items-center gap-2 shadow-sm ${isRestoring ? "bg-[#00A19B]/50 text-white pointer-events-none" : "bg-white/70 border border-[#17211F]/10 text-[#17211F] hover:bg-white hover:border-[#00A19B]/40"}`}>
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
              <path fillRule="evenodd" d="M8 3a5 5 0 1 1-4.546 2.914.5.5 0 0 0-.908-.417A6 6 0 1 0 8 2z" />
              <path d="M8 4.466V.534a.25.25 0 0 0-.41-.192L5.23 2.308a.25.25 0 0 0 0 .384l2.36 1.966A.25.25 0 0 0 8 4.466" />
            </svg>
            <span>{isRestoring ? "Restoring..." : "Restore"}</span>
            <input
              type="file"
              accept=".txt"
              multiple
              className="hidden"
              onChange={handleRestore}
              disabled={isRestoring}
            />
          </label>
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="bg-[#00A19B] text-white px-5 py-2 rounded-full text-sm font-bold shadow-[0_8px_20px_rgba(0,161,155,0.28)] hover:-translate-y-0.5 transition inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span aria-hidden="true">+</span>
              <span>Create Locker</span>
            </button>
          )}
        </div>
      </header>

      {items.length > 0 && (
        <div className="max-w-6xl mx-auto mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative w-full lg:max-w-sm">
            <input
              type="text"
              placeholder="Search lockers by title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white/70 backdrop-blur-md border border-[#17211F]/10 rounded-full px-5 py-2.5 pl-11 text-sm font-bold text-[#17211F] placeholder:text-[#17211F]/40 focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50 shadow-sm transition"
            />
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 text-[#17211F]/40" xmlns="http://www.w3.org/2000/svg" width="15" height="15" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z" />
            </svg>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "all" as const, label: `All (${items.length})` },
                { id: "pinned" as const, label: `Pinned (${pinnedCount})` },
                { id: "locked" as const, label: `Locked (${lockedCount})` },
                { id: "open" as const, label: `Open (${openCount})` },
              ]
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold transition-all cursor-pointer ${
                    active
                      ? "bg-[#00A19B] text-white shadow-[0_8px_20px_rgba(0,161,155,0.28)]"
                      : "bg-white/60 border border-[#17211F]/10 text-[#17211F]/70 hover:bg-white hover:text-[#17211F]"
                  }`}
                >
                  {tab.id === "pinned" && (
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M4.146.146A.5.5 0 0 1 4.5 0h7a.5.5 0 0 1 .5.5c0 .68-.342 1.174-.646 1.479-.126.125-.25.224-.354.298v4.431l.078.048c.203.127.476.314.751.555C12.36 7.775 13 8.527 13 9.5a.5.5 0 0 1-.5.5h-4v4.5c0 .276-.224 1.5-.5 1.5s-.5-1.224-.5-1.5V10h-4a.5.5 0 0 1-.5-.5c0-.973.64-1.725 1.17-2.189A6 6 0 0 1 5 6.708V2.277a3 3 0 0 1-.354-.298C4.342 1.674 4 1.179 4 .5a.5.5 0 0 1 .146-.354" />
                    </svg>
                  )}
                  {tab.id === "locked" && (
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z" />
                    </svg>
                  )}
                  {tab.id === "open" && (
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M11 1a2 2 0 0 0-2 2v4a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h5V3a3 3 0 0 1 6 0v4a.5.5 0 0 1-1 0V3a2 2 0 0 0-2-2z" />
                    </svg>
                  )}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <main className="max-w-6xl mx-auto relative min-h-[500px]">

        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#00A19B] border-t-transparent"></div>
          </div>
        ) : items.length === 0 ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <p className="text-[#17211F]/60 font-medium mb-6">Your vault is empty.</p>
            <button
              onClick={() => setShowCreateModal(true)}
              className="bg-[#00A19B] text-white px-10 py-4 rounded-2xl font-bold text-lg shadow-[0_12px_28px_rgba(0,161,155,0.28)] hover:-translate-y-1 transition"
            >
              Create Locker
            </button>
          </div>
        ) : (
          <>
            {isBackupMode && filteredItems.length > 0 && (
              <div className="flex items-center gap-3 mb-6 bg-white/70 backdrop-blur-md border border-[#17211F]/10 p-4 rounded-xl w-fit shadow-sm">
                <input
                  type="checkbox"
                  checked={selectedItems.size === filteredItems.length && filteredItems.length > 0}
                  onChange={(e) => {
                    if (e.target.checked) {
                      const newSet = new Set(selectedItems);
                      filteredItems.forEach((i) => newSet.add(i.id));
                      setSelectedItems(newSet);
                    } else {
                      const newSet = new Set(selectedItems);
                      filteredItems.forEach((i) => newSet.delete(i.id));
                      setSelectedItems(newSet);
                    }
                  }}
                  className="w-5 h-5 accent-[#00A19B] rounded cursor-pointer"
                />
                <span className="font-bold text-[#17211F]">Select All</span>
              </div>
            )}
            {filteredItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-[#17211F]/60 font-medium">
                {searchQuery.trim()
                  ? `No lockers found matching "${searchQuery}"`
                  : `No ${statusFilter} lockers found.`}
              </div>
            ) : (
              <div className="space-y-8">
                {/* Pinned to Calendar Section */}
                {showPinnedSection && pinnedSectionItems.length > 0 && (
                  <section>
                    <div className="flex items-center gap-2 mb-3">
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" className="text-[#00A19B]" aria-hidden="true">
                        <path d="M4.146.146A.5.5 0 0 1 4.5 0h7a.5.5 0 0 1 .5.5c0 .68-.342 1.174-.646 1.479-.126.125-.25.224-.354.298v4.431l.078.048c.203.127.476.314.751.555C12.36 7.775 13 8.527 13 9.5a.5.5 0 0 1-.5.5h-4v4.5c0 .276-.224 1.5-.5 1.5s-.5-1.224-.5-1.5V10h-4a.5.5 0 0 1-.5-.5c0-.973.64-1.725 1.17-2.189A6 6 0 0 1 5 6.708V2.277a3 3 0 0 1-.354-.298C4.342 1.674 4 1.179 4 .5a.5.5 0 0 1 .146-.354" />
                      </svg>
                      <h2 className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
                        Pinned to Calendar
                      </h2>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                      {pinnedSectionItems.map((item) => (
                        <VaultCardContent
                          key={item.id}
                          item={item}
                          isBackupMode={isBackupMode}
                          isSelected={selectedItems.has(item.id)}
                          isPinned={true}
                          formatLabel={getFormatBadgeLabel(knownFormats[item.id])}
                          dragEnabled={false}
                          onCardClick={() => {
                            if (isBackupMode) {
                              const newSet = new Set(selectedItems);
                              if (newSet.has(item.id)) newSet.delete(item.id);
                              else newSet.add(item.id);
                              setSelectedItems(newSet);
                            } else {
                              handleCardClick(item);
                            }
                          }}
                          onTogglePin={() => void handleTogglePinItem(item)}
                          onEditClick={() => {
                            if (item.requires_item_password) {
                              setPasswordPromptItem({ item, action: "edit" });
                              setPromptError(null);
                            } else {
                              openEdit(item);
                            }
                          }}
                          onDeleteClick={() => setItemToDelete(item)}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* All Lockers Section */}
                {mainGridItems.length > 0 && (
                  <section>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-[#17211F]/60">
                        {statusFilter === "pinned"
                          ? "Pinned Lockers"
                          : statusFilter === "locked"
                          ? "Locked Lockers"
                          : statusFilter === "open"
                          ? "Open Lockers"
                          : "All Lockers"}
                      </h2>
                      <span className="text-xs font-medium text-[#17211F]/50">
                        {dragEnabled ? "Drag to reorder" : `${mainGridItems.length} shown`}
                      </span>
                    </div>

                    <DndContext
                      sensors={vaultSensors}
                      collisionDetection={closestCenter}
                      autoScroll={{
                        enabled: true,
                        threshold: { x: 0.1, y: 0.2 },
                        acceleration: 18,
                        interval: 5,
                        layoutShiftCompensation: true,
                      }}
                      onDragStart={(event: DragStartEvent) => {
                        setActiveDragId(String(event.active.id));
                      }}
                      onDragCancel={() => {
                        setActiveDragId(null);
                      }}
                      onDragEnd={handleCardDragEnd}
                    >
                      <SortableContext
                        items={mainGridItems.map((i) => i.id)}
                        strategy={rectSortingStrategy}
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                          {mainGridItems.map((item) => (
                            <SortableVaultCard
                              key={item.id}
                              id={item.id}
                              item={item}
                              isBackupMode={isBackupMode}
                              isSelected={selectedItems.has(item.id)}
                              isPinned={pinnedIdSet.has(item.id)}
                              formatLabel={getFormatBadgeLabel(knownFormats[item.id])}
                              dragEnabled={dragEnabled}
                              onCardClick={() => {
                                if (isBackupMode) {
                                  const newSet = new Set(selectedItems);
                                  if (newSet.has(item.id)) newSet.delete(item.id);
                                  else newSet.add(item.id);
                                  setSelectedItems(newSet);
                                } else {
                                  handleCardClick(item);
                                }
                              }}
                              onTogglePin={() => void handleTogglePinItem(item)}
                              onEditClick={() => {
                                if (item.requires_item_password) {
                                  setPasswordPromptItem({ item, action: "edit" });
                                  setPromptError(null);
                                } else {
                                  openEdit(item);
                                }
                              }}
                              onDeleteClick={() => setItemToDelete(item)}
                            />
                          ))}
                        </div>
                      </SortableContext>

                      <DragOverlay
                        dropAnimation={{
                          duration: 180,
                          easing: "cubic-bezier(0.2, 0, 0, 1)",
                        }}
                      >
                        {activeDragItem ? (
                          <VaultCardContent
                            item={activeDragItem}
                            isBackupMode={isBackupMode}
                            isSelected={selectedItems.has(activeDragItem.id)}
                            isPinned={pinnedIdSet.has(activeDragItem.id)}
                            dragEnabled={dragEnabled}
                            isOverlay
                            onCardClick={() => {}}
                            onEditClick={() => {}}
                            onDeleteClick={() => {}}
                          />
                        ) : null}
                      </DragOverlay>
                    </DndContext>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Export Action Button */}
      {isBackupMode && selectedItems.size > 0 && (
        <div className="fixed bottom-8 right-8 z-40">
          <button 
            onClick={() => setShowBackupConfirm(true)}
            className="bg-[#00A19B] text-white px-8 py-4 rounded-full font-bold text-lg shadow-[0_12px_28px_rgba(0,161,155,0.28)] hover:-translate-y-1 transition flex items-center gap-3"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
              <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/>
              <path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z"/>
            </svg>
            Export {selectedItems.size} Item{selectedItems.size !== 1 ? 's' : ''}
          </button>
        </div>
      )}

      {/* Backup Confirmation Modal */}
      {showBackupConfirm && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-sm shadow-2xl relative text-center">
            <h2 className="text-xl font-bold text-[#17211F] mb-2">Export Backup</h2>
            <p className="text-sm font-medium text-[#17211F]/60 mb-6">Do you want to take a backup of {selectedItems.size} locker{selectedItems.size !== 1 ? 's' : ''}? They will be downloaded as individual text files.</p>
            <div className="flex gap-3">
              <button onClick={() => setShowBackupConfirm(false)} className="flex-1 py-3 font-bold text-[#17211F]/60 hover:bg-gray-100 rounded-xl transition">Cancel</button>
              <button 
                onClick={() => {
                  setShowBackupConfirm(false);
                  executeBackup();
                }} 
                className="flex-1 bg-[#00A19B] text-white font-bold py-3 rounded-xl shadow-[0_8px_20px_rgba(0,161,155,0.28)] hover:-translate-y-0.5 transition"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-6">
          <div
            className={`bg-white rounded-3xl p-6 sm:p-8 w-full shadow-2xl flex flex-col ${
              showCreateTimelineSplit
                ? "max-w-6xl h-[88vh] overflow-hidden"
                : `${
                    createCategory === "table" || createCategory === "multi"
                      ? "max-w-4xl"
                      : createCategory === "timeline"
                      ? "max-w-xl"
                      : "max-w-lg"
                  } max-h-[92vh] overflow-y-auto`
            }`}
          >
            <h2 className="text-2xl font-bold text-[#17211F] mb-4 shrink-0">Create New Locker</h2>

            <form
              onSubmit={handleCreateSubmit}
              className={showCreateTimelineSplit ? "flex-1 min-h-0 flex flex-col" : "space-y-4"}
              autoComplete="off"
            >
              <div
                className={
                  showCreateTimelineSplit
                    ? "flex-1 min-h-0 flex flex-col-reverse lg:flex-row gap-6"
                    : "space-y-4"
                }
              >
                {showCreateTimelineSplit && (
                  <div
                    key="create-timeline-left"
                    className="flex-1 lg:w-7/12 min-h-0 flex flex-col"
                  >
                    <TimelineEntriesPanel
                      entries={createTimelineEntries}
                      onPreviewMedia={setPreviewMedia}
                      editingEntryId={createEditingEntryId}
                      onEditEntry={(entry) => {
                        setCreateEditingEntryId(entry.id);
                        setCreateTimelineDraft({
                          date: formatTimelineDate(entry.date),
                          time: entry.time || "",
                          title: entry.title || "",
                          text: entry.text,
                          attachments: entry.attachments,
                        });
                      }}
                      onDeleteEntry={(id) => {
                        if (createEditingEntryId === id) {
                          setCreateEditingEntryId(null);
                          setCreateTimelineDraft(createEmptyTimelineDraft());
                        }
                        setCreateTimelineEntries((prev) => prev.filter((e) => e.id !== id));
                      }}
                    />
                  </div>
                )}

                <div
                  key="create-form-right"
                  className={
                    showCreateTimelineSplit
                      ? "w-full lg:w-5/12 shrink-0 min-h-0 overflow-y-auto lg:border-l lg:border-gray-200 lg:pl-6 space-y-4 pr-1"
                      : "space-y-4"
                  }
                >
                  {/* Category Selector */}
                  <div>
                    <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1 block mb-2">Category</label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {VAULT_CATEGORIES.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCreateCategory(cat.id)}
                          className={`py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                            createCategory === cat.id
                              ? "bg-[#00A19B] text-white shadow-md shadow-[#00A19B]/20"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                          }`}
                        >
                          <span>{cat.icon}</span>
                          <span>{cat.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Decoy hidden inputs to prevent Chrome autofill heuristics */}
                  <div style={{ position: "absolute", left: "-9999px", opacity: 0, height: 0, width: 0, overflow: "hidden" }} aria-hidden="true">
                    <input type="text" name="fake_user" tabIndex={-1} autoComplete="off" />
                    <input type="password" name="fake_pass" tabIndex={-1} autoComplete="off" />
                  </div>
                  
                  <div>
                    <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1">Title</label>
                    <input
                      required
                      name="title"
                      placeholder={
                        createCategory === "timeline"
                          ? "e.g. Home Renovation, Medical Log, Trip Journal"
                          : createCategory === "receipt"
                          ? "e.g. Apple Store Receipt, Grocery"
                          : createCategory === "media"
                          ? "e.g. ID Card Photo, Vacation Scan"
                          : "Title of your locker"
                      }
                      autoComplete="off"
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50"
                    />
                  </div>

                  {createCategory === "timeline" ? (
                    <TimelineEntryComposer
                      draft={createTimelineDraft}
                      onDraftChange={setCreateTimelineDraft}
                      onCommitEntry={commitCreateTimelineDraft}
                      onCancel={
                        createEditingEntryId
                          ? () => {
                              setCreateEditingEntryId(null);
                              setCreateTimelineDraft(createEmptyTimelineDraft());
                            }
                          : undefined
                      }
                      cancelLabel="Cancel Edit"
                      isEditingEntry={Boolean(createEditingEntryId)}
                      onUploadingChange={setIsUploadingMedia}
                    />
                  ) : createCategory === "checklist" ? (
                    <ChecklistBlock
                      items={createChecklistItems}
                      onChange={setCreateChecklistItems}
                    />
                  ) : createCategory === "links" ? (
                    <LinksBlock
                      entries={createBookmarkEntries}
                      onChange={setCreateBookmarkEntries}
                    />
                  ) : createCategory === "table" ? (
                    <TableBlock
                      data={createTableData}
                      exportFilename="new-vault-table"
                      onChange={setCreateTableData}
                    />
                  ) : createCategory === "multi" ? (
                    <MultiBlockEditor
                      blocks={createBlocks}
                      onPreviewMedia={setPreviewMedia}
                      exportPrefix="new-vault-combo"
                      onChange={setCreateBlocks}
                    />
                  ) : (
                <>
                  {/* Attachments Upload Zone */}
                  <div>
                    <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1 block mb-1.5">
                      {createCategory === "receipt" ? "Receipt Images / PDFs" : createCategory === "media" ? "Photos & Images" : "Attachments (Optional)"}
                    </label>
                    <div className="border-2 border-dashed border-gray-200 hover:border-[#00A19B]/50 rounded-2xl p-4 text-center bg-gray-50/60 hover:bg-[#00A19B]/5 transition-colors relative cursor-pointer group">
                      <input
                        type="file"
                        multiple
                        accept="image/*,application/pdf"
                        onChange={(e) => handleFileUpload(e.target.files, false)}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <div className="flex flex-col items-center justify-center gap-1.5 py-1 pointer-events-none">
                        <div className="w-10 h-10 rounded-full bg-[#00A19B]/10 text-[#00A19B] flex items-center justify-center group-hover:scale-110 transition-transform">
                          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
                            <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/>
                            <path d="M7.646 1.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 2.707V11.5a.5.5 0 0 1-1 0V2.707L5.354 4.854a.5.5 0 1 1-.708-.708l3-3z"/>
                          </svg>
                        </div>
                        <p className="text-xs font-semibold text-gray-700">
                          {isUploadingMedia ? "Processing file..." : "Click or drag receipts, images, or PDFs"}
                        </p>
                        <p className="text-[11px] text-gray-400">Stored with client-side AES encryption</p>
                      </div>
                    </div>

                    {/* Attached Previews */}
                    {createAttachments.length > 0 && (
                      <div className="mt-3 grid grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                        {createAttachments.map((att) => (
                          <div
                            key={att.id}
                            className="relative flex items-center gap-2 p-2 bg-gray-50 border border-gray-200 rounded-xl"
                          >
                            {att.type.startsWith("image/") ? (
                              <img
                                src={att.dataUrl}
                                alt={att.name}
                                className="w-10 h-10 object-cover rounded-lg shrink-0 border border-gray-200"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-red-100 text-red-600 flex items-center justify-center text-xs font-bold shrink-0">
                                PDF
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium text-gray-800 truncate">{att.name}</p>
                              <p className="text-[10px] text-gray-400 font-medium">
                                {Math.round(att.size / 1024)} KB
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setCreateAttachments((prev) => prev.filter((a) => a.id !== att.id))
                              }
                              className="text-gray-400 hover:text-red-500 p-1 rounded-md transition-colors"
                              title="Remove file"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                                <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
                              </svg>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1">
                      {createCategory === "receipt" ? "Receipt Notes / Details" : "Content / Notes"}
                    </label>
                    <textarea
                      name="content"
                      rows={3}
                      placeholder={createCategory === "receipt" ? "Total amount, purchase date, store name, or warranty notes..." : "Enter details or secret notes..."}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1">Password (Optional)</label>
                <div className="relative">
                  <input
                    name="locker_token"
                    id="new_locker_token"
                    type={isTextSecuritySupported ? "text" : (showCreatePassword ? "text" : "password")}
                    placeholder="Leave empty for no password"
                    autoComplete="one-time-code"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    aria-autocomplete="none"
                    style={{
                      WebkitTextSecurity: showCreatePassword ? "none" : "disc",
                    } as React.CSSProperties}
                    className={`w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50 pr-10 ${
                      showCreatePassword ? "vault-secure-input-revealed" : "vault-secure-input"
                    }`}
                  />
                  <button type="button" onClick={() => setShowCreatePassword(!showCreatePassword)} tabIndex={-1} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    {showCreatePassword ? (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M10.79 12.912l-1.614-1.615a3.5 3.5 0 0 1-4.474-4.474l-2.06-2.06C.938 6.278 0 8 0 8s3 5.5 8 5.5a7.029 7.029 0 0 0 2.79-.588zM5.21 3.088A7.028 7.028 0 0 1 8 2.5c5 0 8 5.5 8 5.5s-.939 1.721-2.641 3.238l-2.062-2.062a3.5 3.5 0 0 0-4.474-4.474L5.21 3.089z"/><path d="M5.525 7.646a2.5 2.5 0 0 0 2.829 2.829l-2.83-2.829zm4.95.708-2.829-2.83a2.5 2.5 0 0 1 2.829 2.829zm3.171 6-12-12 .708-.708 12 12-.708.708z"/></svg>
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/><path d="M0 8s3-5.5 8-5.5S16 8 16 8s-3 5.5-8 5.5S0 8 0 8zm8 3.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/></svg>
                    )}
                  </button>
                </div>
              </div>
              {createError && <p className="text-red-500 text-sm font-bold text-center">{createError}</p>}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateModal(false);
                    setCreateAttachments([]);
                    setCreateTimelineEntries([]);
                    setCreateTimelineDraft(createEmptyTimelineDraft());
                    setCreateEditingEntryId(null);
                    setCreateCategory("note");
                  }}
                  className="flex-1 py-3 font-bold text-[#17211F]/60 hover:bg-gray-100 rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  disabled={createFormLoading || isUploadingMedia}
                  type="submit"
                  className="flex-1 bg-[#00A19B] text-white font-bold py-3 rounded-xl shadow-[0_8px_20px_rgba(0,161,155,0.28)] hover:-translate-y-0.5 transition disabled:opacity-50 cursor-pointer"
                >
                  {createFormLoading ? "Encrypting..." : "Create"}
                </button>
              </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Item Modal */}
      {viewItem && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-6">
          <div
            className={`bg-white rounded-3xl p-6 sm:p-8 w-full shadow-2xl relative flex flex-col ${
              viewItem.category === "timeline"
                ? "max-w-6xl h-[88vh] overflow-hidden"
                : viewItem.category === "table" || viewItem.category === "multi"
                ? "max-w-4xl max-h-[90vh]"
                : "max-w-xl max-h-[90vh]"
            }`}
          >
            <div className="flex items-start justify-between gap-4 mb-4 pr-8 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                  <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#00A19B]/10 text-[#00A19B]">
                    {viewItem.category === "timeline"
                      ? "⏳ Timeline"
                      : viewItem.category === "checklist"
                      ? "☑️ Checklist"
                      : viewItem.category === "links"
                      ? "🔗 Links"
                      : viewItem.category === "table"
                      ? "📊 Table"
                      : viewItem.category === "multi"
                      ? "🧩 Multi-Block"
                      : viewItem.category === "receipt"
                      ? "🧾 Receipt"
                      : viewItem.category === "media"
                      ? "🖼️ Media"
                      : viewItem.category === "document"
                      ? "📄 Document"
                      : "📝 Note"}
                  </span>
                  {viewItem.category !== "timeline" &&
                    viewItem.category !== "multi" &&
                    viewItem.attachments.length > 0 && (
                    <span className="text-xs text-gray-400 font-medium">
                      {viewItem.attachments.length} attachment{viewItem.attachments.length !== 1 ? "s" : ""}
                    </span>
                  )}
                </div>
                <h2 className="text-2xl font-bold text-[#17211F]">{viewItem.title}</h2>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                {viewItem.category !== "multi" && viewItem.category !== "timeline" && (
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
                      const blocks = convertDecryptedToMultiBlocks({
                        text: viewItem.content,
                        category: viewItem.category,
                        attachments: viewItem.attachments,
                        timelineEntries: viewItem.timelineEntries,
                        commonDataEntries: viewItem.commonDataEntries,
                        checklistItems: viewItem.checklistItems,
                        bookmarkEntries: viewItem.bookmarkEntries,
                        tableData: viewItem.tableData,
                        blocks: viewItem.blocks,
                      });
                      void persistStructuredViewUpdate(
                        { category: "multi", blocks },
                        "multi-block conversion"
                      );
                    }}
                    className="px-3 py-1.5 rounded-full text-xs font-bold border border-[#17211f]/15 bg-[#f7f2ea] text-[#17211f]/80 hover:border-[#00A19B] hover:text-[#00A19B] transition-all cursor-pointer"
                    title="Convert to Multi-Block Smart Combo"
                  >
                    🧩 Convert to Multi-Block
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={pinnedIdSet.has(viewItem.id)}
                  onClick={() => void handleTogglePinItem(viewItem)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
                    pinnedIdSet.has(viewItem.id)
                      ? "bg-[#00A19B] border-[#00A19B] text-white shadow-sm hover:bg-[#008984]"
                      : "bg-white border-[#00A19B]/30 text-[#00A19B] hover:bg-[#00A19B]/10"
                  }`}
                  title={
                    pinnedIdSet.has(viewItem.id)
                      ? "Unpin from Calendar"
                      : "Pin to Calendar"
                  }
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M4.146.146A.5.5 0 0 1 4.5 0h7a.5.5 0 0 1 .5.5c0 .68-.342 1.174-.646 1.479-.126.125-.25.224-.354.298v4.431l.078.048c.203.127.476.314.751.555C12.36 7.775 13 8.527 13 9.5a.5.5 0 0 1-.5.5h-4v4.5c0 .276-.224 1.5-.5 1.5s-.5-1.224-.5-1.5V10h-4a.5.5 0 0 1-.5-.5c0-.973.64-1.725 1.17-2.189A6 6 0 0 1 5 6.708V2.277a3 3 0 0 1-.354-.298C4.342 1.674 4 1.179 4 .5a.5.5 0 0 1 .146-.354" />
                  </svg>
                  <span>{pinnedIdSet.has(viewItem.id) ? "Pinned" : "Pin to Calendar"}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setViewItem(null)}
                className="absolute top-5 right-5 text-gray-400 hover:text-black p-1 rounded-full hover:bg-gray-100 transition-colors cursor-pointer"
                aria-label="Close"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>
              </button>
            </div>

            <div
              className={`flex-1 min-h-0 flex flex-col ${
                viewItem.category === "timeline"
                  ? "overflow-hidden"
                  : "overflow-y-auto space-y-4 pr-1"
              }`}
            >
              {viewItem.category === "timeline" ? (
                <TimelineViewer
                  entries={viewItem.timelineEntries}
                  commonDataEntries={viewItem.commonDataEntries}
                  onPreviewMedia={setPreviewMedia}
                  onQuickAppend={handleQuickAppendTimeline}
                  onImportCalendarEvents={handleImportCalendarEvents}
                  onSaveCommonDataEntries={handleSaveCommonDataEntries}
                />
              ) : viewItem.category === "checklist" ? (
                <ChecklistBlock
                  items={viewItem.checklistItems}
                  saving={structuredSaving}
                  onChange={(nextItems) => {
                    void persistStructuredViewUpdate({ checklistItems: nextItems }, "checklist");
                  }}
                />
              ) : viewItem.category === "links" ? (
                <LinksBlock
                  entries={viewItem.bookmarkEntries}
                  saving={structuredSaving}
                  onChange={(nextEntries) => {
                    void persistStructuredViewUpdate({ bookmarkEntries: nextEntries }, "bookmarks");
                  }}
                />
              ) : viewItem.category === "table" ? (
                <TableBlock
                  data={viewItem.tableData}
                  saving={structuredSaving}
                  exportFilename={viewItem.title}
                  onChange={(nextTable) => {
                    void persistStructuredViewUpdate({ tableData: nextTable }, "table");
                  }}
                />
              ) : viewItem.category === "multi" ? (
                <MultiBlockEditor
                  blocks={viewItem.blocks}
                  saving={structuredSaving}
                  onPreviewMedia={setPreviewMedia}
                  exportPrefix={viewItem.title}
                  onChange={(nextBlocks) => {
                    void persistStructuredViewUpdate({ blocks: nextBlocks }, "blocks");
                  }}
                />
              ) : (
                <>
                  {viewItem.content && (
                    <div className="relative bg-gray-50 rounded-2xl p-4 pr-11 text-sm text-gray-800 whitespace-pre-wrap border border-gray-200">
                      {viewItem.content}
                      <span className="absolute right-2 top-2 inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopyLockerContent(viewItem.content)}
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
                          {copyFeedback === "copied" ? "Copied" : copyFeedback === "failed" ? "Copy failed" : ""}
                        </span>
                      </span>
                    </div>
                  )}

                  {/* Attachments Section */}
                  {viewItem.attachments.length > 0 && (
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                        Attached Media & Receipts
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {viewItem.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="bg-gray-50 rounded-2xl p-3 border border-gray-200 flex flex-col justify-between group hover:border-[#00A19B]/40 transition-all"
                          >
                            {att.type.startsWith("image/") ? (
                              <div
                                onClick={() => setPreviewMedia(att)}
                                className="relative h-36 w-full rounded-xl overflow-hidden bg-gray-200 cursor-pointer group mb-2"
                              >
                                <img
                                  src={att.dataUrl}
                                  alt={att.name}
                                  className="w-full h-full object-cover transition-transform group-hover:scale-105"
                                />
                                <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1">
                                  <span>🔍 View Full</span>
                                </div>
                              </div>
                            ) : (
                              <div className="h-28 w-full rounded-xl bg-red-50 text-red-600 flex flex-col items-center justify-center gap-1.5 mb-2">
                                <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" fill="currentColor" viewBox="0 0 16 16">
                                  <path d="M14 14V4.5L9.5 0H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2zM9.5 1.5 13 5h-3.5V1.5zM4.5 9h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1zm0 2h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1z"/>
                                </svg>
                                <span className="text-xs font-bold uppercase tracking-wider">PDF Document</span>
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 mt-1">
                              <div className="truncate">
                                <p className="text-xs font-bold text-gray-800 truncate" title={att.name}>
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
                                  <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/>
                                  <path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z"/>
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
            </div>
          </div>
        </div>
      )}

      {/* Password Prompt Modal */}
      {passwordPromptItem && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-sm shadow-2xl relative">
            <button onClick={() => setPasswordPromptItem(null)} className="absolute top-4 right-4 text-gray-400 hover:text-black">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>
            </button>
            <div className="flex justify-center mb-4">
              <div className="w-12 h-12 bg-red-100 text-red-500 rounded-full flex items-center justify-center">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
                  <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM5 8h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/>
                </svg>
              </div>
            </div>
            <h2 className="text-xl font-bold text-center text-[#17211F] mb-6">Locker Protected</h2>
            <form onSubmit={handlePasswordSubmit} className="space-y-4" autoComplete="off">
              {/* Decoy hidden inputs to prevent Chrome autofill heuristics from attaching to the real input */}
              <div style={{ position: "absolute", left: "-9999px", opacity: 0, height: 0, width: 0, overflow: "hidden" }} aria-hidden="true">
                <input type="text" name="fake_user" tabIndex={-1} autoComplete="off" />
                <input type="password" name="fake_pass" tabIndex={-1} autoComplete="off" />
              </div>
              <div className="relative">
                <input
                  required
                  autoFocus
                  name="locker_auth_token"
                  id="locker_auth_token"
                  type={isTextSecuritySupported ? "text" : (showPromptPassword ? "text" : "password")}
                  placeholder="Enter locker password"
                  autoComplete="one-time-code"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  aria-autocomplete="none"
                  style={{
                    WebkitTextSecurity: showPromptPassword ? "none" : "disc",
                  } as React.CSSProperties}
                  className={`w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50 text-center pr-10 ${
                    showPromptPassword ? "vault-secure-input-revealed" : "vault-secure-input"
                  }`}
                />
                <button type="button" onClick={() => setShowPromptPassword(!showPromptPassword)} tabIndex={-1} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  {showPromptPassword ? (
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M10.79 12.912l-1.614-1.615a3.5 3.5 0 0 1-4.474-4.474l-2.06-2.06C.938 6.278 0 8 0 8s3 5.5 8 5.5a7.029 7.029 0 0 0 2.79-.588zM5.21 3.088A7.028 7.028 0 0 1 8 2.5c5 0 8 5.5 8 5.5s-.939 1.721-2.641 3.238l-2.062-2.062a3.5 3.5 0 0 0-4.474-4.474L5.21 3.089z"/><path d="M5.525 7.646a2.5 2.5 0 0 0 2.829 2.829l-2.83-2.829zm4.95.708-2.829-2.83a2.5 2.5 0 0 1 2.829 2.829zm3.171 6-12-12 .708-.708 12 12-.708.708z"/></svg>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/><path d="M0 8s3-5.5 8-5.5S16 8 16 8s-3 5.5-8 5.5S0 8 0 8zm8 3.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/></svg>
                  )}
                </button>
              </div>
              {promptError && <p className="text-red-500 text-xs font-bold text-center">{promptError}</p>}
              <button type="submit" className="w-full bg-[#00A19B] text-white font-bold py-3 rounded-xl shadow-[0_8px_20px_rgba(0,161,155,0.28)] hover:-translate-y-0.5 transition">Unlock</button>
            </form>
          </div>
        </div>
      )}

      {/* Edit Locker Modal */}
      {editItem && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-6">
          <div
            className={`bg-white rounded-3xl p-6 sm:p-8 w-full shadow-2xl relative flex flex-col ${
              showEditTimelineSplit
                ? "max-w-6xl h-[88vh] overflow-hidden"
                : `${
                    editItem.category === "table" || editItem.category === "multi"
                      ? "max-w-4xl"
                      : editItem.category === "timeline"
                      ? "max-w-xl"
                      : "max-w-lg"
                  } max-h-[92vh] overflow-y-auto`
            }`}
          >
            <h2 className="text-2xl font-bold text-[#17211F] mb-4 shrink-0">Edit Locker</h2>

            <form
              onSubmit={handleEditSubmit}
              className={showEditTimelineSplit ? "flex-1 min-h-0 flex flex-col" : "space-y-4"}
              autoComplete="off"
            >
              <div
                className={
                  showEditTimelineSplit
                    ? "flex-1 min-h-0 flex flex-col-reverse lg:flex-row gap-6"
                    : "space-y-4"
                }
              >
                {showEditTimelineSplit && (
                  <div
                    key="edit-timeline-left"
                    className="flex-1 lg:w-7/12 min-h-0 flex flex-col"
                  >
                    <TimelineEntriesPanel
                      entries={editItem.timelineEntries}
                      onPreviewMedia={setPreviewMedia}
                      editingEntryId={editEditingEntryId}
                      onEditEntry={(entry) => {
                        setEditEditingEntryId(entry.id);
                        setEditTimelineDraft({
                          date: formatTimelineDate(entry.date),
                          time: entry.time || "",
                          title: entry.title || "",
                          text: entry.text,
                          attachments: entry.attachments,
                        });
                      }}
                      onDeleteEntry={(id) => {
                        if (editEditingEntryId === id) {
                          setEditEditingEntryId(null);
                          setEditTimelineDraft(createEmptyTimelineDraft());
                        }
                        setEditItem({
                          ...editItem,
                          timelineEntries: editItem.timelineEntries.filter((e) => e.id !== id),
                        });
                      }}
                    />
                  </div>
                )}

                <div
                  key="edit-form-right"
                  className={
                    showEditTimelineSplit
                      ? "w-full lg:w-5/12 shrink-0 min-h-0 overflow-y-auto lg:border-l lg:border-gray-200 lg:pl-6 space-y-4 pr-1"
                      : "space-y-4"
                  }
                >
                  {/* Category Selector */}
                  <div>
                    <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1 block mb-2">Category</label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {VAULT_CATEGORIES.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => handleEditCategoryChange(cat.id)}
                          className={`py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                            editItem.category === cat.id
                              ? "bg-[#00A19B] text-white shadow-md shadow-[#00A19B]/20"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                          }`}
                        >
                          <span>{cat.icon}</span>
                          <span>{cat.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Decoy hidden inputs to prevent Chrome autofill heuristics */}
                  <div style={{ position: "absolute", left: "-9999px", opacity: 0, height: 0, width: 0, overflow: "hidden" }} aria-hidden="true">
                    <input type="text" name="fake_user" tabIndex={-1} autoComplete="off" />
                    <input type="password" name="fake_pass" tabIndex={-1} autoComplete="off" />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1">Title</label>
                    <input required defaultValue={editItem.title} name="title" autoComplete="off" className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50" />
                  </div>

                  {editItem.category === "timeline" ? (
                    <TimelineEntryComposer
                      draft={editTimelineDraft}
                      onDraftChange={setEditTimelineDraft}
                      onCommitEntry={commitEditTimelineDraft}
                      onCancel={
                        editEditingEntryId
                          ? () => {
                              setEditEditingEntryId(null);
                              setEditTimelineDraft(createEmptyTimelineDraft());
                            }
                          : undefined
                      }
                      cancelLabel="Cancel Edit"
                      isEditingEntry={Boolean(editEditingEntryId)}
                      onUploadingChange={setIsUploadingMedia}
                    />
                  ) : editItem.category === "checklist" ? (
                    <ChecklistBlock
                      items={editItem.checklistItems}
                      onChange={(nextItems) =>
                        setEditItem({ ...editItem, checklistItems: nextItems })
                      }
                    />
                  ) : editItem.category === "links" ? (
                    <LinksBlock
                      entries={editItem.bookmarkEntries}
                      onChange={(nextEntries) =>
                        setEditItem({ ...editItem, bookmarkEntries: nextEntries })
                      }
                    />
                  ) : editItem.category === "table" ? (
                    <TableBlock
                      data={editItem.tableData}
                      exportFilename={editItem.title}
                      onChange={(nextTable) =>
                        setEditItem({ ...editItem, tableData: nextTable })
                      }
                    />
                  ) : editItem.category === "multi" ? (
                    <MultiBlockEditor
                      blocks={editItem.blocks}
                      onPreviewMedia={setPreviewMedia}
                      exportPrefix={editItem.title}
                      onChange={(nextBlocks) =>
                        setEditItem({ ...editItem, blocks: nextBlocks })
                      }
                    />
                  ) : (
                <>
                  {/* Attachments Section */}
                  <div>
                    <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1 block mb-1.5">
                      Attachments & Receipts
                    </label>
                    <div className="border-2 border-dashed border-gray-200 hover:border-[#00A19B]/50 rounded-2xl p-4 text-center bg-gray-50/60 hover:bg-[#00A19B]/5 transition-colors relative cursor-pointer group">
                      <input
                        type="file"
                        multiple
                        accept="image/*,application/pdf"
                        onChange={(e) => handleFileUpload(e.target.files, true)}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <div className="flex flex-col items-center justify-center gap-1.5 py-1 pointer-events-none">
                        <div className="w-10 h-10 rounded-full bg-[#00A19B]/10 text-[#00A19B] flex items-center justify-center group-hover:scale-110 transition-transform">
                          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
                            <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/>
                            <path d="M7.646 1.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 2.707V11.5a.5.5 0 0 1-1 0V2.707L5.354 4.854a.5.5 0 1 1-.708-.708l3-3z"/>
                          </svg>
                        </div>
                        <p className="text-xs font-semibold text-gray-700">
                          {isUploadingMedia ? "Processing file..." : "Click or drag to add more attachments"}
                        </p>
                        <p className="text-[11px] text-gray-400">JPG, PNG, WebP, PDF</p>
                      </div>
                    </div>

                    {/* Existing attachments */}
                    {editItem.attachments.length > 0 && (
                      <div className="mt-3 grid grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                        {editItem.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="relative flex items-center gap-2 p-2 bg-gray-50 border border-gray-200 rounded-xl"
                          >
                            {att.type.startsWith("image/") ? (
                              <img
                                src={att.dataUrl}
                                alt={att.name}
                                className="w-10 h-10 object-cover rounded-lg shrink-0 border border-gray-200"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-red-100 text-red-600 flex items-center justify-center text-xs font-bold shrink-0">
                                PDF
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium text-gray-800 truncate">{att.name}</p>
                              <p className="text-[10px] text-gray-400 font-medium">
                                {Math.round(att.size / 1024)} KB
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setEditItem({
                                  ...editItem,
                                  attachments: editItem.attachments.filter((a) => a.id !== att.id),
                                })
                              }
                              className="text-gray-400 hover:text-red-500 p-1 rounded-md transition-colors"
                              title="Remove file"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                                <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
                              </svg>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1">Content / Notes</label>
                    <textarea defaultValue={editItem.decryptedContent} name="content" rows={3} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50" />
                  </div>
                </>
              )}

              <div>
                <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1">Password</label>
                <div className="relative">
                  <input
                    defaultValue={editItem.enteredPassword || ""}
                    name="edit_locker_token"
                    id="edit_locker_token"
                    type={isTextSecuritySupported ? "text" : (showEditPassword ? "text" : "password")}
                    placeholder="Leave empty to remove protection"
                    autoComplete="one-time-code"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    aria-autocomplete="none"
                    style={{
                      WebkitTextSecurity: showEditPassword ? "none" : "disc",
                    } as React.CSSProperties}
                    className={`w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50 pr-10 ${
                      showEditPassword ? "vault-secure-input-revealed" : "vault-secure-input"
                    }`}
                  />
                  <button type="button" onClick={() => setShowEditPassword(!showEditPassword)} tabIndex={-1} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    {showEditPassword ? (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M10.79 12.912l-1.614-1.615a3.5 3.5 0 0 1-4.474-4.474l-2.06-2.06C.938 6.278 0 8 0 8s3 5.5 8 5.5a7.029 7.029 0 0 0 2.79-.588zM5.21 3.088A7.028 7.028 0 0 1 8 2.5c5 0 8 5.5 8 5.5s-.939 1.721-2.641 3.238l-2.062-2.062a3.5 3.5 0 0 0-4.474-4.474L5.21 3.089z"/><path d="M5.525 7.646a2.5 2.5 0 0 0 2.829 2.829l-2.83-2.829zm4.95.708-2.829-2.83a2.5 2.5 0 0 1 2.829 2.829zm3.171 6-12-12 .708-.708 12 12-.708.708z"/></svg>
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/><path d="M0 8s3-5.5 8-5.5S16 8 16 8s-3 5.5-8 5.5S0 8 0 8zm8 3.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/></svg>
                    )}
                  </button>
                </div>
              </div>
              {editError && <p className="text-red-500 text-sm font-bold text-center">{editError}</p>}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditItem(null);
                    setEditEditingEntryId(null);
                    setEditTimelineDraft(createEmptyTimelineDraft());
                  }}
                  className="flex-1 py-3 font-bold text-[#17211F]/60 hover:bg-gray-100 rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                <button disabled={editFormLoading || isUploadingMedia} type="submit" className="flex-1 bg-[#00A19B] text-white font-bold py-3 rounded-xl shadow-[0_8px_20px_rgba(0,161,155,0.28)] hover:-translate-y-0.5 transition disabled:opacity-50 cursor-pointer">Save Changes</button>
              </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-sm shadow-2xl relative text-center">
            <button onClick={() => setItemToDelete(null)} className="absolute top-4 right-4 text-gray-400 hover:text-black">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>
            </button>
            <div className="flex justify-center mb-4">
              <div className="w-14 h-14 bg-red-100 text-red-500 rounded-full flex items-center justify-center">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16">
                  <path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/>
                  <path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/>
                </svg>
              </div>
            </div>
            <h2 className="text-xl font-bold text-[#17211F] mb-2">Delete Locker?</h2>
            <p className="text-sm font-medium text-[#17211F]/60 mb-6">Are you sure you want to delete this locker? This action cannot be undone.</p>
            <div className="flex gap-3">
              <button onClick={() => setItemToDelete(null)} className="flex-1 py-3 font-bold text-[#17211F]/60 hover:bg-gray-100 rounded-xl transition">Cancel</button>
              <button onClick={confirmDelete} className="flex-1 bg-red-500 text-white font-bold py-3 rounded-xl shadow-[0_8px_20px_rgba(239,68,68,0.28)] hover:-translate-y-0.5 transition">Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Errors Modal */}
      {restoreErrors.length > 0 && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-lg shadow-2xl relative">
            <button onClick={() => setRestoreErrors([])} className="absolute top-4 right-4 text-gray-400 hover:text-black">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>
            </button>
            <div className="flex justify-center mb-4">
              <div className="w-12 h-12 bg-red-100 text-red-500 rounded-full flex items-center justify-center">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
                  <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5zm.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/>
                </svg>
              </div>
            </div>
            <h2 className="text-xl font-bold text-center text-[#17211F] mb-6">Restore Issues</h2>
            <ul className="text-sm text-gray-700 space-y-2 max-h-64 overflow-y-auto bg-red-50 p-4 rounded-xl border border-red-100 font-medium">
              {restoreErrors.map((err, i) => (
                <li key={i}>• {err}</li>
              ))}
            </ul>
            <button onClick={() => setRestoreErrors([])} className="w-full mt-6 bg-[#17211F] text-white font-bold py-3 rounded-xl hover:-translate-y-0.5 transition">Dismiss</button>
          </div>
        </div>
      )}

      {/* Media Lightbox Modal */}
      {previewMedia && (
        <div
          onClick={() => setPreviewMedia(null)}
          className="fixed inset-0 bg-black/90 backdrop-blur-md z-[60] flex flex-col items-center justify-center p-4 cursor-pointer"
        >
          <div className="absolute top-5 right-5 flex items-center gap-3 z-10">
            <a
              href={previewMedia.dataUrl}
              download={previewMedia.name}
              onClick={(e) => e.stopPropagation()}
              className="px-4 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center gap-2 backdrop-blur-sm transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/>
                <path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z"/>
              </svg>
              Download File
            </a>
            <button
              type="button"
              onClick={() => setPreviewMedia(null)}
              className="h-9 w-9 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Close Preview"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>
            </button>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl max-h-[85vh] flex items-center justify-center p-2 cursor-default relative"
          >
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
            <div className="mt-3 text-xs font-bold text-white/70">
              {currentPreviewIndex + 1} / {galleryImages.length} — {previewMedia.name}
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
