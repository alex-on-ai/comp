jest.mock('@db', () => ({
  db: {
    organization: { findUnique: jest.fn() },
  },
  Departments: {},
  RiskCategory: {},
  RiskStatus: {},
}));
jest.mock('@/vector-store/lib', () => ({
  findSimilarContent: jest.fn(),
}));

import { findSimilarContent } from '@/vector-store/lib';
import { buildTools } from './assistant-chat-tools';

const mockedFindSimilarContent = findSimilarContent as jest.Mock;

describe('assistant chat knowledge-base tools', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('exposes organization-scoped evidence search to questionnaire readers', async () => {
    mockedFindSimilarContent.mockResolvedValue([
      {
        id: 'vec_1',
        score: 0.87654,
        content:
          '## Infrastructure/Security/AuditLog.cs\nAudit events are persisted.',
        sourceType: 'knowledge_base_document',
        sourceId: 'kbd_1',
        documentName: 'comp-sync-api-repository-content-chunk-001.md',
      },
    ]);
    const tools = buildTools({
      organizationId: 'org_1',
      userId: 'usr_1',
      permissions: { app: ['read'], questionnaire: ['read'] },
    });

    const result = await tools.searchKnowledgeBase.execute({
      query: 'audit logging implementation evidence',
    });

    expect(mockedFindSimilarContent).toHaveBeenCalledWith(
      'audit logging implementation evidence',
      'org_1',
    );
    expect(result).toEqual({
      evidence: [
        {
          sourceType: 'knowledge_base_document',
          sourceId: 'kbd_1',
          sourceName: 'comp-sync-api-repository-content-chunk-001.md',
          score: 0.8765,
          content:
            '## Infrastructure/Security/AuditLog.cs\nAudit events are persisted.',
        },
      ],
      remainingSearches: 4,
    });
  });

  it('does not expose knowledge-base search without questionnaire read permission', () => {
    const tools = buildTools({
      organizationId: 'org_1',
      userId: 'usr_1',
      permissions: { app: ['read'] },
    });

    expect(tools.searchKnowledgeBase).toBeUndefined();
  });

  it('limits knowledge-base searches per assistant request', async () => {
    mockedFindSimilarContent.mockResolvedValue([]);
    const tools = buildTools({
      organizationId: 'org_1',
      userId: 'usr_1',
      permissions: { app: ['read'], questionnaire: ['read'] },
    });

    for (let index = 0; index < 5; index += 1) {
      await tools.searchKnowledgeBase.execute({
        query: `evidence query ${index}`,
      });
    }
    const limited = await tools.searchKnowledgeBase.execute({
      query: 'one search too many',
    });

    expect(mockedFindSimilarContent).toHaveBeenCalledTimes(5);
    expect(limited).toEqual({
      evidence: [],
      message:
        'Knowledge-base search limit reached. Synthesize the answer from evidence already returned and state any remaining uncertainty.',
    });
  });
});
