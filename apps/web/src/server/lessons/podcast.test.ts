import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyLink } from "./link";
import {
  feedEpisode,
  lookupEpisode,
  titleSlug,
  transcriptLinksTimedFirst,
  transcriptSentences,
} from "./podcast";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("classifyLink", () => {
  it("reads an Apple Podcasts episode link as a podcast with its show, episode and short link", () => {
    expect(
      classifyLink(
        "https://podcasts.apple.com/us/podcast/the-rose-city-of-petra-in-easy-german/id6815201722?i=1000806077301&uo=4",
      ),
    ).toEqual({
      kind: "podcast",
      episode: {
        show: "6815201722",
        episode: "1000806077301",
        slug: "the-rose-city-of-petra-in-easy-german",
        country: "us",
        link: "https://podcasts.apple.com/us/podcast/the-rose-city-of-petra-in-easy-german/id6815201722?i=1000806077301",
      },
    });
  });

  it("reads a show link as a podcast with no episode, and Apple's other pages as articles", () => {
    expect(classifyLink("https://podcasts.apple.com/ee/podcast/daily-facts/id6815201722")).toEqual({
      kind: "podcast",
      episode: null,
    });
    expect(classifyLink("https://www.apple.com/newsroom/").kind).toBe("article");
  });

  it("links an episode by its ids alone when its title would crowd out the moment", () => {
    expect(
      classifyLink(
        `https://podcasts.apple.com/ee/podcast/${"pikk-pealkiri-".repeat(12)}/id6815201722?i=1000806077301`,
      ),
    ).toMatchObject({
      episode: { link: "https://podcasts.apple.com/ee/podcast/id6815201722?i=1000806077301" },
    });
  });
});

describe("lookupEpisode", () => {
  it("finds the feed and the episode's guid in a recorded Lookup response", () => {
    expect(lookupEpisode(JSON.parse(fixture("podcast-lookup.json")), "1000806077301")).toEqual({
      feed: "https://api.substack.com/feed/podcast/11273054.rss",
      episode: {
        title: "The Rose City of Petra in Easy German",
        guid: "substack:post:222017945",
        audio: expect.stringContaining("https://"),
      },
    });
  });

  it("knows the feed but not an episode older than Lookup lists", () => {
    expect(lookupEpisode(JSON.parse(fixture("podcast-lookup.json")), "42")).toMatchObject({
      feed: "https://api.substack.com/feed/podcast/11273054.rss",
      episode: null,
    });
    expect(lookupEpisode({ resultCount: 0, results: [] }, "42")).toEqual({
      feed: null,
      episode: null,
    });
  });
});

describe("feedEpisode", () => {
  const feed = fixture("podcast-feed.xml");
  const none = { title: null, guid: null, audio: null, slug: null };

  it("finds the episode by its guid, then by title, then by the link's slug", () => {
    expect(feedEpisode(feed, { ...none, guid: "substack:post:222015885" })?.title).toBe(
      "The Rise and Fall of Julius Caesar in Easy German",
    );
    expect(
      feedEpisode(feed, { ...none, title: "The Rose City of Petra in Easy German" })?.title,
    ).toBe("The Rose City of Petra in Easy German");
    expect(
      feedEpisode(feed, { ...none, slug: "the-rise-and-fall-of-julius-caesar-in-easy-german" })
        ?.title,
    ).toBe("The Rise and Fall of Julius Caesar in Easy German");
    expect(feedEpisode(feed, { ...none, guid: "elsewhere", slug: "elsewhere" })).toBeNull();
    expect(feedEpisode(feed, { ...none, slug: "100%-deutsch" })).toBeNull();
  });

  it("lists the episode's transcripts, a timed format first", () => {
    const item = `<item><title>Osa 4</title>
      <podcast:transcript url="https://example.org/4.html" type="text/html" />
      <podcast:transcript
        url="https://example.org/4.srt"
        type="application/x-subrip" language="et"/>
      <podcast:transcript url="https://example.org/4.mp3" type="audio/mpeg"/>
    </item>`;
    expect(transcriptLinksTimedFirst(item)).toEqual([
      { url: "https://example.org/4.srt", format: "srt" },
      { url: "https://example.org/4.html", format: "html" },
    ]);
    expect(transcriptLinksTimedFirst("<item><title>Osa 5</title></item>")).toEqual([]);
  });
});

