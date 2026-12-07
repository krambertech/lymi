export const title = "Formulas and code on cards";

const tex = String.raw;
const DECK = "Physics";
const TERM = "Kinetic energy";
const MEANING = tex`$E_k = \tfrac{1}{2}mv^2$`;
const NOTES =
  tex`Doubling the speed quadruples it:

$$E_k = \tfrac{1}{2}m(2v)^2$$

Measured in joules, ` + "`J`.";
const PRICE = "Course fee";
const BROKEN = "Gravitational force";
const BROKEN_MEANING = tex`$F = G\frac{m_1 m_2}{r^2$`;
const OHM_DECK = "Electricity";
const OHM = "Ohm’s law";
const CODE_DECK = "JavaScript";
const CODE_TERM = "`Array.prototype.map()`";
const CODE_NOTES =
  "It never changes the array it is called on.\n\n```\n[1, 2, 3].map((n) => n * 2);\n```";

export async function env({ api }) {
  const json = (body) => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const deck = (name) =>
    api("/api/decks", json({ name, defaultLanguage: "en", directions: "recognition" }));
  const add = (deckId, cards) =>
    api(
      "/api/cards/batch",
      json({ cards: cards.map((card) => ({ deckId, enrich: false, ...card })) }),
    );
  const physics = await deck(DECK);
  await add(physics.id, [
    {
      term: TERM,
      meaning: MEANING,
      example: tex`At twice the speed a car carries four times the $E_k$.`,
      notes: NOTES,
    },
    { term: PRICE, meaning: "$5 a month or $50 a year" },
    { term: BROKEN, meaning: BROKEN_MEANING },
  ]);
  const ohm = await deck(OHM_DECK);
  await add(ohm.id, [{ term: OHM, meaning: "$V = IR$" }]);
  const code = await deck(CODE_DECK);
  await add(code.id, [
    {
      term: CODE_TERM,
      meaning: "Returns a new array with a function applied to each element.",
      notes: CODE_NOTES,
    },
  ]);
  return {
    DECK,
    TERM,
    PRICE,
    BROKEN,
    OHM_DECK,
    OHM,
    CODE_DECK,
    CODE_TERM_SPOKEN: String.raw`Array\.prototype\.map\(\)`,
  };
}

export async function check({ api }) {
  const { cards } = await api(`/api/cards?query=${encodeURIComponent(TERM)}`);
  const card = cards.find((c) => c.term === TERM);
  if (card?.meaning !== MEANING || card.notes !== NOTES) {
    throw new Error(`“${TERM}” is not stored with its formula source`);
  }
  return card;
}
