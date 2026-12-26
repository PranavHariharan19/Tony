"use client";

import type { AssistantCard } from "@/lib/voice/types";
import { useVoiceAssistantContext } from "@/components/voice-assistant-provider";

export function VoiceAssistantCards({ cards }: { cards: AssistantCard[] }) {
  const {
    toggleEventStatusFromCard,
    toggleRoutineFromCard,
    addMatchToCalendarFromCard,
    pinMatchFromCard,
    openVaultFromCard,
    toggleVaultPinFromCard,
  } = useVoiceAssistantContext();

  if (!cards || cards.length === 0) return null;

  return (
    <div className="flex flex-col gap-2 w-full max-w-[92%]">
      {cards.map((card, idx) => {
        if (card.kind === "event") {
          const isCompleted = card.status === "completed";
          return (
            <div
              key={`event-${card.id}-${idx}`}
              className="rounded-2xl border border-[#17211f]/10 bg-white/95 p-3 shadow-xs space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#17211f] truncate">
                    {card.title}
                  </p>
                  <p className="text-[11px] font-medium text-[#17211f]/60 mt-0.5">
                    {card.date}
                    {card.time ? ` · ${card.time}` : ""}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold capitalize ${
                    isCompleted
                      ? "bg-[#00A19B]/15 text-[#00A19B]"
                      : card.status === "missed"
                      ? "bg-[#D56B68]/15 text-[#D56B68]"
                      : "bg-[#17211f]/8 text-[#17211f]/65"
                  }`}
                >
                  {card.status || "pending"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void toggleEventStatusFromCard(
                      card.id,
                      card.title,
                      isCompleted ? "pending" : "completed"
                    )
                  }
                  className="rounded-full bg-[#00A19B] px-3 py-1 text-[10px] font-bold text-white hover:bg-[#008984] transition-colors cursor-pointer"
                >
                  {isCompleted ? "Mark Pending" : "Mark Done"}
                </button>
              </div>
            </div>
          );
        }

        if (card.kind === "match") {
          return (
            <div
              key={`match-${card.id}-${idx}`}
              className="rounded-2xl border border-[#00A19B]/25 bg-white/95 p-3 shadow-xs space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#17211f] leading-snug">
                    {card.title}
                  </p>
                  <p className="text-[11px] font-medium text-[#17211f]/60 mt-0.5">
                    {card.date}
                    {card.time ? ` · ${card.time}` : ""}
                    {card.venue ? ` · ${card.venue}` : ""}
                  </p>
                </div>
                {card.isLive ? (
                  <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-bold text-red-600">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse" />
                    LIVE
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-[#00A19B]/10 px-2 py-0.5 text-[10px] font-bold text-[#00A19B] capitalize">
                    {card.sport === "f1" ? "F1" : card.sport}
                  </span>
                )}
              </div>

              {(card.summaryScore || card.statusDetail) && (
                <p className="text-[11px] font-bold text-[#00A19B]">
                  {card.summaryScore || card.statusDetail}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void addMatchToCalendarFromCard(card)}
                  className="rounded-full bg-[#00A19B] px-3 py-1 text-[10px] font-bold text-white hover:bg-[#008984] transition-colors cursor-pointer"
                >
                  Add to Calendar
                </button>
                <button
                  type="button"
                  onClick={() => pinMatchFromCard(card)}
                  className="rounded-full border border-[#17211f]/15 bg-white px-3 py-1 text-[10px] font-bold text-[#17211f]/75 hover:border-[#00A19B] hover:text-[#00A19B] transition-colors cursor-pointer"
                >
                  Pin Score
                </button>
              </div>
            </div>
          );
        }

        if (card.kind === "routine") {
          return (
            <div
              key={`routine-${idx}`}
              className="rounded-2xl border border-[#17211f]/10 bg-white/95 p-2.5 shadow-xs space-y-1.5"
            >
              {card.tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() =>
                    void toggleRoutineFromCard(task.id, task.text, !task.completed)
                  }
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-[#00A19B]/8 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${
                        task.completed
                          ? "border-[#00A19B] bg-[#00A19B] text-white"
                          : "border-[#17211f]/25 bg-white"
                      }`}
                    >
                      {task.completed ? "✓" : ""}
                    </span>
                    <span
                      className={`text-xs font-semibold truncate ${
                        task.completed
                          ? "line-through text-[#17211f]/45"
                          : "text-[#17211f]"
                      }`}
                    >
                      {task.text}
                    </span>
                  </span>
                  {task.time && (
                    <span className="shrink-0 text-[10px] font-semibold text-[#17211f]/50">
                      {task.time}
                    </span>
                  )}
                </button>
              ))}
            </div>
          );
        }

        if (card.kind === "vault") {
          return (
            <div
              key={`vault-${card.id}-${idx}`}
              className="rounded-2xl border border-[#17211f]/10 bg-white/95 p-3 shadow-xs space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#17211f] truncate">
                  {card.title}
                </p>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    card.isLocked
                      ? "bg-[#17211f]/8 text-[#17211f]/65"
                      : "bg-[#00A19B]/12 text-[#00A19B]"
                  }`}
                >
                  {card.isLocked ? "Locked" : "Open"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openVaultFromCard(card.id, card.title)}
                  className="rounded-full bg-[#00A19B] px-3 py-1 text-[10px] font-bold text-white hover:bg-[#008984] transition-colors cursor-pointer"
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => void toggleVaultPinFromCard(card)}
                  className="rounded-full border border-[#17211f]/15 bg-white px-3 py-1 text-[10px] font-bold text-[#17211f]/75 hover:border-[#00A19B] hover:text-[#00A19B] transition-colors cursor-pointer"
                >
                  {card.isPinned ? "Unpin" : "Pin"}
                </button>
              </div>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