describe("titleSlug", () => {
  it("matches the slug Apple gives an episode's title", () => {
    expect(titleSlug('Episode 279: "Going Modal!"')).toBe("episode-279-going-modal");
    expect(titleSlug("Kõik on hästi")).toBe("koik-on-hasti");
  });
});

describe("transcriptSentences", () => {
  it("reads a recorded WebVTT transcript into timed sentences without speakers or sounds", () => {
    const sentences = transcriptSentences(fixture("podcast-de.vtt"), "vtt");
    expect(sentences[0]).toEqual({
      at: 17,
      text: "Stell dir mal vor, du stehst mitten in einer endlosen Wüste.",
    });
    expect(sentences).toContainEqual({ at: 26, text: "Ja, und es ist unerträglich heiß." });
    expect(sentences.map((s) => s.text).join(" ")).not.toMatch(/SPEAKER|music|-->/);
  });

  it("reads a recorded SRT transcript, joining a sentence cut across cues", () => {
    const sentences = transcriptSentences(fixture("podcast-it.srt"), "srt");
    expect(sentences[0]).toEqual({
      at: 7,
      text: "Benvenuti a questo episodio dedicato alla Comunità LGBTQPU in Italia e alla sua situazione attuale.",
    });
  });

  it("reads a transcript written with Windows line endings the same way", () => {
    const srt = fixture("podcast-it.srt").replace(/\r?\n/g, "\r\n");
    expect(transcriptSentences(srt, "srt")[0]).toEqual({
      at: 7,
      text: "Benvenuti a questo episodio dedicato alla Comunità LGBTQPU in Italia e alla sua situazione attuale.",
    });
  });

  it("reads a JSON transcript's segments", () => {
    const body = JSON.stringify({
      version: "1.0.0",
      segments: [
        { speaker: "Eli", startTime: 3.2, endTime: 4, body: "Tere tulemast!" },
        { speaker: "Eli", startTime: 5.5, endTime: 6, body: "Täna räägime" },
        { speaker: "Eli", startTime: 6.1, endTime: 7, body: "ilmast." },
      ],
    });
    expect(transcriptSentences(body, "json")).toEqual([
      { at: 3, text: "Tere tulemast!" },
      { at: 5, text: "Täna räägime ilmast." },
    ]);
  });

  it("reads the times in an HTML transcript and leaves out its speaker names", () => {
    const html = `<cite>SPEAKER_00</cite><time>0:00</time><p>Ciao e benvenuto. Oggi ti racconto una storia.</p>
      <cite>SPEAKER_01</cite><time>6:52</time><p>Era una notte buia &amp; tempestosa.</p>`;
    expect(transcriptSentences(html, "html")).toEqual([
      { at: 0, text: "Ciao e benvenuto." },
      { at: 0, text: "Oggi ti racconto una storia." },
      { at: 412, text: "Era una notte buia & tempestosa." },
    ]);
  });

  it("reads a plain transcript without moments", () => {
    expect(transcriptSentences("Tere tulemast!\n\nMina olen Eli. Olen eestlane.", "text")).toEqual([
      { at: null, text: "Tere tulemast!" },
      { at: null, text: "Mina olen Eli." },
      { at: null, text: "Olen eestlane." },
    ]);
  });

  it("reads a transcript by what it holds when its declared type is plain", () => {
    expect(transcriptSentences(fixture("podcast-de.vtt"), "text")[0]?.at).toBe(17);
  });

  it("reads a page served in place of a declared subtitle file as a page", () => {
    expect(
      transcriptSentences("<html><body><p>Tere tulemast! Mina olen Eli.</p></body></html>", "vtt"),
    ).toEqual([
      { at: null, text: "Tere tulemast!" },
      { at: null, text: "Mina olen Eli." },
    ]);
  });
});
