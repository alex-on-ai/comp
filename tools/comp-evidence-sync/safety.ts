interface SafetyInput {
  label: string;
  content: string;
  allowedEmailDomains: string[];
}

export interface ContentSafetyIssue {
  category: 'possible secret' | 'possible patient data';
  name: string;
}

const SECRET_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'private key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i },
  { name: 'Azure storage account key', pattern: /\bAccountKey\s*=/i },
  { name: 'connection string password', pattern: /\bPassword\s*=\s*[^;\s]+/i },
  { name: 'bearer token', pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/i },
  { name: 'Comp API key', pattern: /\bcomp_[a-f0-9]{32,}\b/i },
  { name: 'Trigger.dev token', pattern: /\btr_(?:prod|dev|pat)_[A-Za-z0-9]{16,}\b/i },
  { name: 'OpenAI-style key', pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  {
    name: 'JSON web token',
    pattern: /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  },
  { name: 'GitHub token', pattern: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { name: 'Stripe live secret', pattern: /\bsk_live_[A-Za-z0-9]{16,}\b/ },
  { name: 'Azure SAS signature', pattern: /(?:\?|&)sig=[A-Za-z0-9%+/=-]{16,}/i },
];

const PATIENT_DATA_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'patient name', pattern: /\bpatient\s+name\s*:\s*[A-Z][A-Za-z'-]+\s+[A-Z][A-Za-z'-]+/i },
  {
    name: 'medical record number',
    pattern: /\b(?:MRN|medical record number)\s*:\s*[A-Z0-9-]{4,}/i,
  },
  {
    name: 'date of birth',
    pattern: /\b(?:DOB|date of birth)\s*:\s*\d{1,4}[/-]\d{1,2}[/-]\d{1,4}/i,
  },
  { name: 'US social security number', pattern: /\b\d{3}-\d{2}-\d{4}\b/ },
];

function findUnapprovedEmail(content: string, allowedEmailDomains: string[]): string | undefined {
  const allowed = new Set(allowedEmailDomains.map((domain) => domain.trim().toLowerCase()));
  const emails: string[] = content.match(/[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})/gi) ?? [];
  return emails.find((email) => {
    const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
    return !allowed.has(domain);
  });
}

export function assertApprovedContentIsSafe({
  label,
  content,
  allowedEmailDomains,
}: SafetyInput): void {
  const issue = findContentSafetyIssue({ content, allowedEmailDomains });
  if (issue) {
    throw new Error(`${label} blocked: detected ${issue.category} (${issue.name})`);
  }
}

export function findContentSafetyIssue({
  content,
  allowedEmailDomains,
}: Omit<SafetyInput, 'label'>): ContentSafetyIssue | undefined {
  for (const secret of SECRET_PATTERNS) {
    if (secret.pattern.test(content)) {
      return { category: 'possible secret', name: secret.name };
    }
  }

  for (const patientData of PATIENT_DATA_PATTERNS) {
    if (patientData.pattern.test(content)) {
      return { category: 'possible patient data', name: patientData.name };
    }
  }

  const unapprovedEmail = findUnapprovedEmail(content, allowedEmailDomains);
  if (unapprovedEmail) {
    return { category: 'possible patient data', name: 'unapproved email domain' };
  }

  return undefined;
}
