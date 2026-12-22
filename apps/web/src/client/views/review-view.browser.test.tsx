import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { knownReadings, type PronunciationDisplay } from "@lymi/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { messages } from "../../locales/en.po";
import { HintOffer, type HintOfferProps } from "../components/hint-offer";
import { aidSteps } from "../components/recall-aid";
import { queueItem, queueItemHintPicture, queueItemPicture } from "../design/mock";
import type { CardImage, QueueItem } from "../lib/api";
import { GradeBar, ReviewCard } from "./review-view";

i18n.load("en", messages);
i18n.activate("en");

const noop = () => {};
const item = (card: Partial<QueueItem["card"]>): QueueItem => ({
  ...queueItem,
  card: { ...queueItem.card, ...card },
});

test("a revealed card shows its source, not its tags, and never who wrote it", async () => {
  await render(
    <I18nProvider i18n={i18n}>
      <ReviewCard
        item={item({
          meaningSource: "ai",
          exampleSource: "lesson",
          source: "Lesson 14",
          tags: ["verbs", "reflexive"],
        })}
        revealed
        animateReveal={false}
        onReveal={noop}
      />
    </I18nProvider>,
  );

  expect(page.getByRole("list", { name: "Tags" }).elements()).toHaveLength(0);
  const card = page.getByRole("region", { name: /Recognition card/ }).element();
  expect(card.textContent).not.toContain("AI");
  expect(card.textContent).toContain("Lesson 14");
  expect(card.textContent).not.toContain("verbs");
  expect(card.textContent).not.toContain("from lesson");
  expect(card.textContent).not.toContain("by you");
});

test("the learner's own text and no source carry no chip", async () => {
  await render(
    <I18nProvider i18n={i18n}>
      <ReviewCard
        item={item({ meaningSource: "manual", exampleSource: "manual", source: null, tags: [] })}
        revealed
        animateReveal={false}
        onReveal={noop}
      />
    </I18nProvider>,
  );

  const card = page.getByRole("region", { name: /Recognition card/ }).element();
  expect(card.textContent).not.toContain("by you");
  expect(card.textContent).not.toContain("AI");
  // The state chip alone; round speakers are buttons, not chips.
  expect(card.querySelectorAll(".rounded-full:not(button)")).toHaveLength(1);
});

test("a revealed card names its section in place of its source", async () => {
  await render(
    <I18nProvider i18n={i18n}>
      <ReviewCard
        item={item({ source: "Lesson 14 · Verbs and more" })}
        section="Lezione 3"
        revealed
        animateReveal={false}
        onReveal={noop}
      />
    </I18nProvider>,
  );

  const card = page.getByRole("region", { name: /Recognition card/ }).element();
  expect(card.textContent).toContain("Section");
  expect(card.textContent).toContain("Lezione 3");
  expect(card.textContent).not.toContain("Lesson 14");
});

test("a pronunciation that loads shows the spinner at once", async () => {
  await render(
    <I18nProvider i18n={i18n}>
      <ReviewCard
        item={item({ language: "et" })}
        revealed={false}
        onReveal={noop}
        onPlayAudio={noop}
        audioState="loading"
      />
    </I18nProvider>,
  );

  const button = page.getByRole("button", { name: "Play pronunciation" });
  await expect.element(button).toHaveAttribute("aria-disabled", "true");
  expect(button.element().querySelector(".animate-spin")).not.toBeNull();
});

// The hidden copy that sizes the card holds the answer before the reveal, so look at what shows.
const shown = (text: string) =>
  page
    .getByText(text, { exact: true })
    .elements()
    .filter((el) => !el.closest("[aria-hidden='true']") && el.checkVisibility());

async function reviewCue(
  card: Partial<QueueItem["card"]>,
  fsrsState: number,
  front?: PronunciationDisplay,
) {
  const cue = (revealed: boolean) => (
    <I18nProvider i18n={i18n}>
      <ReviewCard
        item={{ ...item(card), fsrsState }}
        deck={{ name: "汉语", language: "zh", pronunciationDisplay: front }}
        revealed={revealed}
        animateReveal={false}
        onReveal={noop}
      />
    </I18nProvider>
  );
  const screen = await render(cue(false));
  return { reveal: () => screen.rerender(cue(true)) };
}

