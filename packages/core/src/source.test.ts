import { describe, expect, it } from "vitest";
import { fitSource, sourceAt, sourceLink } from "./source";
import { CARD_LIMITS } from "./types";

const long = (n: number) => "a".repeat(n);

describe("fitSource", () => {
  it("keeps a source that fits", () => {
    expect(fitSource("Lesson 3")).toBe("Lesson 3");
    expect(fitSource("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
  });

  it("drops every query parameter but t from a URL that is too long", () => {
    const url = `https://youtu.be/abc?si=${long(200)}&t=221&utm_source=x`;
    expect(fitSource(url)).toBe("https://youtu.be/abc?t=221");
  });

  it("drops the path next, keeping the moment", () => {
    const url = `https://example.com/${long(220)}?t=90&x=1`;
    expect(fitSource(url)).toBe("https://example.com/?t=90");
  });

  it("drops the whole query when there is no moment", () => {
    const url = `https://example.com/news/story?${long(220)}=1`;
    expect(fitSource(url)).toBe("https://example.com/news/story");
  });

  it("leaves out long text that is not a web address", () => {
    expect(fitSource(long(CARD_LIMITS.source + 1))).toBeUndefined();
    expect(fitSource(`ftp://example.com/${long(220)}`)).toBeUndefined();
  });
});

describe("sourceAt", () => {
  it("opens a video at the sentence's moment", () => {
    expect(sourceAt("https://youtu.be/4dCSAMpbsbU", 221.6)).toBe(
      "https://youtu.be/4dCSAMpbsbU?t=221",
    );
    expect(sourceAt("https://youtu.be/4dCSAMpbsbU?t=5", 63)).toBe(
      "https://youtu.be/4dCSAMpbsbU?t=63",
    );
  });

  it("opens an Apple Podcasts episode at its moment through r, keeping the episode", () => {
    const episode =
      "https://podcasts.apple.com/us/podcast/the-rose-city-of-petra-in-easy-german/id6815201722?i=1000806077301";
    expect(sourceAt(episode, 26.4)).toBe(`${episode}&r=26`);
    expect(fitSource(`${episode}&r=26&uo=4&ls=${long(200)}`)).toBe(`${episode}&r=26`);
  });

  it("keeps only a video's moment when shortening another site's link", () => {
    expect(fitSource(`https://www.youtube.com/watch/x?i=7&t=63&ls=${long(200)}`)).toBe(
      "https://www.youtube.com/watch/x?t=63",
    );
  });

  it("leaves a source without a moment as it is", () => {
    expect(sourceAt("https://www.err.ee/1609999/uudis", null)).toBe(
      "https://www.err.ee/1609999/uudis",
    );
  });
});

describe("sourceLink", () => {
  it("names a web address by its site", () => {
    expect(sourceLink("https://www.err.ee/1609999/uudis")).toEqual({
      href: "https://www.err.ee/1609999/uudis",
      site: "err.ee",
    });
  });

  it("is null for any other source", () => {
    expect(sourceLink("Lesson 3")).toBeNull();
    expect(sourceLink("see https://example.com")).toBeNull();
    expect(sourceLink("javascript:alert(1)")).toBeNull();
    expect(sourceLink(null)).toBeNull();
  });
});
