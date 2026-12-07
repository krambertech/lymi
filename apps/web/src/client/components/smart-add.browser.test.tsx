import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { messages } from "../../locales/en.po";
import { decks } from "../design/mock";
import { ApiError, api, type DeckSummary } from "../lib/api";
import { SmartAddDialog } from "./smart-add";

i18n.load("en", messages);
i18n.activate("en");

afterEach(() => {
  vi.restoreAllMocks();
});

const deck = decks[0] as DeckSummary;
const access = (used: number) => ({
  allowed: true,
  daily: { limit: 5, used, resetsAt: new Date(Date.now() + 3 * 3_600_000).toISOString() },
});

const open = async (used = 0) => {
  vi.spyOn(api, "lessonAccess").mockResolvedValue(access(used));
  await render(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <SmartAddDialog open onOpenChange={() => {}} deckId={deck.id} decks={[deck]} />
      </QueryClientProvider>
    </I18nProvider>,
  );
};

const findTerms = () => page.getByRole("button", { name: "Find terms" });

test("Find terms on an empty lesson stays pressable and says what is missing", async () => {
  await open();
  await expect.element(page.getByRole("button", { name: /^Text/ })).toBeVisible();
  await expect.element(findTerms()).not.toHaveAttribute("disabled");
  await userEvent.click(findTerms());
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("Add a photo or PDF of the lesson, paste its text or a link.");
});

test("at the daily limit Find terms stays focusable and points at the notice", async () => {
  const read = vi.spyOn(api, "readLesson");
  await open(5);
  await expect.element(findTerms()).toHaveAttribute("aria-disabled", "true");
  await expect.element(findTerms()).not.toHaveAttribute("disabled");
  await expect.element(findTerms()).toHaveAccessibleDescription(/today’s 5 lessons/);
  await userEvent.click(findTerms(), { force: true });
  expect(read).not.toHaveBeenCalled();
});

/** Reads a pasted lesson up to its one question, answered in the learner's own words. */
const reachQuestions = async () => {
  vi.spyOn(api, "readLesson").mockImplementation(async (_form, onEvent) => {
    onEvent({
      type: "term",
      term: {
        id: "t1",
        term: "der Hund",
        gloss: "the dog",
        meaning: null,
        pronunciation: null,
        heading: null,
        existing: null,
        formOf: null,
        keep: null,
        ticked: true,
      },
    } as never);
    onEvent({
      type: "questions",
      questions: [
        { question: "Which words matter?", default: 0, options: [{ label: "All", drop: [] }] },
      ],
    } as never);
  });
  await open();
  await userEvent.click(page.getByRole("button", { name: /^Text/ }));
  await userEvent.fill(page.getByLabelText("Lesson text"), "der Hund, the dog");
  await userEvent.click(page.getByRole("button", { name: "Add text" }));
  await userEvent.click(findTerms());
  await userEvent.fill(page.getByRole("textbox", { name: "Something else" }), "Only nouns");
};

const showTerms = () => page.getByRole("button", { name: "Show terms" });

test("a failed answer check says so and lets the learner try again", async () => {
  const answer = vi
    .spyOn(api, "answerLesson")
    .mockRejectedValueOnce(new ApiError(500, "Lymi couldn’t check that answer."))
    .mockResolvedValueOnce({ drop: [] });
  await reachQuestions();
  await userEvent.click(showTerms());
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("Lymi couldn’t check that answer.");
  await expect.element(showTerms()).not.toHaveAttribute("aria-busy");

  await userEvent.click(showTerms());
  await expect.element(page.getByRole("button", { name: "Add 1 card" })).toBeVisible();
  expect(answer).toHaveBeenCalledTimes(2);
});

