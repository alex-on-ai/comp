import { describe, expect, test } from 'bun:test';
import { assertApprovedContentIsSafe } from './safety';

describe('assertApprovedContentIsSafe', () => {
  test('blocks secret material before it can be uploaded', () => {
    expect(() =>
      assertApprovedContentIsSafe({
        label: 'repository evidence',
        content: 'Connection string: AccountKey=super-secret-value',
        allowedEmailDomains: ['highcraft.io'],
      }),
    ).toThrow(/secret/i);
  });

  test('blocks likely patient identifiers and unapproved email domains', () => {
    expect(() =>
      assertApprovedContentIsSafe({
        label: 'wiki evidence',
        content: 'Patient name: Jane Doe\nMRN: A123456\njane@example.com',
        allowedEmailDomains: ['highcraft.io'],
      }),
    ).toThrow(/patient data/i);
  });

  test('allows PHI-free compliance metadata from approved company domains', () => {
    expect(() =>
      assertApprovedContentIsSafe({
        label: 'Azure posture',
        content: 'Security owner: business@highcraft.io\nSQL public network access: Disabled',
        allowedEmailDomains: ['highcraft.io'],
      }),
    ).not.toThrow();
  });
});
