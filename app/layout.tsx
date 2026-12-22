import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { IBM_Plex_Sans, IBM_Plex_Mono } from 'next/font/google'

import { SidebarStateScript } from '@/components/t-board/workspace-frame'
import { Notifications } from '@/components/ui/notifications'
import { isProduction } from '@/lib/app-url'

import './globals.css'

const plexSans = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-plex-sans' })
const plexMono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-plex-mono' })

export const metadata: Metadata = {
  title: 'T-Board — messaggi e progetti',
  description: 'Conversazioni e progetti condivisi tra persone e agenti. Accesso su invito.',
  icons: { icon: '/icon.svg' },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#f5f6fa',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="it" data-sidebar="expanded" suppressHydrationWarning className={`bg-background ${plexSans.variable} ${plexMono.variable}`}>
      <body className="font-sans antialiased">
        <SidebarStateScript />
        {children}
        <Notifications />
        {process.env.VERCEL === '1' && isProduction() && <Analytics />}
      </body>
    </html>
  )
}
