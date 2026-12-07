import type { Persona, PersonaCard } from "./personas";

const tex = String.raw;

const PHYSICS: PersonaCard[] = [
  {
    term: "Kinetic energy",
    meaning: tex`$E_k = \tfrac{1}{2}mv^2$`,
    example: tex`A car at twice the speed carries four times the $E_k$.`,
    notes:
      tex`The energy of motion. Doubling the speed quadruples it:

$$E_k = \tfrac{1}{2}m(2v)^2 = 4 \cdot \tfrac{1}{2}mv^2$$

Measured in joules, ` + "`J`.",
    hint: "Half, mass, speed squared",
  },
  {
    term: "Speed of light, $c$",
    meaning: tex`$c \approx 3.00 \times 10^8\,\text{m/s}$`,
  },
  {
    term: "$F = ma$",
    meaning: "Newton’s second law: force is mass times acceleration.",
  },
  {
    term: "Ohm’s law",
    meaning: "$V = IR$",
    example: tex`With $I = 2\,\text{A}$ and $R = 5\,\Omega$, the voltage is $V = 10\,\text{V}$.`,
  },
  {
    term: "Gravitational force",
    meaning: tex`$F = G\frac{m_1 m_2}{r^2$`,
    notes: "The closing brace is missing, so the formula shows as typed.",
  },
  {
    term: "Course fee",
    meaning: "$5 a month or $50 a year",
  },
];

const CHEMISTRY: PersonaCard[] = [
  { term: "Sulfuric acid", meaning: tex`$\ce{H2SO4}$` },
  {
    term: "Combustion of methane",
    meaning: tex`$\ce{CH4 + 2O2 -> CO2 + 2H2O}$`,
    notes: tex`Balanced: one carbon, four hydrogens and four oxygens on each side.

$$\ce{CH4 + 2O2 -> CO2 + 2H2O}$$`,
  },
  { term: "Ideal gas law", meaning: "$pV = nRT$" },
];

const JAVASCRIPT: PersonaCard[] = [
  {
    term: "`Array.prototype.map()`",
    meaning: "Returns a new array with a function applied to each element.",
    notes:
      "It never changes the array it is called on.\n\n```\n[1, 2, 3].map((n) => n * 2);\n// [2, 4, 6]\n```",
  },
  {
    term: "`const`",
    meaning: "Declares a name that cannot be assigned again.",
    example: "`const total = 0;` then `total = 1;` throws a `TypeError`.",
  },
];

export const EXAM: Persona = {
  id: "exam",
  name: "Theo",
  group: "Everyday",
  description:
    "Studying for physics, chemistry and JavaScript exams: formulas, chemical equations and code in every field, one broken formula and a price that stays text.",
  appLanguage: "en",
  reviewDays: [1, 2, 3, 5, 6, 8],
  dueNow: 6,
  decks: [
    {
      name: "Physics",
      description: "Mechanics and electricity.",
      defaultLanguage: "en",
      directions: "recognition",
      introducedDaysAgo: 9,
      cards: PHYSICS,
    },
    {
      name: "Chemistry",
      defaultLanguage: "en",
      directions: "recognition",
      introducedDaysAgo: 7,
      cards: CHEMISTRY,
    },
    {
      name: "JavaScript",
      defaultLanguage: "en",
      directions: "recognition",
      introducedDaysAgo: 4,
      cards: JAVASCRIPT,
    },
  ],
};
