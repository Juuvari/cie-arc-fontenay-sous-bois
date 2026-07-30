import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Compagnie d'Arc de Fontenay-sous-Bois",
  description:
    "Compagnie d'arc héritière de la chevalerie, à Fontenay-sous-Bois.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
