/**
 * Secret redaction for anything that may leave the browser.
 *
 * The BYOK agent sends retrieved code chunks to the user's chosen LLM
 * provider. Before any chunk, tool result, or error message is sent or
 * shown, it passes through here: credential-looking values are replaced
 * with `[REDACTED]`, and credential files are excluded entirely.
 */

const SENSITIVE_BASENAME =
  /(^\.env(\..+)?$|^\.npmrc$|^\.netrc$|credentials?(\..+)?$|secrets?(\..+)?$|id_rsa.*|id_ed25519.*|.*\.(pem|key|p12|pfx|keystore)$)/i;

const SENSITIVE_PATH_PART = /(^|\/)(\.aws|\.gnupg|\.ssh)(\/|$)/i;

/** True for files that must never be sent to a provider (.env, keys, …). */
export function isSensitivePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  const base = normalized.split('/').pop() ?? normalized;
  if (/^\.env\.(example|sample|template)$/i.test(base)) return false;
  return SENSITIVE_BASENAME.test(base) || SENSITIVE_PATH_PART.test(normalized);
}

const PATTERNS: Array<[RegExp, string]> = [
  // PEM private key blocks
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]'],
  // Provider API keys by known prefix
  [/\bsk-ant-[A-Za-z0-9_-]{8,}/g, '[REDACTED]'],
  [/\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}/g, '[REDACTED]'],
  [/\bAIza[A-Za-z0-9_-]{20,}/g, '[REDACTED]'],
  [/\bgsk_[A-Za-z0-9_-]{16,}/g, '[REDACTED]'],
  [/\bsk-or-[A-Za-z0-9_-]{16,}/g, '[REDACTED]'],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, '[REDACTED]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, '[REDACTED]'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/g, '[REDACTED]'],
  [/\bAKIA[A-Z0-9]{16}\b/g, '[REDACTED]'],
  // JWTs
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, '[REDACTED]'],
  // Authorization: Bearer <token>
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[REDACTED]'],
  // Credentials embedded in URLs: scheme://user:pass@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+(@)/gi, '$1[REDACTED]$2'],
  // Assignments to secret-looking names: api_key = "...", password: '...',
  // SECRET_TOKEN=..., "client_secret": "..."
  [
    /((?:api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|passwd|private[_-]?key)\b["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;}\]]+)/gi,
    '$1[REDACTED]',
  ],
  // .env-style lines whose name looks secret-bearing
  [
    /^(\s*[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|CREDENTIAL)[A-Z0-9_]*\s*=\s*).+$/gim,
    '$1[REDACTED]',
  ],
];

/** Replace credential-looking values in text with `[REDACTED]`. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const [pattern, replacement] of PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Make a provider error safe to show: strip the exact key if the provider
 * echoed it, redact anything secret-looking, and cap the length.
 */
export function sanitizeErrorMessage(message: string, apiKey?: string): string {
  let out = message;
  if (apiKey && apiKey.length >= 4) {
    out = out.split(apiKey).join('[REDACTED]');
  }
  out = redactSecrets(out).trim();
  return out.length > 400 ? `${out.slice(0, 400)}…` : out;
}
