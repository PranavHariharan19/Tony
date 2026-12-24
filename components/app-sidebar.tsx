"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useVoiceAssistantContext } from "@/components/voice-assistant-provider";

interface AppSidebarProps {
  /** Optional local handlers provided by the Calendar page for instant toggling */
  isRoutineOpen?: boolean;
  isUploadScheduleOpen?: boolean;
  onSelectCalendar?: () => void;
  onToggleRoutine?: () => void;
  onOpenUploadSchedule?: () => void;
  onSignOut?: () => void;
}

export function AppSidebar({
  isRoutineOpen = false,
  isUploadScheduleOpen = false,
  onSelectCalendar,
  onToggleRoutine,
  onOpenUploadSchedule,
  onSignOut,
}: AppSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { signOut } = useAuth();
  const { isDrawerOpen, isListening, openDrawer } = useVoiceAssistantContext();

  const isCalendarRoute = pathname === "/calendar";
  const isVaultRoute = pathname.startsWith("/vault");
  const isSportsRoute = pathname.startsWith("/sports");

  const handleLogout = async () => {
    if (onSignOut) {
      onSignOut();
      return;
    }
    await signOut();
    router.push("/");
  };

  const navItemClass = (active: boolean) =>
    `inline-flex items-center gap-2 rounded-full xl:rounded-2xl px-3.5 py-1.5 xl:py-2.5 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer xl:w-full ${
      active
        ? "bg-[#00A19B] text-white shadow-[0_8px_20px_rgba(0,161,155,0.28)]"
        : "text-[#17211f]/75 hover:bg-[#00A19B]/10 hover:text-[#00A19B]"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-[#17211f]/10 bg-[#f7f2ea]/80 backdrop-blur-2xl xl:h-screen xl:w-[210px] xl:shrink-0 xl:border-b-0 xl:border-r">
      <div className="mx-auto flex h-14 w-full items-center justify-between gap-3 px-4 sm:px-6 xl:h-full xl:flex-col xl:items-stretch xl:justify-start xl:gap-6 xl:px-4 xl:py-6">
        {/* Brand */}
        {isCalendarRoute && onSelectCalendar ? (
          <button
            type="button"
            onClick={onSelectCalendar}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer xl:px-2"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#00A19B] text-white shadow-[0_8px_18px_rgba(0,161,155,0.28)]">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M11 6.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1z" />
                <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z" />
              </svg>
            </span>
            <span className="text-lg font-semibold tracking-tight text-[#17211f]">Tony</span>
          </button>
        ) : (
          <Link
            href="/calendar"
            prefetch={true}
            className="flex items-center gap-2.5 shrink-0 xl:px-2"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#00A19B] text-white shadow-[0_8px_18px_rgba(0,161,155,0.28)]">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M11 6.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1z" />
                <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z" />
              </svg>
            </span>
            <span className="text-lg font-semibold tracking-tight text-[#17211f]">Tony</span>
          </Link>
        )}

        {/* Navigation Links */}
        <nav aria-label="Primary" className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 xl:flex-col xl:items-stretch xl:overflow-visible xl:py-0">
          {isCalendarRoute && onSelectCalendar ? (
            <button
              type="button"
              onClick={onSelectCalendar}
              className={navItemClass(!isRoutineOpen && !isUploadScheduleOpen)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
                <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z" />
              </svg>
              <span>Calendar</span>
            </button>
          ) : (
            <Link
              href="/calendar"
              prefetch={true}
              className={navItemClass(isCalendarRoute)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
                <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z" />
              </svg>
              <span>Calendar</span>
            </Link>
          )}

          {isCalendarRoute && onToggleRoutine ? (
            <button
              type="button"
              onClick={onToggleRoutine}
              className={navItemClass(isRoutineOpen)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
                <path d="M14 5.5a.5.5 0 0 1 .5.5v8.5a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5V6a.5.5 0 0 1 .5-.5h12zm-3-4a.5.5 0 0 1 .5.5v1h1a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H2A1.5 1.5 0 0 1 .5 14.5v-9A1.5 1.5 0 0 1 2 4h1V3a.5.5 0 0 1 1 0v1h8V3a.5.5 0 0 1 .5-.5z" />
              </svg>
              <span>Routine</span>
            </button>
          ) : (
            <Link
              href="/calendar?panel=routine"
              prefetch={true}
              className={navItemClass(false)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
                <path d="M14 5.5a.5.5 0 0 1 .5.5v8.5a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5V6a.5.5 0 0 1 .5-.5h12zm-3-4a.5.5 0 0 1 .5.5v1h1a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H2A1.5 1.5 0 0 1 .5 14.5v-9A1.5 1.5 0 0 1 2 4h1V3a.5.5 0 0 1 1 0v1h8V3a.5.5 0 0 1 .5-.5z" />
              </svg>
              <span>Routine</span>
            </Link>
          )}

          {isCalendarRoute && onOpenUploadSchedule ? (
            <button
              type="button"
              onClick={onOpenUploadSchedule}
              className={navItemClass(isUploadScheduleOpen)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
                <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z" />
                <path d="M7.646 1.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 2.707V11.5a.5.5 0 0 1-1 0V2.707L5.354 4.854a.5.5 0 1 1-.708-.708l3-3z" />
              </svg>
              <span>Upload Schedule</span>
            </button>
          ) : (
            <Link
              href="/calendar?panel=upload"
              prefetch={true}
              className={navItemClass(false)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
                <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z" />
                <path d="M7.646 1.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 2.707V11.5a.5.5 0 0 1-1 0V2.707L5.354 4.854a.5.5 0 1 1-.708-.708l3-3z" />
              </svg>
              <span>Upload Schedule</span>
            </Link>
          )}

          <Link
            href="/vault"
            prefetch={true}
            className={navItemClass(isVaultRoute)}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
              <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM5 8h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
            </svg>
            <span>Vault</span>
          </Link>

          <Link
            href="/sports"
            prefetch={true}
            className={navItemClass(isSportsRoute)}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
              <path fillRule="evenodd" d="M8 0C3.584 0 0 3.584 0 8s3.584 8 8 8c4.408 0 8-3.584 8-8s-3.584-8-8-8m4.015 2.505c.611.576 1.123 1.271 1.506 2.046-.574-.271-1.226-.45-1.921-.518a21 21 0 0 0-1.782-2.585q.412-.047.83-.047c.48 0 .943.037 1.367.104zM5.564 1.346c.38-.184.786-.328 1.21-.428a22 22 0 0 1 1.636 2.552q-.912.18-1.801.442a23 23 0 0 0-1.045-2.566zm-1.576.993c.404-.37.854-.691 1.341-.955a24 24 0 0 1 1.056 2.583q-.991.31-1.942.715a20 20 0 0 1-.455-2.343zM1.085 8.163q.983-.178 1.954-.265a22 22 0 0 1 1.706-2.571 20 20 0 0 1-.952-2.02 6.9 6.9 0 0 0-2.708 4.856zm1.182 2.656q.952-.394 1.867-.88a21 21 0 0 0 1.278 2.041 6.9 6.9 0 0 0-3.145-1.161zm4.846 4.095q-.89-.92-1.636-1.961a22 22 0 0 0-1.39-2.124 23 23 0 0 0 1.968-.908q.95 2.106 1.952 4.062a6.9 6.9 0 0 0-.894.931M8.91 14.881q-.958-1.996-1.87-4.108c.55-.246 1.135-.461 1.758-.638q1.493 2.193 2.764 4.542a6.9 6.9 0 0 0-2.652.204zm3.435-.78q-1.222-2.28-2.668-4.425a23 23 0 0 1 2.378-.456 21 21 0 0 0 1.892 3.659 6.9 6.9 0 0 0-1.602 1.222z" />
            </svg>
            <span>Sports</span>
          </Link>

          <button
            type="button"
            onClick={openDrawer}
            title="Open Tony Assistant (Alt+V or Ctrl/Cmd+K)"
            className={navItemClass(isDrawerOpen)}
          >
            <span className="relative flex items-center justify-center shrink-0">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z" />
                <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5" />
              </svg>
              {isListening && (
                <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-red-500 animate-ping" />
              )}
            </span>
            <span>Assistant</span>
            <kbd className="hidden xl:inline-flex ml-auto rounded bg-[#17211f]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#17211f]/60">
              Alt+V
            </kbd>
          </button>
        </nav>

        {/* Bottom Utility Control */}
        <div className="flex items-center shrink-0 xl:mt-auto xl:pt-4 xl:border-t xl:border-[#17211f]/10">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center justify-center gap-2 rounded-full xl:rounded-2xl border border-[#D56B68]/30 bg-[#D56B68]/10 px-3.5 py-1.5 xl:py-2.5 text-xs xl:text-sm font-bold text-[#D56B68] hover:bg-[#D56B68] hover:text-white transition-all whitespace-nowrap cursor-pointer xl:w-full"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
              <path fillRule="evenodd" d="M10 12.5a.5.5 0 0 1-.5.5h-8a.5.5 0 0 1-.5-.5v-9a.5.5 0 0 1 .5-.5h8a.5.5 0 0 1 .5.5v2a.5.5 0 0 0 1 0v-2A1.5 1.5 0 0 0 9.5 2h-8A1.5 1.5 0 0 0 0 3.5v9A1.5 1.5 0 0 0 1.5 14h8a1.5 1.5 0 0 0 1.5-1.5v-2a.5.5 0 0 0-1 0v2z" />
              <path fillRule="evenodd" d="M15.854 8.354a.5.5 0 0 0 0-.708l-3-3a.5.5 0 0 0-.708.708L14.293 7.5H5.5a.5.5 0 0 0 0 1h8.793l-2.147 2.146a.5.5 0 0 0 .708.708l3-3z" />
            </svg>
            <span>Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
}
