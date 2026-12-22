import { describe, expect, it, vi } from "vitest";
import { ServiceError } from "./context";
import { fetchRemoteImage } from "./image-import";

const bytes = (parts: number[]) => Uint8Array.from(parts);

describe("fetchRemoteImage", () => {
  const picture = bytes([0xff, 0xd8, 0xff, 0xe0]);

  it("refuses private, credentialed and unusual destinations without fetching", async () => {
    const fetcher = vi.fn();
    for (const link of [
      "http://127.0.0.1/a.png",
      "http://localhost/a.png",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/a.png",
      "http://10.0.0.5/a.png",
      "https://user:secret@example.com/a.png",
      "https://example.com:8443/a.png",
      "ftp://example.com/a.png",
      "file:///etc/passwd",
    ]) {
      await expect(fetchRemoteImage(link, fetcher)).rejects.toBeInstanceOf(ServiceError);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("checks every redirect and never follows one to a private host", async () => {
    const fetcher = vi.fn(async (request: Request) => {
      expect(request.redirect).toBe("manual");
      return new Response(null, { status: 302, headers: { location: "http://192.168.1.1/x" } });
    });
    await expect(fetchRemoteImage("https://example.com/sign.png", fetcher)).rejects.toThrow(
      "public http or https link",
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("follows a public redirect and keeps only the final host", async () => {
    const fetcher = vi.fn(async (request: Request) =>
      request.url.startsWith("https://example.com")
        ? new Response(null, {
            status: 301,
            headers: { location: "https://cdn.example.org/s.jpg?token=abc" },
          })
        : new Response(picture),
    );
    await expect(fetchRemoteImage("https://example.com/s", fetcher)).resolves.toEqual({
      bytes: picture,
      host: "cdn.example.org",
    });
  });

  it("refuses a body over the size limit without reading all of it", async () => {
    const fetcher = async () =>
      new Response("x", { headers: { "content-length": String(11 * 1024 * 1024) } });
    await expect(fetchRemoteImage("https://example.com/big.png", fetcher)).rejects.toThrow(
      "too large",
    );
  });

  it("stops reading a body of unstated size once it passes 10 MB", async () => {
    const megabyte = new Uint8Array(1024 * 1024);
    let sent = 0;
    const fetcher = async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            if (sent === 30) return controller.close();
            sent += 1;
            controller.enqueue(megabyte);
          },
        }),
      );
    const outcome = await fetchRemoteImage("https://example.com/big.png", fetcher).then(
      ({ bytes }) => `kept ${bytes.byteLength} bytes`,
      (error: Error) => error.message,
    );
    expect(outcome).toContain("too large");
    expect(sent).toBeLessThan(15);
  });

  it("gives up on a host that has not answered in 10 seconds", async () => {
    const clock = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(clock.signal);
    const silent = (request: Request) =>
      new Promise<Response>((_, reject) => {
        request.signal.addEventListener("abort", () => reject(request.signal.reason));
      });
    try {
      const pending = fetchRemoteImage("https://example.com/slow.png", silent);
      expect(timeout).toHaveBeenCalledWith(10_000);
      clock.abort();
      await expect(pending).rejects.toThrow("could not be reached");
    } finally {
      timeout.mockRestore();
    }
  });

  it("never repeats the link in an error", async () => {
    const link = "https://example.com/private-token-123.png";
    const failures = [
      async () => new Response("nope", { status: 404 }),
      async () => {
        throw new TypeError(`fetch failed for ${link}`);
      },
    ];
    for (const fetcher of failures) {
      const error = await fetchRemoteImage(link, fetcher).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ServiceError);
      expect(
        JSON.stringify({
          message: (error as Error).message,
          details: (error as ServiceError).details,
        }),
      ).not.toContain("private-token");
    }
  });

  it("tells an assistant to send an expired file again, without its link", async () => {
    const expired = async () => new Response("expired", { status: 403 });
    const error = await fetchRemoteImage(
      "https://files.example.org/file_123?sig=secret",
      expired,
      "file",
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as Error).message).toContain("send the file again");
    expect((error as Error).message).not.toContain("secret");
  });

  it("holds a file's link to the same public hosts", async () => {
    const fetcher = vi.fn();
    await expect(fetchRemoteImage("http://10.0.0.5/a.png", fetcher, "file")).rejects.toThrow(
      "no public download link",
    );
    expect(fetcher).not.toHaveBeenCalled();
  });
});
