import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { describe, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { messages } from "../../locales/en.po";
import { ExampleLines } from "./example-lines";

i18n.load("en", messages);
i18n.activate("en");

async function renderSentence() {
  const onPlay = vi.fn();
  const onCard = vi.fn();
  await render(
    <I18nProvider i18n={i18n}>
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- stands in for the review card's tap */}
      <div onClick={onCard}>
        <ExampleLines
          example="Ho prenotato un tavolo per due."
          language="it"
          translation="I booked a table for two."
          speaker={<button type="button">Play example</button>}
          onPlay={onPlay}
        />
      </div>
    </I18nProvider>,
  );
  return { onPlay, onCard, sentence: page.getByText("Ho prenotato un tavolo per due.") };
}

describe("the example sentence in review", () => {
  test("a click on the sentence plays it and stays off the card, so a touch never opens the card's menu", async () => {
    const { onPlay, onCard, sentence } = await renderSentence();
    await userEvent.click(sentence);
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onCard).not.toHaveBeenCalled();
  });

  test("the second click of a double click does not play, so a quick tap after the reveal makes no clip", async () => {
    const { onPlay, sentence } = await renderSentence();
    sentence.element().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    expect(onPlay).not.toHaveBeenCalled();
  });

  test("a click that ends a drag selection does not play", async () => {
    const { onPlay, sentence } = await renderSentence();
    const text = sentence.element();
    window.getSelection()?.selectAllChildren(text);
    text.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(onPlay).not.toHaveBeenCalled();
    window.getSelection()?.removeAllRanges();
  });
});

describe("the example block's speaker", () => {
  test("sits level with the sentence's first line", async () => {
    await render(
      <I18nProvider i18n={i18n}>
        <ExampleLines
          example="Der Hund schläft."
          language="de"
          speaker={
            <button type="button" className="size-6">
              Play example
            </button>
          }
        />
      </I18nProvider>,
    );
    const middle = (box: DOMRect) => box.top + box.height / 2;
    const speaker = page.getByRole("button", { name: "Play example" }).element();
    const sentence = page.getByText("Der Hund schläft.").element();
    const apart =
      middle(speaker.getBoundingClientRect()) - middle(sentence.getBoundingClientRect());
    expect(Math.abs(apart)).toBeLessThan(1);
  });

  test("a right-to-left sentence keeps clear of the corner in a left-to-right interface", async () => {
    await render(
      <I18nProvider i18n={i18n}>
        <div style={{ width: 280 }}>
          <ExampleLines
            example="ذهبت إلى السوق صباح اليوم لشراء الخبز والفاكهة مع صديقتي القديمة من المدرسة."
            language="ar"
            speaker={
              <button type="button" className="size-6">
                Play example
              </button>
            }
          />
        </div>
      </I18nProvider>,
    );
    const speaker = page.getByRole("button", { name: "Play example" }).element();
    const sentence = document.querySelector('p[lang="ar"]') as HTMLElement;
    const words = document.createRange();
    words.selectNodeContents(sentence);
    expect(words.getBoundingClientRect().right).toBeLessThanOrEqual(
      speaker.getBoundingClientRect().left,
    );
  });
});

describe("an example's block", () => {
  async function inset(props: Parameters<typeof ExampleLines>[0]) {
    await render(
      <I18nProvider i18n={i18n}>
        <div data-testid="column" style={{ width: 320 }}>
          <ExampleLines {...props} />
        </div>
      </I18nProvider>,
    );
    const column = page.getByTestId("column").element().getBoundingClientRect();
    const sentence = page.getByText(props.example).element().getBoundingClientRect();
    return sentence.left - column.left;
  }

  test("is left out when the card has no language and no audio, so the sentence starts at the edge", async () => {
    expect(
      await inset({
        example: "Taking a job instead of a degree gives up its later salary.",
        quiet: true,
      }),
    ).toBe(0);
  });

  test("stays when an example with no language has a speaker", async () => {
    expect(
      await inset({
        example: "Te echo de menos cada día.",
        translation: "I miss you every day.",
        speaker: <button type="button">Play example</button>,
      }),
    ).toBeGreaterThan(0);
    await expect.element(page.getByRole("button", { name: "Play example" })).toBeVisible();
  });

  test("stays on a language card with no speaker", async () => {
    expect(await inset({ example: "Der Hund schläft.", language: "de" })).toBeGreaterThan(0);
  });
});
