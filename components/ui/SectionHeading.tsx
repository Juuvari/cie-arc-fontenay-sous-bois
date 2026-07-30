export function SectionHeading({
  kicker,
  title,
}: {
  kicker: string
  title: string
}) {
  return (
    <div className="mb-7">
      {/* eyebrow-caps is small text (0.625rem); --laiton only clears 3:1,
          so the kicker uses --foret (4.5:1+) instead, per the brief's own
          rule that small text must meet AA. */}
      <p className="eyebrow-caps mb-2 text-foret">{kicker}</p>
      <h2 className="mb-3 text-3xl">{title}</h2>
      <div className="h-px w-[54px] bg-laiton" />
    </div>
  )
}
