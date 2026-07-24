import type { Metadata } from "next";
import { GameSocketProvider } from "@/lib/GameSocketProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Robo Rumble",
  description: "Online multiplayer programming robot arena",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Orbitron:wght@500;700;800&family=IBM+Plex+Sans:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <GameSocketProvider>{children}</GameSocketProvider>
      </body>
    </html>
  );
}