// Pinyin drawn over the cue's characters, outside the hidden copy that sizes the card.
const pinyinShown = () =>
  [...document.querySelectorAll("rt")]
    .filter(
      (rt) =>
        !rt.parentElement?.closest("[aria-hidden='true']") &&
        rt.checkVisibility({ visibilityProperty: true }),
    )
    .map((rt) => rt.textContent);

const pinyinLine = () => shown("xuéxí").filter((el) => !el.classList.contains("sr-only"));

test("a Known Chinese card's pinyin waits over the term for the reveal", async () => {
  const { reveal } = await reviewCue({ term: "学习", language: "zh", pronunciation: "xuéxí" }, 2);
  expect(pinyinShown()).toEqual([]);
  await reveal();
  await expect.poll(pinyinShown).toEqual(["xué", "xí"]);
  // Drawn over the term, so only the screen reader's line repeats it.
  expect(pinyinLine()).toHaveLength(0);
});

test("a New or Learning Chinese card draws its pinyin over each character on the cue", async () => {
  const { reveal } = await reviewCue({ term: "学习", language: "zh", pronunciation: "xuéxí" }, 1);
  expect(pinyinShown()).toEqual(["xué", "xí"]);
  expect(pinyinLine()).toHaveLength(0);
  await reveal();
  await expect.poll(() => shown("to hurry up, to get a move on")).toHaveLength(1);
  expect(pinyinShown()).toEqual(["xué", "xí"]);
});

test("a Chinese card shows its pinyin as its own line once the learner turns adaptive pronunciation off", async () => {
  const { reveal } = await reviewCue(
    { term: "学习", language: "zh", pronunciation: "xuéxí" },
    1,
    "separate",
  );
  expect(pinyinShown()).toEqual([]);
  expect(pinyinLine()).toHaveLength(0);
  await reveal();
  await expect.poll(pinyinLine).toHaveLength(1);
  expect(pinyinShown()).toEqual([]);
});

test("a Japanese card charts its pitch under the term only after the reveal", async () => {
  const { reveal } = await reviewCue(
    { term: "図書館", language: "ja", pronunciation: "としょかん [2]" },
    2,
  );
  const chart = () =>
    page
      .getByRole("img", { name: "としょかん, pitch falls after sound 2" })
      .elements()
      .filter((el) => !el.closest("[aria-hidden='true']") && el.checkVisibility());
  expect(chart()).toHaveLength(0);
  await reveal();
  expect(chart()).toHaveLength(1);
  expect(shown("としょかん [2]")).toHaveLength(0);
  expect(document.querySelector("rt")?.checkVisibility({ visibilityProperty: true })).toBe(false);
});

test("the chart stands in for a pronunciation line the learner keeps separate", async () => {
  const { reveal } = await reviewCue(
    { term: "図書館", language: "ja", pronunciation: "としょかん [2]" },
    2,
    "separate",
  );
  await reveal();
  expect(shown("としょかん")).toHaveLength(0);
  await expect.element(page.getByRole("img", { name: /pitch falls after sound 2/ })).toBeVisible();
});

test("一点儿 gives 儿 to the erhua syllable before it", async () => {
  await reviewCue({ term: "一点儿", language: "zh", pronunciation: "yì diǎnr" }, 0);
  expect(pinyinShown()).toEqual(["yì", "diǎnr"]);
  const ruby = [...document.querySelectorAll("ruby")].find((el) =>
    el.textContent?.includes("diǎnr"),
  );
  expect(ruby?.firstChild?.textContent).toBe("点儿");
});

test("a traditional Chinese card draws pinyin over its characters", async () => {
  await reviewCue({ term: "學習", language: "zh-TW", pronunciation: "xué xí" }, 0);
  expect(pinyinShown()).toEqual(["xué", "xí"]);
});

// A stress mark is drawn in place, so the marked and plain terms are each whole text.
const drawn = (text: string) => shown(text).filter((el) => !el.classList.contains("sr-only"));
const spoken = (text: string) =>
  [...document.querySelectorAll(".sr-only")].filter((el) => el.textContent === text);

