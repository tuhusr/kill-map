export class ApiError extends Error {
  constructor(message, status = 0, wait = 0) {
    super(message);
    this.status = status;
    this.wait = wait;
  }
}

// Accepts the bare key, or the whole contents of a .env file.
export function cleanKey(text) {
  const named = String(text ?? '').match(/HENRIK_API_KEY\s*=[ \t]*(\S+)/)?.[1];
  return (named ?? String(text ?? '').match(/HDEV-[\w-]+/)?.[0] ?? String(text ?? '')).trim().replace(/^(["'])(.*)\1$/, '$2');
}

export function waitSeconds(headers) {
  const seconds = Number(headers.get('retry-after') ?? headers.get('x-ratelimit-reset'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 120) : 30;
}

// One request per call. The queue decides about waiting and trying again.
export function createClient({ key, base = 'https://api.henrikdev.xyz', onBudget = () => {}, fetchImpl = fetch }) {
  async function get(path) {
    let response;
    try {
      response = await fetchImpl(base + path, {
        headers: { Authorization: key, Accept: 'application/json' }, signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new ApiError('The match service did not answer. Try again in a few minutes.', 503);
    }
    const remaining = Number(response.headers.get('x-ratelimit-remaining') ?? NaN);
    const limit = Number(response.headers.get('x-ratelimit-limit') ?? NaN);
    if (Number.isFinite(remaining) && Number.isFinite(limit)) onBudget({ remaining, limit, wait: waitSeconds(response.headers) });
    if (response.ok) return response.json();
    await response.body?.cancel();
    if (response.status === 429) throw new ApiError('Busy', 429, waitSeconds(response.headers));
    if (response.status === 401 || response.status === 403) throw new ApiError('Lookups are switched off right now. Saved players still work.', response.status);
    throw new ApiError('The match service has a problem. Try again in a few minutes.', response.status);
  }

  const e = encodeURIComponent;
  const inMode = (mode, joiner) => (mode ? `${joiner}mode=${e(mode)}` : '');
  return {
    account: (name, tag) => get(`/valorant/v2/account/${e(name)}/${e(tag)}`),
    matches: (p, mode, start, size) =>
      get(`/valorant/v4/by-puuid/matches/${e(p.region)}/${e(p.platform)}/${e(p.puuid)}?size=${size}&start=${start}${inMode(mode, '&')}`),
    storedMatches: (p, mode) => get(`/valorant/v1/by-puuid/stored-matches/${e(p.region)}/${e(p.puuid)}${inMode(mode, '?')}`),
    match: (p, id) => get(`/valorant/v4/match/${e(p.region)}/${e(id)}`),
  };
}
