import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "One vault",
  description: "Testnet-only static wallet research prototype",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