test("a New or Learning Russian card draws its stress in place on the cue", async () => {
  const { reveal } = await reviewCue({ term: "замок", language: "ru", pronunciation: "замо́к" }, 1);
  expect(drawn("замо́к")).toHaveLength(1);
  expect(drawn("замок")).toHaveLength(0);
  expect(spoken("замо́к")).toHaveLength(0);
  await reveal();
  await expect.poll(() => shown("to hurry up, to get a move on")).toHaveLength(1);
  // The cue already shows the stress, so no line under the answer repeats it.
  expect(drawn("замо́к")).toHaveLength(1);
  // The marks are the term's own text, so a screen reader hears them once too.
  expect(spoken("замо́к")).toHaveLength(0);
});

test("a Known Russian card's cue is the plain term until the reveal", async () => {
  const { reveal } = await reviewCue({ term: "замок", language: "ru", pronunciation: "за́мок" }, 2);
  expect(drawn("замок")).toHaveLength(1);
  expect(drawn("за́мок")).toHaveLength(0);
  await reveal();
  await expect.poll(() => drawn("за́мок")).toHaveLength(1);
  expect(drawn("замок")).toHaveLength(0);
});

test("another language's reading waits for the reveal, even on a New card", async () => {
  const { reveal } = await reviewCue({ term: "학교", language: "ko", pronunciation: "학꾜" }, 0);
  expect(shown("학꾜")).toHaveLength(0);
  await reveal();
  await expect.poll(() => shown("학꾜")).toHaveLength(1);
});

test("a relearning card under review says Forgotten", async () => {
  await render(
    <I18nProvider i18n={i18n}>
      <ReviewCard item={{ ...queueItem, fsrsState: 3 }} revealed={false} onReveal={noop} />
    </I18nProvider>,
  );

  const text = page.getByRole("region", { name: /Recognition card/ }).element().textContent ?? "";
  expect(text).toContain("Forgotten");
  expect(text).not.toContain("recently");
});

test("a Japanese cue draws furigana until the card is Known, keeps its room, and always after the reveal", async () => {
  const japanese = (fsrsState: number): QueueItem => ({
    ...queueItem,
    fsrsState,
    card: {
      ...queueItem.card,
      term: "食べる",
      language: "ja",
      pronunciation: "たべる",
      example: "毎朝[まいあさ]パンを食[た]べます。",
    },
  });
  const cue = () =>
    page
      .getByRole("region", { name: /Recognition card/ })
      .element()
      .querySelector("p[lang]");
  const reading = () => cue()?.querySelector("rt") as HTMLElement;
  const shown = (rt: HTMLElement) => getComputedStyle(rt).visibility === "visible";
  const card = (fsrsState: number, revealed: boolean) => (
    <I18nProvider i18n={i18n}>
      <ReviewCard
        item={japanese(fsrsState)}
        revealed={revealed}
        animateReveal={false}
        onReveal={noop}
      />
    </I18nProvider>
  );

  const fresh = await render(card(0, false));
  expect(reading().textContent).toBe("た");
  expect(shown(reading())).toBe(true);
  // The parentheses are the fallback for a browser without ruby.
  expect(cue()?.textContent).toBe("食(た)べる");
  const height = cue()?.getBoundingClientRect().height;

  await fresh.rerender(card(1, false));
  expect(shown(reading())).toBe(true);

  await fresh.rerender(card(2, false));
  await expect.poll(() => shown(reading())).toBe(false);
  expect(cue()?.getBoundingClientRect().height).toBe(height);
  // Nothing a learner or a screen reader can reach says the reading either; the hidden copy that
  // sizes the card holds the answer.
  const said = page
    .getByText("たべる", { exact: true })
    .elements()
    .filter((el) => !el.closest("[aria-hidden='true']"));
  expect(said).toHaveLength(0);

  await fresh.rerender(card(2, true));
  await expect.poll(() => shown(reading())).toBe(true);
  const example = [...document.querySelectorAll("rt")].map((rt) => rt.textContent);
  expect(example).toEqual(expect.arrayContaining(["まいあさ", "た"]));
});

