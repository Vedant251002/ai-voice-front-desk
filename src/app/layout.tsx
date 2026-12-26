import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = localFont({ src: "./fonts/GeistVF.woff", variable: "--font-geist-sans", weight: "100 900" });

export const metadata: Metadata = {
  title: "AI Voice Front Desk · An AI receptionist for any appointment-based business",
  icons: { icon: "/favicon.svg" },
  description:
    "An AI receptionist that answers calls, books, moves and cancels appointments, reservations and visits, answers questions and takes messages, day and night. Try it as a clinic, a salon, a restaurant, a home repair service or a professional office.",
};

export const viewport: Viewport = { themeColor: "#060912", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} antialiased`}>{children}</body>
    </html>
  );
}
