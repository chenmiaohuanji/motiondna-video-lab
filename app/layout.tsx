import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const origin = host ? `${protocol}://${host}` : "https://motiondna.example";
  const description = "提取参考视频的镜头语言、构图、光影、色彩与节奏，生成属于你的全新短片。";

  return {
    title: "MotionDNA 视频风格实验室",
    description,
    icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
    openGraph: {
      title: "MotionDNA 视频风格实验室",
      description,
      images: [{ url: `${origin}/og.png`, width: 1200, height: 630, alt: "MotionDNA 视频风格实验室" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "MotionDNA 视频风格实验室",
      description,
      images: [`${origin}/og.png`],
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
