import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "电子教材系统",
  description: "培训课程电子教材上课使用系统"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
