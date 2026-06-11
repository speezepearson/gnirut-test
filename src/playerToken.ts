// One player token per game code, kept in localStorage so a refresh (or a
// shared link opened twice) lands you back in the same seat.

function key(code: string) {
  return `gnirut:token:${code.toUpperCase()}`;
}

export function getToken(code: string): string | null {
  return localStorage.getItem(key(code));
}

export function saveToken(code: string, token: string) {
  localStorage.setItem(key(code), token);
}

export function newToken(): string {
  return crypto.randomUUID();
}
