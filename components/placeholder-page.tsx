// Temporary page body for routes whose feature is still being built.
export function PlaceholderPage({ title, description }: { title: string; description: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="flex max-w-sm flex-col gap-2 text-center">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground text-pretty">{description}</p>
      </div>
    </main>
  )
}
