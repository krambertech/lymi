import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { timedSentences, youtubeId } from "./timed-transcript";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("timedSentences", () => {
  it("reads an Estonian transcript copied from YouTube's panel, label and chapters included", () => {
    const sentences = timedSentences(fixture("youtube-et.txt"));
    expect(sentences?.slice(0, 3)).toEqual([
      {
        at: 0,
        text: "Nii, mina olen otsustanud hakata korralikuks inimeseks ja päris õigeks eestlaseks.",
      },
      { at: 0, text: "Mingeid suvalisi riideid ma enam ei kanna." },
      {
        at: 0,
        text: "To teab, kust pärit toitu ei söö ja kui ma kirjutan ja räägin, siis kasutan ainult Eesti oma sõnu.",
      },
    ]);
    expect(sentences).toContainEqual({ at: 55, text: "Aga mis siis võõrsõna on?" });
    expect(sentences).toContainEqual({ at: 69, text: "Näiteks garaaž." });
    expect(sentences?.map((s) => s.text).join(" ")).not.toMatch(/seconds|minute|Chapter/);
  });

  it("reads a Japanese transcript without punctuation, keeping YouTube's pauses as spaces", () => {
    const sentences = timedSentences(fixture("youtube-ja.txt"));
    const texts = sentences?.map((s) => s.text) ?? [];
    expect(texts.join("")).not.toMatch(/seconds|minute|Chapter|音楽|Transcript/);
    expect(sentences?.[0]).toEqual({ at: 3, text: "ええええええ はいみなさんこんばんは" });
    expect(sentences).toContainEqual({
      at: 250,
      text: "ホンダ 高速道路が混んでいるとき自動で運転ができるクルマを売るというニュースを読みまし",
    });
    expect(Math.max(...texts.map((t) => t.length))).toBeLessThanOrEqual(80);
  });

  it("reads the line-broken copy other browsers give", () => {
    const text =
      "0:00\n0 seconds\n[Bell]\n0:06\n6 seconds\nHello everyone, this is Umaccho. Today I'll be talking\n0:12\n12 seconds\nabout the little conveniences you notice when living in Japan.\n1:08\n1 minute, 8 seconds\nBut when you do this every day, it helps.";
    expect(timedSentences(text)).toEqual([
      { at: 6, text: "Hello everyone, this is Umaccho." },
      {
        at: 6,
        text: "Today I'll be talking about the little conveniences you notice when living in Japan.",
      },
      { at: 68, text: "But when you do this every day, it helps." },
    ]);
  });

  it("keeps a line that starts with a time of its own", () => {
    const text = "0:055 seconds5 minutes later\n0:077 secondsthe bus came.\n0:1010 secondsWe left.";
    expect(timedSentences(text)?.[0]).toEqual({ at: 5, text: "5 minutes later the bus came." });
  });

  it("drops the read-aloud time in other interface languages", () => {
    const italian = timedSentences(
      "0:033 secondiCiao a tutti.\n1:051 minuto e 5 secondiOggi parliamo.\n2:002 minutiFine.",
    );
    expect(italian?.map((s) => s.text)).toEqual(["Ciao a tutti.", "Oggi parliamo.", "Fine."]);
    const korean = timedSentences("0:033초안녕하세요.\n0:077초반갑습니다.\n1:001분감사합니다.");
    expect(korean?.map((s) => s.text)).toEqual(["안녕하세요.", "반갑습니다.", "감사합니다."]);
  });

  it("drops a chapter heading in the line-broken copy, even one ending in a question mark", () => {
    const text =
      "0:00\n0 seconds\nTere tulemast.\nChapter 2: Mis on võõrsõna?\n0:05\n5 seconds\nVõõrsõna on laen.\n0:09\n9 seconds\nNäiteks garaaž.";
    expect(timedSentences(text)?.map((s) => s.text)).toEqual([
      "Tere tulemast.",
      "Võõrsõna on laen.",
      "Näiteks garaaž.",
    ]);
  });

  it("keeps a caption's second line", () => {
    const broken =
      "0:00\n0 seconds\nHello everybody\nand welcome to this lesson.\n0:04\n4 seconds\nToday we read.\n0:08\n8 seconds\nLet's start.";
    expect(timedSentences(broken)?.[0]).toEqual({
      at: 0,
      text: "Hello everybody and welcome to this lesson.",
    });
    const glued =
      "0:000 secondsHello everybody\nand welcome to this lesson.\n0:044 secondsToday we read.\n0:088 secondsLet's start.";
    expect(timedSentences(glued)?.[0]?.text).toBe("Hello everybody and welcome to this lesson.");
  });

  it("reads hours", () => {
    const text =
      "1:02:031 hour, 2 minutes, 3 secondsEsimene lause.\n1:02:101 hour, 2 minutes, 10 secondsTeine lause.\n1:02:201 hour, 2 minutes, 20 secondsKolmas lause.";
    expect(timedSentences(text)?.map((s) => s.at)).toEqual([3723, 3730, 3740]);
  });

  it("leaves a lesson with a few times in it alone", () => {
    expect(
      timedSentences(
        "Tund algab 10:00.\nSõnad: kell, aeg, minut.\n12:30 lõuna\n9:15 hommik\nHarjutus 3: kirjuta lauseid.",
      ),
    ).toBeNull();
    expect(timedSentences("Tere! Kuidas läheb?\nHästi, aitäh.")).toBeNull();
  });
});

describe("youtubeId", () => {
  it.each([
    ["https://www.youtube.com/watch?v=4dCSAMpbsbU&t=30s", "4dCSAMpbsbU"],
    ["https://youtu.be/4dCSAMpbsbU?si=abc", "4dCSAMpbsbU"],
    ["https://m.youtube.com/shorts/4dCSAMpbsbU", "4dCSAMpbsbU"],
    ["https://www.youtube.com/live/4dCSAMpbsbU", "4dCSAMpbsbU"],
    ["https://www.youtube.com/@videoops", null],
  ])("%s", (link, id) => {
    expect(youtubeId(new URL(link))).toBe(id);
  });
});
