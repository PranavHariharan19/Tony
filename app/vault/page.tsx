"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CryptoJS from "crypto-js";
import { getVaultStatus, setupVault, verifyVault } from "./actions";
import { markVaultSessionUnlocked } from "@/lib/vault-event-link";
import { AppSidebar } from "@/components/app-sidebar";

export default function VaultPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "needs_setup" | "ready" | "unauthorized">("ready");
  const [error, setError] = useState<string | null>(null);
  const [loadingAction, setLoadingAction] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isTextSecuritySupported, setIsTextSecuritySupported] = useState(true);

  useEffect(() => {
    setIsTextSecuritySupported(
      typeof window !== "undefined" &&
      ("webkitTextSecurity" in document.documentElement.style || "-webkit-text-security" in document.documentElement.style)
    );
  }, []);

  useEffect(() => {
    try {
      const cached = localStorage.getItem("vault_setup_status");
      if (cached === "needs_setup" || cached === "ready") {
        setStatus(cached as any);
      }
    } catch {}
    router.prefetch("/vault/dashboard");
    getVaultStatus().then((res) => {
      if (res.status && res.status !== "loading") {
        setStatus(res.status as "needs_setup" | "ready" | "unauthorized");
        if (res.status === "ready" || res.status === "needs_setup") {
          localStorage.setItem("vault_setup_status", res.status);
        }
      }
    });
  }, [router]);

  if (status === "unauthorized") {
    return (
      <div className="relative min-h-screen flex items-center justify-center bg-[#E4DDD3]">
        <div className="bg-white/70 backdrop-blur-2xl border border-[#17211F]/10 rounded-[32px] p-8 shadow-xl max-w-md w-full mx-4 text-center">
          <p className="font-bold text-[#17211F]">Unauthorized. Please log in.</p>
          <Link href="/" prefetch={true} className="mt-4 inline-block text-sm font-bold text-[#00A19B]">
            Return to Login
          </Link>
        </div>
      </div>
    );
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoadingAction(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const password = (formData.get("vault_auth_token") || formData.get("password")) as string;
    
    if (!password) {
      setError("Password is required");
      setLoadingAction(false);
      return;
    }

    try {
      // Hash the master password on the client side so the server never sees the plaintext
      const hashedPassword = CryptoJS.SHA256(password).toString();
      
      const newFormData = new FormData();
      newFormData.append("password", hashedPassword);

      let res;
      if (status === "needs_setup") {
        res = await setupVault(newFormData);
        if (res?.success) {
          localStorage.setItem("vault_setup_status", "ready");
          setStatus("ready");
          setError(null);
        }
      } else {
        res = await verifyVault(newFormData);
        if (res?.success) {
          markVaultSessionUnlocked();
          if (res.items) {
            try {
              sessionStorage.setItem("vault_cached_items", JSON.stringify(res.items));
            } catch {}
          }
          router.push('/vault/dashboard');
          return;
        }
      }

      if (res?.error) {
        setError(res.error);
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      setError("Encryption failed: " + errorMessage);
    } finally {
      setLoadingAction(false);
    }
  }

  return (
    <div className="relative min-h-screen flex flex-col xl:flex-row bg-[#E4DDD3]">
      <AppSidebar />
      <div className="flex-1 flex items-center justify-center p-4">
      <div className="bg-white/70 backdrop-blur-2xl border border-[#17211F]/10 rounded-[32px] p-8 shadow-xl max-w-md w-full mx-4">
        <header className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-[#00A19B] rounded-2xl shadow-[0_12px_28px_rgba(0,161,155,0.28)] mb-6">
            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" fill="white" viewBox="0 0 16 16">
              <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM5 8h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/>
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-[#17211F]">Secure Vault</h1>
          <p className="mt-2 text-[#17211F]/60 font-medium">
            {status === "needs_setup" ? "Create your master password" : "Enter your master password"}
          </p>
        </header>

        <form onSubmit={onSubmit} className="space-y-4" autoComplete="off">
          {/* Decoy hidden inputs to prevent Chrome autofill heuristics from attaching to the real input */}
          <div style={{ position: "absolute", left: "-9999px", opacity: 0, height: 0, width: 0, overflow: "hidden" }} aria-hidden="true">
            <input type="text" name="fake_user" tabIndex={-1} autoComplete="off" />
            <input type="password" name="fake_pass" tabIndex={-1} autoComplete="off" />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-[#17211F]/60 uppercase ml-1">Master Password</label>
            <div className="relative">
              <input
                required
                autoFocus
                name="vault_auth_token"
                id="vault_auth_token"
                type={isTextSecuritySupported ? "text" : (showPassword ? "text" : "password")}
                autoComplete="one-time-code"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                data-form-type="other"
                aria-autocomplete="none"
                placeholder="••••••••"
                style={{
                  WebkitTextSecurity: showPassword ? "none" : "disc",
                } as React.CSSProperties}
                className={`w-full bg-white/50 border border-[#17211F]/10 rounded-2xl px-5 py-3 pr-11 text-sm font-medium focus:outline-none focus:border-[#00A19B] focus:ring-4 focus:ring-[#00A19B]/10 transition-all text-[#17211F] ${
                  showPassword ? "vault-secure-input-revealed" : "vault-secure-input"
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#17211F]/40 hover:text-[#17211F] p-1 transition-colors"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
                    <path d="M10.79 12.912l-1.614-1.615a3.5 3.5 0 0 1-4.474-4.474l-2.06-2.06C.938 6.278 0 8 0 8s3 5.5 8 5.5a7.029 7.029 0 0 0 2.79-.588zM5.21 3.088A7.028 7.028 0 0 1 8 2.5c5 0 8 5.5 8 5.5s-.939 1.721-2.641 3.238l-2.062-2.062a3.5 3.5 0 0 0-4.474-4.474L5.21 3.089z"/>
                    <path d="M5.525 7.646a2.5 2.5 0 0 0 2.829 2.829l-2.83-2.829zm4.95.708-2.829-2.83a2.5 2.5 0 0 1 2.829 2.829zm3.171 6-12-12 .708-.708 12 12-.708.708z"/>
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
                    <path d="M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/>
                    <path d="M0 8s3-5.5 8-5.5S16 8 16 8s-3 5.5-8 5.5S0 8 0 8zm8 3.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/>
                  </svg>
                )}
              </button>
            </div>
          </div>

          {error && (
            <p className="text-xs font-bold text-center p-3 rounded-xl bg-red-50 text-[#D56B68]">
              {error}
            </p>
          )}

          <button
            disabled={loadingAction}
            type="submit"
            className="w-full bg-[#00A19B] text-white font-bold py-4 rounded-2xl shadow-[0_12px_28px_rgba(0,161,155,0.28)] hover:-translate-y-0.5 active:scale-98 transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            {loadingAction ? (
              <>
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                <span>Unlocking...</span>
              </>
            ) : status === "needs_setup" ? "Set Password" : "Unlock Vault"}
          </button>
        </form>
        <div className="mt-6 text-center">
          <Link href="/calendar" prefetch={true} className="text-sm font-bold text-[#17211F]/60 hover:text-[#00A19B] transition-colors active:scale-95 inline-block">
            Return to Calendar
          </Link>
        </div>
      </div>
      </div>
    </div>
  );
}
