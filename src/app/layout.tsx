import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ProctoringMediaProvider } from "@/components/proctoring/proctoring-media-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NewJaisa Proctored Assessment",
  description:
    "Proctored coding assessment for NewJaisa Technologies engineering and QA interns.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ProctoringMediaProvider>{children}</ProctoringMediaProvider>
      </body>
    </html>
  );
}
