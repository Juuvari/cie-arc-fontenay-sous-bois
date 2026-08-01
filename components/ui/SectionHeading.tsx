export function SectionHeading({
  kicker,
  title,
  level = 2,
}: {
  kicker: string
  title: string
  /** Heading level for `title`. Defaults to 2 (a subsection heading within
   * a page that has its own `<h1>` elsewhere, e.g. the homepage). Pages
   * where this is the page's only heading (no `<h1>` above it) should pass
   * 1. */
  level?: 1 | 2
}) {
  const Heading = level === 1 ? 'h1' : 'h2'

  return (
    <div className="mb-7">
      {/* eyebrow-caps is small text (0.625rem); --laiton only clears 3:1,
          so the kicker uses --foret (4.5:1+) instead, per the brief's own
          rule that small text must meet AA. */}
      <p className="eyebrow-caps mb-2 text-foret">{kicker}</p>
      <Heading className="mb-3 text-3xl">{title}</Heading>
      <div className="h-px w-[54px] bg-laiton" />
    </div>
  )
}
