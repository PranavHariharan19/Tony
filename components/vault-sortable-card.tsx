"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

export interface VaultItemRecord {
  id: string;
  title: string;
  content: string;
  requires_item_password: boolean;
  item_password_hash: string | null;
  created_at: string;
  position?: number | null;
  is_pinned?: boolean | null;
}

interface VaultCardContentProps {
  item: VaultItemRecord;
  isBackupMode: boolean;
  isSelected: boolean;
  isPinned?: boolean;
  formatLabel?: string;
  dragEnabled: boolean;
  isOverlay?: boolean;
  onCardClick: () => void;
  onTogglePin?: () => void;
  onEditClick: () => void;
  onDeleteClick: () => void;
}

export function VaultCardContent({
  item,
  isBackupMode,
  isSelected,
  isPinned = false,
  formatLabel,
  dragEnabled,
  isOverlay = false,
  onCardClick,
  onTogglePin,
  onEditClick,
  onDeleteClick,
}: VaultCardContentProps) {
  const formattedDate = new Date(item.created_at).toLocaleDateString("en-GB");
  const formattedTime = new Date(item.created_at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div
      onClick={isOverlay ? undefined : onCardClick}
      className={`group relative backdrop-blur-md border rounded-2xl p-5 flex flex-col justify-between min-h-[156px] select-none transition-[box-shadow,border-color,background-color] duration-150 ${
        isOverlay
          ? "shadow-2xl ring-2 ring-[#00A19B] border-[#00A19B] bg-white/95 scale-[1.03] cursor-grabbing"
          : isBackupMode && isSelected
          ? "bg-white/85 border-[#00A19B] ring-2 ring-[#00A19B]/30 shadow-sm hover:shadow-lg cursor-pointer"
          : isPinned
          ? `bg-[#00A19B]/10 border-[#00A19B]/40 shadow-sm hover:shadow-lg hover:border-[#00A19B] ${
              dragEnabled ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
            }`
          : dragEnabled
          ? "bg-white/75 border-[#17211F]/10 shadow-sm hover:shadow-lg hover:border-[#00A19B]/40 cursor-grab active:cursor-grabbing"
          : "bg-white/75 border-[#17211F]/10 shadow-sm hover:shadow-lg hover:border-[#00A19B]/40 cursor-pointer"
      }`}
    >
      {/* Top Row: Status Badge (or Backup Checkbox) + Action Icons */}
      <div className="flex items-center justify-between gap-2">
        {isBackupMode ? (
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => {}}
            className="w-5 h-5 accent-[#00A19B] rounded cursor-pointer pointer-events-none"
          />
        ) : (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold border ${
              isPinned
                ? "bg-white/80 text-[#00A19B] border-[#00A19B]/30"
                : item.requires_item_password
                ? "bg-[#17211F]/6 text-[#17211F]/70 border-[#17211F]/10"
                : "bg-[#00A19B]/12 text-[#00A19B] border-[#00A19B]/25"
            }`}
          >
            {isPinned ? (
              <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4.146.146A.5.5 0 0 1 4.5 0h7a.5.5 0 0 1 .5.5c0 .68-.342 1.174-.646 1.479-.126.125-.25.224-.354.298v4.431l.078.048c.203.127.476.314.751.555C12.36 7.775 13 8.527 13 9.5a.5.5 0 0 1-.5.5h-4v4.5c0 .276-.224 1.5-.5 1.5s-.5-1.224-.5-1.5V10h-4a.5.5 0 0 1-.5-.5c0-.973.64-1.725 1.17-2.189A6 6 0 0 1 5 6.708V2.277a3 3 0 0 1-.354-.298C4.342 1.674 4 1.179 4 .5a.5.5 0 0 1 .146-.354" />
              </svg>
            ) : item.requires_item_password ? (
              <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M11 1a2 2 0 0 0-2 2v4a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h5V3a3 3 0 0 1 6 0v4a.5.5 0 0 1-1 0V3a2 2 0 0 0-2-2z" />
              </svg>
            )}
            <span>
              {isPinned
                ? `Pinned · ${item.requires_item_password ? "Locked" : "Open"}`
                : item.requires_item_password
                ? "Locked"
                : "Open"}
            </span>
          </span>
        )}

        {!isBackupMode && !isOverlay && (
          <div
            className="flex items-center gap-1"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
          >
            {onTogglePin && (
              <button
                type="button"
                aria-pressed={isPinned}
                aria-label={isPinned ? `Unpin ${item.title} from Calendar` : `Pin ${item.title} to Calendar`}
                title={isPinned ? "Pinned to Calendar (click to unpin)" : "Pin to Calendar"}
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePin();
                }}
                className={`p-1.5 rounded-full cursor-pointer transition-all ${
                  isPinned
                    ? "bg-[#00A19B] text-white shadow-xs hover:bg-[#008984]"
                    : "text-[#17211F]/40 hover:text-[#00A19B] hover:bg-white/80"
                }`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M4.146.146A.5.5 0 0 1 4.5 0h7a.5.5 0 0 1 .5.5c0 .68-.342 1.174-.646 1.479-.126.125-.25.224-.354.298v4.431l.078.048c.203.127.476.314.751.555C12.36 7.775 13 8.527 13 9.5a.5.5 0 0 1-.5.5h-4v4.5c0 .276-.224 1.5-.5 1.5s-.5-1.224-.5-1.5V10h-4a.5.5 0 0 1-.5-.5c0-.973.64-1.725 1.17-2.189A6 6 0 0 1 5 6.708V2.277a3 3 0 0 1-.354-.298C4.342 1.674 4 1.179 4 .5a.5.5 0 0 1 .146-.354" />
                </svg>
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEditClick();
              }}
              className="p-1.5 text-[#17211F]/40 hover:text-[#00A19B] hover:bg-white/80 rounded-full cursor-pointer transition-colors"
              aria-label={`Edit ${item.title}`}
              title="Edit locker"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" viewBox="0 0 16 16">
                <path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207 11.207 2.5zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293l6.5-6.5zm-9.761 5.175-.106.106-1.528 3.821 3.821-1.528.106-.106A.5.5 0 0 1 5 12.5V12h-.5a.5.5 0 0 1-.5-.5V11h-.5a.5.5 0 0 1-.468-.325z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteClick();
              }}
              className={`p-1.5 rounded-full cursor-pointer transition-all ${
                isPinned
                  ? "text-[#17211F]/40 hover:text-red-500 hover:bg-white/80"
                  : "opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto text-[#17211F]/40 hover:text-red-500 hover:bg-white/80"
              }`}
              aria-label={`Delete ${item.title}`}
              title="Delete locker"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z" />
                <path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z" />
              </svg>
            </button>
          </div>
        )}
      </div>

      {/* Title */}
      <h2 className="text-xl font-bold text-[#17211F] my-4 line-clamp-2">{item.title}</h2>

      {/* Bottom Row: Timestamp + Optional Format Badge / Arrow */}
      <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#17211F]/45 mt-auto">
        <span className="truncate">
          {formattedDate} · {formattedTime}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {formatLabel && (
            <span className="rounded-full bg-[#17211F]/6 px-2 py-0.5 text-[10px] font-bold text-[#17211F]/60">
              {formatLabel}
            </span>
          )}
          {isPinned && (
            <span className="text-[#00A19B] text-sm leading-none" aria-hidden="true">
              →
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

interface SortableVaultCardProps extends VaultCardContentProps {
  id: string;
}

export function SortableVaultCard({
  id,
  dragEnabled,
  ...props
}: SortableVaultCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    disabled: !dragEnabled,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  if (isDragging) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        className="min-h-[156px] rounded-2xl border-2 border-dashed border-[#00A19B]/50 bg-[#00A19B]/5 opacity-60"
      />
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...(dragEnabled ? listeners : {})}
      className="touch-manipulation"
    >
      <VaultCardContent dragEnabled={dragEnabled} {...props} />
    </div>
  );
}