test("Show terms keeps focus and shows it is busy while the answer is checked", async () => {
  let finish = () => {};
  vi.spyOn(api, "answerLesson").mockImplementation(
    () => new Promise((resolve) => (finish = () => resolve({ drop: [] }))),
  );
  await reachQuestions();
  (showTerms().element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(showTerms()).toHaveAttribute("aria-busy", "true");
  await expect.element(showTerms()).not.toHaveAttribute("disabled");
  expect(document.activeElement).toBe(showTerms().element());
  finish();
  await expect.element(page.getByRole("button", { name: "Add 1 card" })).toBeVisible();
});

test("Back while an answer is checked stays on the lesson when the check comes back", async () => {
  let finish = () => {};
  vi.spyOn(api, "answerLesson").mockImplementation(
    () => new Promise((resolve) => (finish = () => resolve({ drop: [] }))),
  );
  await reachQuestions();
  await userEvent.click(showTerms());
  await userEvent.click(page.getByRole("button", { name: "Back" }).last());
  await expect.element(findTerms()).toBeVisible();

  finish();
  // The check's answer is a microtask away; the step must not have moved once it settles.
  await new Promise((resolve) => setTimeout(resolve, 300));
  await expect.element(findTerms()).toBeVisible();
  expect(page.getByRole("button", { name: "Add 1 card" }).query()).toBeNull();
});

test("Stop in the beat after the scan finishes stays on the lesson", async () => {
  let release = () => {};
  vi.spyOn(api, "readLesson").mockImplementation(
    () => new Promise((resolve) => (release = () => resolve(undefined))),
  );
  await open();
  await userEvent.click(page.getByRole("button", { name: /^Text/ }));
  await userEvent.fill(page.getByLabelText("Lesson text"), "der Hund, the dog");
  await userEvent.click(page.getByRole("button", { name: "Add text" }));
  await userEvent.click(findTerms());
  const stop = page.getByRole("button", { name: "Stop" });
  await expect.element(stop).toBeVisible();

  // The beat runs on a fake clock, so Stop lands inside it on every device, however slow.
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  try {
    release();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    (stop.element() as HTMLElement).click();
    vi.advanceTimersByTime(1000);
  } finally {
    vi.useRealTimers();
  }
  await expect.element(findTerms()).toBeVisible();
  expect(page.getByRole("button", { name: "Stop" }).query()).toBeNull();
});

test("Enter adds the link, but not while an input method is confirming a word", async () => {
  await open();
  await userEvent.click(page.getByRole("button", { name: /^Link/ }));
  const field = page.getByRole("textbox", { name: "Article or episode link" });
  await userEvent.fill(field, "https://news.example.org/a");
  const enter = (init: KeyboardEventInit) =>
    field
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }),
      );
  enter({ isComposing: true });
  await expect.element(field).toBeVisible();
  enter({});
  await expect.element(page.getByText("news.example.org/a")).toBeVisible();
  expect(field.query()).toBeNull();
});