test("an example's reading fades over a Known word and keeps its room", async () => {
  const japanese: QueueItem = {
    ...queueItem,
    fsrsState: 2,
    card: {
      ...queueItem.card,
      term: "毎朝",
      language: "ja",
      pronunciation: "まいあさ",
      example: "毎朝[まいあさ]パンを食[た]べます。食事[しょくじ]も。",
    },
  };
  const known = knownReadings([
    { term: "食べる", pronunciation: "たべる", language: "ja", known: true },
  ]);
  const example = () =>
    [
      ...page
        .getByText(/パンを/)
        .element()
        .querySelectorAll("rt"),
    ].map((rt) => ({
      reading: rt.textContent,
      shown: getComputedStyle(rt).visibility === "visible",
    }));
  const card = (knownReadings?: typeof known) => (
    <I18nProvider i18n={i18n}>
      <ReviewCard
        item={japanese}
        knownReadings={knownReadings}
        revealed
        animateReveal={false}
        onReveal={noop}
      />
    </I18nProvider>
  );
  const shown = await render(card());
  const height = page
    .getByText(/パンを/)
    .element()
    .getBoundingClientRect().height;
  await shown.rerender(card(known));
  await expect.poll(example).toEqual([
    { reading: "まいあさ", shown: true },
    { reading: "た", shown: false },
    { reading: "しょくじ", shown: true },
  ]);
  expect(
    page
      .getByText(/パンを/)
      .element()
      .getBoundingClientRect().height,
  ).toBe(height);
});

test("the head names the deck alone, and the mode only for a picture", async () => {
  // The picture loads through Query, so the picture card needs a client.
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider i18n={i18n}>
        <ReviewCard
          item={item({ language: "it" })}
          deck={{ name: "Verbi", language: "it" }}
          section="Lezione 3"
          revealed={false}
          onReveal={noop}
        />
        <ReviewCard
          item={{ ...queueItemPicture, card: { ...queueItemPicture.card, language: "et" } }}
          deck={{ name: "Driving", language: "it" }}
          revealed={false}
          onReveal={noop}
        />
      </I18nProvider>
    </QueryClientProvider>,
  );

  const text = page.getByRole("region", { name: /Recognition card/ }).element().textContent ?? "";
  expect(text).toContain("Verbi");
  // A lesson's topic is a hint, so the section waits for the answer; the hidden answer is in the DOM.
  const head = page.getByText("Verbi").element().parentElement?.parentElement;
  expect(head?.textContent).toBe("VerbiNew");
  expect(text).not.toContain("Recognition card");
  expect(text).not.toMatch(/Recognition(?! card)|Production/);

  const picture = page.getByRole("region", { name: "Picture card" }).element().textContent ?? "";
  expect(picture).toContain("Picture → meaning");
  expect(picture).toContain("ET");
});

test("the hint offer waits for the reveal, then opens from the foot of the card", async () => {
  const opened = vi.fn();
  const shown = vi.fn();
  const offer: HintOfferProps = {
    delay: 0,
    animate: false,
    parked: false,
    onOpen: opened,
    onShown: shown,
  };
  const screen = await render(
    <I18nProvider i18n={i18n}>
      <ReviewCard item={item({})} revealed={false} onReveal={noop} offer={offer} />
    </I18nProvider>,
  );
  expect(page.getByRole("button", { name: /Try a hint/ }).elements()).toHaveLength(0);

  await screen.rerender(
    <I18nProvider i18n={i18n}>
      <ReviewCard item={item({})} revealed animateReveal={false} onReveal={noop} offer={offer} />
    </I18nProvider>,
  );
  const button = page.getByRole("button", { name: /Try a hint/ });
  await expect.element(button).toBeVisible();
  await expect.poll(() => shown.mock.calls.length).toBeGreaterThan(0);
  // A screen reader hears of it once it can be seen.
  await expect
    .poll(() => page.getByRole("status").element().textContent)
    .toContain("You can add a hint.");
  await button.click();
  expect(opened).toHaveBeenCalled();
});

