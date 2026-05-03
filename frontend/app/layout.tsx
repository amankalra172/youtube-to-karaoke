import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "YouTube to Karaoke",
  description:
    "Strip vocals from any YouTube song. Download an instrumental karaoke track and an isolated vocal track as 320 kbps MP3s.",
  openGraph: {
    title: "YouTube to Karaoke",
    description: "Free vocal remover — paste a YouTube URL, download karaoke-ready MP3s.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