test("a declined YouTube link keeps the video for its pasted transcript, and each card opens at its moment", async () => {
  const video = "https://www.youtube.com/watch?v=4dCSAMpbsbU";
  const sent: FormData[] = [];
  vi.spyOn(api, "readLesson")
    .mockImplementationOnce(async () => {
      throw new ApiError(
        400,
        "YouTube doesn't let apps read its captions.",
        { refused: "youtube", title: "Laensõnad" },
        "link_refused",
      );
    })
    .mockImplementationOnce(async (form, onEvent) => {
      sent.push(form);
      onEvent({ type: "deck", deckId: deck.id, deckName: deck.name, guessed: false });
      onEvent({ type: "source", title: "Laensõnad", url: "https://youtu.be/4dCSAMpbsbU" });
      onEvent({
        type: "term",
        term: {
          id: "t1",
          term: "garaaž",
          kind: "word",
          gloss: "garage",
          meaning: null,
          pronunciation: null,
          handwritten: false,
          heading: null,
          seen: "Näiteks garaaž.",
          example: "Näiteks garaaž.",
          at: 69,
          keep: null,
          ticked: true,
          existing: null,
          formOf: null,
        },
      });
      onEvent({ type: "questions", questions: [] });
    });
  const add = vi.spyOn(api, "addCards").mockResolvedValue({ results: [] } as never);
  await open();
  await userEvent.click(page.getByRole("button", { name: /^Link/ }));
  await userEvent.fill(page.getByRole("textbox", { name: "Article or episode link" }), video);
  await userEvent.click(page.getByRole("button", { name: "Add link" }));
  await userEvent.click(findTerms());
  await userEvent.click(page.getByRole("button", { name: "Paste the transcript" }));
  await userEvent.fill(
    page.getByLabelText("Video transcript"),
    "1:091 minute, 9 secondsNäiteks garaaž.",
  );
  await userEvent.click(page.getByRole("button", { name: "Add text" }));
  await expect.element(page.getByText("youtube.com/watch?v=4dCSAMpbsbU")).toBeVisible();
  await userEvent.click(findTerms());

  await expect.element(page.getByText("1:09", { exact: true })).toBeVisible();
  expect(sent[0]?.get("link")).toBe(video);
  expect(sent[0]?.get("text")).toBe("1:091 minute, 9 secondsNäiteks garaaž.");
  await userEvent.click(page.getByRole("button", { name: "Add 1 card" }));
  expect(add.mock.calls[0]?.[0].cards[0]).toMatchObject({
    term: "garaaž",
    example: "Näiteks garaaž.",
    source: "https://youtu.be/4dCSAMpbsbU?t=69",
  });
});

const EPISODE =
  "https://podcasts.apple.com/us/podcast/the-rose-city-of-petra-in-easy-german/id6815201722?i=1000806077301";

async function readEpisode() {
  await open();
  await userEvent.click(page.getByRole("button", { name: /^Link/ }));
  await userEvent.fill(page.getByRole("textbox", { name: "Article or episode link" }), EPISODE);
  await userEvent.click(page.getByRole("button", { name: "Add link" }));
  await userEvent.click(findTerms());
}

test("an episode without a transcript adds nothing and says so", async () => {
  vi.spyOn(api, "readLesson").mockImplementationOnce(async () => {
    throw new ApiError(
      400,
      "This episode doesn't publish a transcript, so Smart add can't read it.",
      { refused: "no_transcript", title: "The Rose City of Petra in Easy German" },
      "link_refused",
    );
  });
  const add = vi.spyOn(api, "addCards").mockResolvedValue({ results: [] } as never);
  await readEpisode();

  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent(
      "“The Rose City of Petra in Easy German” doesn’t publish a transcript, so Smart add can’t read it. Try another episode.",
    );
  expect(page.getByRole("button", { name: "Paste the transcript" }).query()).toBeNull();
  expect(add).not.toHaveBeenCalled();
});

test("an episode with a transcript opens each card at its moment", async () => {
  vi.spyOn(api, "readLesson").mockImplementationOnce(async (_form, onEvent) => {
    onEvent({ type: "deck", deckId: deck.id, deckName: deck.name, guessed: false });
    onEvent({ type: "source", title: "The Rose City of Petra in Easy German", url: EPISODE });
    onEvent({
      type: "term",
      term: {
        id: "t1",
        term: "unerträglich",
        kind: "word",
        gloss: "unbearable",
        meaning: null,
        pronunciation: null,
        handwritten: false,
        heading: null,
        seen: "Ja, und es ist unerträglich heiß.",
        example: "Ja, und es ist unerträglich heiß.",
        at: 26,
        keep: null,
        ticked: true,
        existing: null,
        formOf: null,
      },
    });
    onEvent({ type: "questions", questions: [] });
  });
  const add = vi.spyOn(api, "addCards").mockResolvedValue({ results: [] } as never);
  await readEpisode();

  await expect.element(page.getByText("0:26", { exact: true })).toBeVisible();
  await expect.element(page.getByText(/a link to the moment in the episode/)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Add 1 card" }));
  expect(add.mock.calls[0]?.[0].cards[0]).toMatchObject({
    term: "unerträglich",
    example: "Ja, und es ist unerträglich heiß.",
    source: `${EPISODE}&r=26`,
  });
});
