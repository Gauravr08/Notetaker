import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Space_Grotesk, Space_Mono } from "next/font/google";
import "./globals.css";

const grotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-grotesk",
});

const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-mono",
});

export const metadata: Metadata = {
  title: "Folio — Notes that stick",
  description:
    "Binders, sections and numbered pages for deliberate note-taking and revision.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${grotesk.variable} ${spaceMono.variable} h-full antialiased`}
    >
      <body className="h-full overflow-hidden bg-paper font-sans text-ink">
        {children}
      </body>
    </html>
  );
}
