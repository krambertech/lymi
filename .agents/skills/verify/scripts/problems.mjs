export function observeErrors(page, base, report) {
  const allowed = new Set();
  const injected = new WeakMap();
  const expected = [];
  const observed = [];
  const expectResource = (url, reason) => expected.push({ url, reason });

  page.on("pageerror", (error) => report(`page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const url = message.location().url;
    const text = message.text();
    const index = expected.findIndex(
      (e) => e.url === url && text === `Failed to load resource: ${e.reason}`,
    );
    if (index >= 0) {
      expected.splice(index, 1);
      return;
    }
    report(url ? `console: ${text} (${url})` : `console: ${text}`);
  });
  page.on("response", (response) => {
    const status = response.status();
    const request = response.request();
    const url = response.url();
    if (injected.get(request) === status || allowed.has(`${request.method()} ${url} ${status}`)) {
      expectResource(
        url,
        `the server responded with a status of ${status} (${response.statusText()})`,
      );
      observed.push(`HTTP ${status} ${url}`);
    } else if (status >= 500) {
      report(`HTTP ${status} ${url}`);
    }
  });

  function expectClientError(method, path, status) {
    if (status < 400 || status >= 500) throw new Error("Expected a client error");
    allowed.add(`${method} ${base}${path} ${status}`);
  }

  function failRequest(route, failure) {
    const request = route.request();
    if (typeof failure === "string") {
      const code = failure === "internetdisconnected" ? "ERR_INTERNET_DISCONNECTED" : "ERR_FAILED";
      expectResource(request.url(), `net::${code}`);
      observed.push(`${code} ${request.url()}`);
      return route.abort(failure);
    }
    injected.set(request, failure.status);
    return route.fulfill(failure);
  }

  return { failRequest, expectClientError, observed };
}