test("a tap where the offer will be, before it has arrived, opens nothing", async () => {
  const opened = vi.fn();
  await render(
    <I18nProvider i18n={i18n}>
      <HintOffer delay={60} animate parked={false} onOpen={opened} onShown={noop} />
    </I18nProvider>,
  );
  const offer = page.getByRole("button", { name: /Try a hint/, includeHidden: true });
  await expect.element(offer).toHaveAttribute("inert");
  // Forced, because Playwright rightly waits on an inert control; the tap still lands where it is.
  await offer.click({ force: true });
  expect(opened).not.toHaveBeenCalled();
});

/** A card on a phone's width, with the speaker a term's last letters hold on to. */
async function renderCue(
  card: Partial<QueueItem["card"]>,
  mode = queueItem.mode,
  revealed = false,
) {
  await render(
    <I18nProvider i18n={i18n}>
      <div className="flex h-[720px] w-[393px] flex-col">
        <ReviewCard
          item={{ ...item(card), mode }}
          revealed={revealed}
          animateReveal={false}
          onReveal={noop}
          onPlayAudio={noop}
        />
      </div>
    </I18nProvider>,
  );
  const text = page.getByRole("region").element().querySelector<HTMLElement>("p[data-fit-words]");
  if (!text) throw new Error("the card drew no cue");
  return {
    size: () => getComputedStyle(text).fontSize,
    reading: () => text.querySelector("rt"),
    /** How far the term's reading, or the whole cue without one, runs past the end of its box. */
    past: () => {
      const end = text.getBoundingClientRect().right;
      const drawn = text.querySelector("rt") ?? text;
      return drawn.getBoundingClientRect().right - end;
    },
  };
}

/** A reading's text, one entry for each line it draws on. */
function readingLines(reading: Element | null) {
  const node = reading?.firstChild;
  if (!(node instanceof Text)) throw new Error("the term drew no reading");
  const lines: { top: number; text: string }[] = [];
  const range = document.createRange();
  for (let at = 0; at < node.length; at++) {
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const top = range.getClientRects()[0]?.top ?? 0;
    const line = lines.at(-1);
    if (line && Math.abs(line.top - top) < 4) line.text += node.data[at];
    else lines.push({ top, text: node.data[at] ?? "" });
  }
  return lines.map((line) => line.text);
}

const japanese = { language: "ja", pronunciation: "とうきょうとっきょきょかきょくちょう" };

test("a word that fits the line keeps the cue's largest size", async () => {
  const { size } = await renderCue({ term: "Kraftfahrzeug", language: "de" });
  await expect.poll(size).toBe("38px");
});

test("a word wider than the line steps the cue down the type scale", async () => {
  const { size } = await renderCue({
    term: "Kraftfahrzeughaftpflichtversicherung",
    language: "de",
  });
  await expect.poll(size).toBe("24px");
});

test("a term too wide for the answer's line sizes the card before its reveal", async () => {
  const { size } = await renderCue(
    { term: "Kraftfahrzeughaftpflichtversicherung", language: "de", meaning: "car insurance" },
    { cue: "meaning", target: "term" },
  );
  await expect.poll(size).toBe("24px");
});

test("a reading wider than the line steps the cue down and stays in its box", async () => {
  const { size, past } = await renderCue({ ...japanese, term: "東京特許許可局長" });
  await expect.poll(size).toBe("30px");
  expect(past()).toBeLessThanOrEqual(0);
});

test("a reading too long for the smallest size wraps inside its box", async () => {
  const { size, past, reading } = await renderCue({
    term: "東京特許許可局長今日急遽許可却下",
    language: "ja",
    pronunciation: `${japanese.pronunciation}きょうきゅうきょきょかきゃっかとうきょう`,
  });
  await expect.poll(size).toBe("24px");
  expect(past()).toBeLessThanOrEqual(0);
  // A second line never opens on a small kana, which belongs with the kana before it.
  const lines = readingLines(reading());
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines) expect(line).not.toMatch(/^[ゃゅょっ]/);
});

