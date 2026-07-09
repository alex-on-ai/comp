import { afterEach, describe, expect, test } from 'bun:test';
import { CompApiClient } from './comp-client';

const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
});

describe('CompApiClient', () => {
  test('loads tasks and knowledge documents with API-key authentication', async () => {
    const seenApiKeys: string[] = [];
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        seenApiKeys.push(request.headers.get('x-api-key') ?? '');
        const path = new URL(request.url).pathname;
        if (path === '/v1/tasks') {
          return Response.json({
            data: [
              {
                id: 'tsk_1',
                title: 'Task',
                description: 'Description',
                status: 'todo',
              },
            ],
          });
        }
        if (path === '/v1/knowledge-base/documents') {
          return Response.json([
            {
              id: 'kbd_1',
              name: 'evidence.md',
              processingStatus: 'pending',
            },
          ]);
        }
        return new Response('Not found', { status: 404 });
      },
    });
    servers.push(server);
    const client = new CompApiClient({
      baseUrl: server.url.toString(),
      organizationId: 'org_test',
      apiKey: 'test-key',
    });

    const snapshot = await client.getSnapshot();

    expect(snapshot.currentTasks).toHaveLength(1);
    expect(snapshot.currentDocuments[0]).toMatchObject({
      id: 'kbd_1',
      processingStatus: 'pending',
    });
    expect(seenApiKeys).toEqual(['test-key', 'test-key']);
  });

  test('uploads document bytes directly to storage and then requests processing', async () => {
    const calls: string[] = [];
    let uploadedBody = '';
    let server: ReturnType<typeof Bun.serve>;
    server = Bun.serve({
      port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        calls.push(`${request.method} ${path}`);
        if (path === '/v1/uploads/presign') {
          return Response.json({
            uploadUrl: new URL('/storage-upload', server.url).toString(),
            s3Key: 'org_test/uploads/document/evidence.md',
          });
        }
        if (path === '/storage-upload') {
          uploadedBody = await request.text();
          return new Response(null, { status: 200 });
        }
        if (path === '/v1/knowledge-base/documents/upload') {
          return Response.json({ id: 'kbd_new' });
        }
        if (path === '/v1/knowledge-base/documents/process') {
          return Response.json({ success: true });
        }
        return new Response('Not found', { status: 404 });
      },
    });
    servers.push(server);
    const client = new CompApiClient({
      baseUrl: server.url.toString(),
      organizationId: 'org_test',
      apiKey: 'test-key',
    });

    await client.uploadDocument({
      kind: 'upload',
      sourceKey: 'azure-posture',
      fileName: 'evidence.md',
      content: '# Safe evidence\n',
    });

    expect(uploadedBody).toBe('# Safe evidence\n');
    expect(calls).toEqual([
      'POST /v1/uploads/presign',
      'PUT /storage-upload',
      'POST /v1/knowledge-base/documents/upload',
      'POST /v1/knowledge-base/documents/process',
    ]);
  });
});
