import type { ReactNode } from 'react'
import { Body, Button, Container, Head, Heading, Hr, Html, Img, Link, Preview, Tailwind, Text, pixelBasedPreset } from 'react-email'
import { APP_URL } from '../../lib/app-url'

interface LayoutProps {
  preview: string
  title: string
  children: ReactNode
  footer: string
}

export function Layout({ preview, title, children, footer }: LayoutProps) {
  return (
    <Html lang="it" dir="ltr">
      <Tailwind config={{ presets: [pixelBasedPreset] }}>
        <Head />
        <Body className="m-0 bg-[#f5f6fa] font-sans text-[#1b2032]">
          <Preview>{preview}</Preview>
          <Container className="mx-auto my-6 max-w-[500px] table-fixed rounded-2xl bg-white px-6 py-7">
            <Text className="m-0 text-xl font-bold tracking-tight text-[#3655d8]">
              <Img src={`${APP_URL}/icon.png`} width={32} height={32} alt="" className="mr-2 inline-block align-middle" />
              <span className="align-middle">T-Board</span>
            </Text>
            <Heading as="h1" className="mb-3 mt-6 text-2xl font-semibold tracking-tight">
              {title}
            </Heading>
            {children}
            <Hr className="my-6 border-0 border-t border-solid border-[#e6e8ef]" />
            <Text className="m-0 text-sm text-[#545d73]">{footer}</Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  )
}

export function ActionLink({ url, label }: { url: string; label: string }) {
  return (
    <>
      <Button href={url} className="mt-2 box-border rounded-lg bg-[#3655d8] px-5 py-3 text-base font-semibold text-white no-underline">
        {label}
      </Button>
      <Text data-skip-in-text="true" className="mb-0 mt-5 text-sm text-[#545d73]">
        Se il pulsante non funziona, copia il link nel browser.
        <br />
        <Link href={url} className="break-all text-[#3655d8]">
          {url}
        </Link>
      </Text>
    </>
  )
}
