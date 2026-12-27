import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import LiveScoreWidget from "@/components/live-score-widget";
import KeyboardNavigation from "@/components/keyboard-navigation";
import { VoiceAssistantProvider } from "@/components/voice-assistant-provider";
import { VoiceAssistantDrawer } from "@/components/voice-assistant-drawer";
import { MobileVoiceFab } from "@/components/mobile-voice-fab";

export const metadata: Metadata = {
  title: "Tony",
  description: "Your AI-powered personal assistant, dynamic calendar, sports schedule tracker, and secure vault.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.png", sizes: "48x48", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Tony",
  },
};

export const viewport: Viewport = {
  themeColor: "#00A19B",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <AuthProvider>
          <VoiceAssistantProvider>
            <KeyboardNavigation />
            {children}
            <VoiceAssistantDrawer />
            <MobileVoiceFab />
            <LiveScoreWidget />
          </VoiceAssistantProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
