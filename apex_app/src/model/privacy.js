// T-51 amendment — the PRIVACY TAG: what counts as private, and the routing rule that follows.
//
// Private content never reaches the Tier 2 (cloud) provider. That is an invariant, not a preference:
// the router drops the cloud tier from the call chain entirely, and remembered private turns are
// filtered out of every cloud-bound packet (otherwise a later public call would carry them along in
// the recent-turn summary). The classifier is deterministic and small enough to test directly:
//
//   1. an explicit per-line tag: the line starts with `private:` (the prefix is stripped, the tag stays);
//   2. the owner's PRIVACY MODE (persisted, off by default): while it is on, every line is private;
//   3. configured topic markers (whole words, case-insensitive) — the defaults name secrets and
//      personal records; the owner adds their own by configuration;
//   4. content the secret redactor already recognises (defense in depth: the firewall would strip the
//      secret from the packet, but the topic stays on the local tier anyway).
//
// Nothing here logs or stores the text; the classifier returns only a tag and machine-readable
// reasons. The words the owner sees are fixed English literals in the receipts.

export const PRIVACY_PREFIX_RE = /^private:\s*/i;

// What counts as private by default. Whole words only ("token" does not claim "keyboard"). The owner
// extends this list by configuration; nothing on it can be removed by model output.
export const DEFAULT_PRIVACY_MARKERS = [
  'password', 'passphrase', 'secret', 'token', 'credential', 'credentials',
  'api key', 'apikey', 'ssn', 'social security', 'passport', 'salary', 'paycheck',
  'diagnosis', 'prescription', 'medical', 'health record', 'bank account',
  'card number', 'pin code', 'tax return',
];

function escapeForRegex(word) {
  return String(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function markerPattern(markers) {
  const parts = markers
    .map((m) => String(m ?? '').trim().toLowerCase())
    .filter((m) => m.length > 0)
    .map(escapeForRegex);
  if (parts.length === 0) return null;
  return new RegExp(`(?:^|[^a-z0-9])(?:${parts.join('|')})(?:$|[^a-z0-9])`, 'i');
}

/**
 * Classify one line. Returns { private, reasons } with machine-readable reasons
 * ('prefix' | 'privacy-mode' | 'marker' | 'secret-shaped') and never echoes the text.
 */
export function classifyPrivacy(text, { mode = 'off', markers = DEFAULT_PRIVACY_MARKERS, isSecretShaped = null } = {}) {
  const line = String(text ?? '');
  const reasons = [];
  if (PRIVACY_PREFIX_RE.test(line)) reasons.push('prefix');
  if (mode === 'on') reasons.push('privacy-mode');
  const pattern = markerPattern(markers);
  if (pattern && pattern.test(line)) reasons.push('marker');
  if (typeof isSecretShaped === 'function' && isSecretShaped(line) === true) reasons.push('secret-shaped');
  return { private: reasons.length > 0, reasons };
}

/** Strip the explicit `private:` tag from a line so routing sees only the owner's words. */
export function stripPrivacyPrefix(text) {
  return String(text ?? '').replace(PRIVACY_PREFIX_RE, '');
}
