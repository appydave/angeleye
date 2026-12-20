/** Best-effort filter applied to every text before it goes to the model. Not a promise. */
const RULES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[key]'],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+/g, '[token]'],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}/g, '[key]'],
  [/\b(?:ghp|gho|ghs|ghr|github_pat|npm|glpat)_[A-Za-z0-9_]{16,}/g, '[token]'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, '[token]'],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{12,}/g, '[key]'],
  [/\bBSA[A-Za-z0-9]{20,}/g, '[key]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [token]'],
  [/^([ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]{2,})=\S.*$/gm, '$1=[value]'],
  [
    /\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*)\s*[=:]\s*["']?[^\s"']{6,}/g,
    '$1=[value]',
  ],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '[email]'],
  [/\b[a-fA-F0-9]{32,}\b/g, '[hex]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]'],
  // long mixed letter+digit runs (no slash, so file paths survive)
  [
    /\b(?=[A-Za-z0-9+_=-]*\d)(?=[A-Za-z0-9+_=]*[a-z])(?=[A-Za-z0-9+_=]*[A-Z])[A-Za-z0-9+_=]{32,}/g,
    '[secret]',
  ],
];

export function redact(text: string): string {
  return RULES.reduce((t, [pattern, to]) => t.replace(pattern, to), text);
}