test("a reading that fits stays centred on its text's line beside an overlong cue", async () => {
  const { size } = await renderCue(
    {
      term: "食べる",
      language: "ja",
      pronunciation: "たべる",
      meaning: "Kraftfahrzeughaftpflichtversicherungsgesellschaft",
    },
    { cue: "meaning", target: "term" },
    true,
  );
  await expect.poll(size).toBe("24px");
  const ruby = page.getByRole("region").element().querySelector("ruby");
  const [base, kana] = [ruby?.firstChild, ruby?.nextSibling];
  const reading = ruby?.querySelector("rt");
  if (!base || !kana || !reading) throw new Error("the term drew no reading");
  const box = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect();
  };
  const middle = (rect: DOMRect) => rect.left + rect.width / 2;
  expect(Math.abs(box(base).bottom - box(kana).bottom)).toBeLessThan(2);
  expect(Math.abs(middle(box(base)) - middle(box(reading)))).toBeLessThan(1);
});

const hinted = item({ hint: "Speed up the brigade", hintSource: "ai", notes: "Reflexive." });

/** A card as review holds it: the aid steps taken live in the page, the card only draws them. */
function PeekHarness({
  card,
  onReveal,
  revealed = false,
  onShow = noop,
}: {
  card: QueueItem;
  onReveal: () => void;
  revealed?: boolean;
  onShow?: () => void;
}) {
  const [taken, setTaken] = useState(0);
  const [shown, setShown] = useState(false);
  const steps = aidSteps(card.card);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        {/* A stage of fixed height, as review gives the card, so the reveal is not a new size to fit. */}
        <div className="flex h-[640px] flex-col">
          <ReviewCard
            item={card}
            revealed={revealed}
            animateReveal={false}
            onReveal={onReveal}
            aid={
              steps.length
                ? {
                    steps,
                    taken,
                    shown,
                    animate: false,
                    onTake: () => setTaken((n) => Math.min(n + 1, steps.length)),
                    onShow: () => {
                      onShow();
                      setShown(true);
                    },
                  }
                : undefined
            }
          />
        </div>
      </I18nProvider>
    </QueryClientProvider>
  );
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

