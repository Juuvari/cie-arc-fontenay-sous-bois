import { SectionHeading } from '@/components/ui/SectionHeading'

export const DISCIPLINES = [
  { name: 'FITA', description: 'Tir en extérieur sur cibles anglaises, de 30 à 90 mètres.' },
  { name: 'Salle', description: 'Tir en intérieur à 18 mètres, de novembre à mars.' },
  { name: 'Beursault', description: 'Tir traditionnel au jeu d\'arc, propre aux compagnies.' },
  { name: 'Fédéral', description: 'Deux distances, deux blasons : le format fédéral 2×50.' },
  { name: 'Loisir', description: 'Tirer pour le plaisir, sans compétition ni classement.' },
]

export function DisciplinesGrid() {
  return (
    <section className="mb-20">
      <SectionHeading kicker="Pratiquer" title="Nos disciplines" />

      <ul className="grid gap-6 md:grid-cols-3">
        {DISCIPLINES.map((discipline) => (
          <li key={discipline.name} className="border-t border-laiton/40 pt-4">
            <h3 className="mb-2 text-lg">{discipline.name}</h3>
            <p className="text-sm leading-relaxed text-secondaire">
              {discipline.description}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