const visible = (text: string) => () =>
  page
    .getByText(text, { exact: false })
    .elements()
    // The status line says it aloud too; this is what is drawn.
    .filter(
      (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest("[role=status]"),
    );

test("a peek shows the hint under the cue and says it aloud, without turning the card", async () => {
  const onReveal = vi.fn();
  await render(<PeekHarness card={hinted} onReveal={onReveal} />);
  const card = page.getByRole("region", { name: /Recognition card/ });
  const status = card.getByRole("status");
  await expect.element(status).toHaveTextContent("");

  await card.getByRole("button", { name: /Peek at your hint/ }).click();
  await expect.element(status).toHaveTextContent("Hint: Speed up the brigade");
  expect(onReveal).not.toHaveBeenCalled();
  // The measuring copy holds the hint too, hidden; the peeked one is on show.
  await expect.poll(() => visible("Speed up the brigade")().length).toBe(1);
  // One step and it is taken, so nothing is left to press.
  expect(card.getByRole("button", { name: /Peek at your hint/ }).elements()).toHaveLength(0);
});

test("a peeked hint stays in its place under the cue through the reveal", async () => {
  const card = hinted;
  const { rerender } = await render(<PeekHarness card={card} onReveal={noop} />);
  await page.getByRole("button", { name: /Peek at your hint/ }).click();
  await expect.poll(() => visible("Speed up the brigade")().length).toBe(1);
  const cue = page.getByText("sbrigarsi", { exact: true }).element();
  const [hint] = visible("Speed up the brigade")();
  if (!hint) throw new Error("no hint on show");
  const offset = () => hint.getBoundingClientRect().top - cue.getBoundingClientRect().top;
  const before = offset();

  await rerender(<PeekHarness card={card} onReveal={noop} revealed />);
  await expect.element(page.getByText("Reflexive.")).toBeVisible();
  // The same line, not a second copy among the notes, at the same distance from the cue.
  expect(hint.isConnected).toBe(true);
  expect(visible("Speed up the brigade")()).toEqual([hint]);
  expect(offset()).toBe(before);
  const notes = page.getByText("Reflexive.").element();
  expect(hint.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(page.getByRole("button", { name: /Show hint/ }).elements()).toHaveLength(0);
});

test("revealed without a peek, the hint waits for Show hint, which puts it under the cue", async () => {
  const onShow = vi.fn();
  await render(<PeekHarness card={hinted} onReveal={noop} revealed onShow={onShow} />);
  const card = page.getByRole("region", { name: /Recognition card/ });
  await expect.poll(() => card.getByRole("status").element().textContent).toMatch(/^Answer:/);
  expect(visible("Speed up the brigade")()).toHaveLength(0);

  const show = card.getByRole("button", { name: /Show hint/ });
  await expect.element(show).toBeVisible();
  // The control stands in the hint's place: after the cue, before the rule and the answer.
  const cue = page.getByText("sbrigarsi", { exact: true }).element();
  const notes = page.getByText("Reflexive.").element();
  expect(
    cue.compareDocumentPosition(show.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    show.element().compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  await show.click();
  expect(onShow).toHaveBeenCalledOnce();
  await expect.poll(() => visible("Speed up the brigade")().length).toBe(1);
  await expect.element(card.getByRole("status")).toHaveTextContent("Hint: Speed up the brigade");
  expect(card.getByRole("button", { name: /Show hint/ }).elements()).toHaveLength(0);
  // The hint is the AI's, but review never says who wrote it.
  expect(card.element().textContent).not.toContain("AI");
});

const scene = {
  ...(queueItemHintPicture.card.hintImage as CardImage),
  description: "A maharaja at a door",
};
const sceneOnly = item({ hint: null, hintImage: scene });
const sceneShown = () =>
  page
    .getByRole("img", { name: "A maharaja at a door" })
    .elements()
    .filter((el) => el.checkVisibility({ visibilityProperty: true }));

test("a hint picture hides behind the same peek and says its description aloud", async () => {
  await render(<PeekHarness card={sceneOnly} onReveal={noop} />);
  const card = page.getByRole("region", { name: /Recognition card/ });
  const peek = card.getByRole("button", { name: /Peek at your hint/ });
  await expect.element(peek).toHaveAccessibleName(/^Peek at your hint/);
  expect(sceneShown()).toHaveLength(0);

  await peek.click();
  await expect.poll(() => sceneShown().length).toBe(1);
  await expect.element(card.getByRole("status")).toHaveTextContent("Hint: A maharaja at a door");
});

test("peeking at a picture alone with no description names it", async () => {
  const silent = item({ hint: null, hintImage: { ...scene, description: null } });
  await render(<PeekHarness card={silent} onReveal={noop} />);
  const card = page.getByRole("region", { name: /Recognition card/ });
  await card.getByRole("button", { name: /Peek at your hint/ }).click();
  await expect.element(card.getByRole("status")).toHaveTextContent("Hint: Picture");
  await expect.element(card.getByRole("img", { name: "Picture" })).toBeVisible();
});

test("revealed without a peek, a hint picture arrives with the answer, without Show hint", async () => {
  const withWords = item({ hint: "A maharaja waves from his house", hintImage: scene });
  await render(<PeekHarness card={withWords} onReveal={noop} revealed />);
  await expect.poll(() => sceneShown().length).toBe(1);
  await expect.poll(() => visible("A maharaja waves from his house")().length).toBe(1);
  expect(page.getByRole("button", { name: /Show hint/ }).elements()).toHaveLength(0);
  await expect
    .element(page.getByRole("status"))
    .toHaveTextContent("Answer: to hurry up, to get a move on");
});

test("a quick second tap on the peek does not turn the card", async () => {
  const onReveal = vi.fn();
  await render(<PeekHarness card={hinted} onReveal={onReveal} />);
  const card = page.getByRole("region", { name: /Recognition card/ });
  await card.getByRole("button", { name: /Peek at your hint/ }).dblClick();
  await expect.element(card.getByRole("status")).toHaveTextContent("Hint: Speed up the brigade");
  expect(onReveal).not.toHaveBeenCalled();
});

test("Show hint cannot be pressed until it has arrived, so a doubled reveal tap shows nothing", async () => {
  const onShow = vi.fn();
  await render(
    <I18nProvider i18n={i18n}>
      <div className="flex h-[640px] flex-col">
        <ReviewCard
          item={hinted}
          revealed
          animateReveal
          onReveal={noop}
          aid={{
            steps: aidSteps(hinted.card),
            taken: 0,
            shown: false,
            animate: true,
            onTake: noop,
            onShow,
          }}
        />
      </div>
    </I18nProvider>,
  );
  // Read at once rather than racing a click against the short arrival.
  const arriving = document.querySelector("[data-aid]")?.closest("[inert]");
  expect(arriving).toBeInstanceOf(HTMLElement);
  expect(arriving?.classList.contains("pointer-events-none")).toBe(true);
  await expect.poll(() => document.querySelector("[data-aid]")?.closest("[inert]")).toBeNull();
  expect(onShow).not.toHaveBeenCalled();
  await page.getByRole("button", { name: /Show hint/ }).click();
  expect(onShow).toHaveBeenCalledTimes(1);
});

test("a card without a hint has no peek control, and none after the reveal", async () => {
  const bare = item({ hint: null, hintSource: null });
  const { rerender } = await render(<PeekHarness card={bare} onReveal={noop} />);
  await expect.element(page.getByRole("button", { name: "Reveal the card" })).toBeInTheDocument();
  expect(page.getByRole("button", { name: /Peek at your hint/ }).elements()).toHaveLength(0);
  await rerender(<PeekHarness card={bare} onReveal={noop} revealed />);
  await expect.poll(() => page.getByRole("status").element().textContent).toMatch(/^Answer:/);
  expect(page.getByRole("button", { name: /Show hint/ }).elements()).toHaveLength(0);
});

const WHY = "You can’t choose Easy after peeking at your hint.";

test("after a peek Easy keeps its slot, locked: a press says why and grades nothing", async () => {
  const onGrade = vi.fn();
  await render(
    <I18nProvider i18n={i18n}>
      <GradeBar revealed aid="hint" onGrade={onGrade} />
    </I18nProvider>,
  );
  const easy = page.getByRole("button", { name: "Easy, locked" });
  await expect.element(easy).toHaveAttribute("aria-disabled", "true");
  await expect.element(easy).toHaveAccessibleDescription(WHY);
  // Forced, because Playwright rightly waits forever on a control marked unavailable.
  await easy.click({ force: true });
  await expect.element(page.getByRole("status").filter({ hasText: WHY })).toBeInTheDocument();
  expect(onGrade).not.toHaveBeenCalled();
  // A click leaves focus on the grades, where the review's keys still reach.
  await expect.element(page.getByRole("group", { name: "Choose a recall grade" })).toHaveFocus();
  await page.getByRole("button", { name: "Good" }).click();
  expect(onGrade).toHaveBeenCalledWith(3);
  const buttons = page
    .getByRole("group", { name: "Choose a recall grade" })
    .getByRole("button")
    .elements();
  expect(buttons).toHaveLength(4);
  expect(buttons[3]?.getAttribute("aria-label")).toBe("Easy, locked");
});

test("Easy's key after a peek shows the same reason each time it is pressed", async () => {
  const bar = (nudge: number) => (
    <I18nProvider i18n={i18n}>
      <GradeBar revealed aid="hint" lockedNudge={nudge} onGrade={noop} />
    </I18nProvider>
  );
  const { rerender } = await render(bar(0));
  const status = page.getByRole("status").filter({ hasText: WHY });
  expect(status.elements()).toHaveLength(0);
  await rerender(bar(1));
  await expect.element(status).toBeInTheDocument();
});

test("the hover tooltip stands aside while the tip says why", async () => {
  await render(
    <I18nProvider i18n={i18n}>
      <GradeBar revealed aid="hint" onGrade={noop} />
    </I18nProvider>,
  );
  const easy = page.getByRole("button", { name: "Easy, locked" });
  const tooltip = () => document.querySelector('[data-slot="tooltip-content"]');
  await easy.hover();
  await expect.poll(tooltip).not.toBeNull();
  await easy.click({ force: true });
  await expect.poll(() => document.querySelector('[data-slot="popover-content"]')).not.toBeNull();
  await expect.poll(tooltip).toBeNull();
});
