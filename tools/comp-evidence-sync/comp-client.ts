import { z } from 'zod';
import type { CompSyncWriter } from './executor';
import type { CompDocument, CompTask, DocumentAction, TaskAction } from './types';

const TaskStatusSchema = z.enum([
  'todo',
  'in_progress',
  'in_review',
  'done',
  'not_relevant',
  'failed',
]);

const CompTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  status: TaskStatusSchema,
});

const TasksResponseSchema = z.object({ data: z.array(CompTaskSchema) });
const CompDocumentSchema = z.object({
  id: z.string(),
  name: z.string(),
  processingStatus: z.string().optional(),
});
const DocumentsResponseSchema = z.array(CompDocumentSchema);
const TaskMutationResponseSchema = z.object({ id: z.string() });
const PresignResponseSchema = z.object({
  uploadUrl: z.string().url(),
  s3Key: z.string(),
});
const DocumentUploadResponseSchema = z.object({ id: z.string() });

interface CompApiClientInput {
  baseUrl: string;
  organizationId: string;
  apiKey: string;
}

export class CompApiClient implements CompSyncWriter {
  private readonly baseUrl: string;
  private readonly organizationId: string;
  private readonly apiKey: string;

  constructor({ baseUrl, organizationId, apiKey }: CompApiClientInput) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.organizationId = organizationId;
    this.apiKey = apiKey;
  }

  private async requestJson<T>({
    path,
    schema,
    method = 'GET',
    body,
  }: {
    path: string;
    schema: z.ZodType<T>;
    method?: 'GET' | 'POST' | 'PATCH';
    body?: unknown;
  }): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'X-API-Key': this.apiKey,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const responseBody = (await response.text()).slice(0, 500);
      throw new Error(`Comp API ${method} ${path} failed: HTTP ${response.status} ${responseBody}`);
    }
    return schema.parse(await response.json());
  }

  async getSnapshot(): Promise<{
    currentTasks: CompTask[];
    currentDocuments: CompDocument[];
  }> {
    const [tasks, documents] = await Promise.all([
      this.requestJson({
        path: '/v1/tasks?includeRelations=false',
        schema: TasksResponseSchema,
      }),
      this.requestJson({
        path: '/v1/knowledge-base/documents',
        schema: DocumentsResponseSchema,
      }),
    ]);
    return { currentTasks: tasks.data, currentDocuments: documents };
  }

  async createTask(action: TaskAction): Promise<void> {
    const created = await this.requestJson({
      path: '/v1/tasks',
      method: 'POST',
      schema: TaskMutationResponseSchema,
      body: {
        title: action.title,
        description: action.description,
        department: 'it',
      },
    });
    if (action.status !== 'todo') {
      await this.patchTask({
        taskId: created.id,
        title: action.title,
        description: action.description,
        status: action.status,
      });
    }
  }

  async updateTask(action: TaskAction): Promise<void> {
    if (!action.taskId) throw new Error(`${action.sourceKey} has no Comp task ID`);
    await this.patchTask({
      taskId: action.taskId,
      title: action.title,
      description: action.description,
      status: action.status,
    });
  }

  private async patchTask({
    taskId,
    title,
    description,
    status,
  }: {
    taskId: string;
    title: string;
    description: string;
    status: CompTask['status'];
  }): Promise<void> {
    await this.requestJson({
      path: `/v1/tasks/${encodeURIComponent(taskId)}`,
      method: 'PATCH',
      schema: TaskMutationResponseSchema,
      body: { title, description, status, department: 'it' },
    });
  }

  async uploadDocument(action: DocumentAction): Promise<void> {
    const presigned = await this.requestJson({
      path: '/v1/uploads/presign',
      method: 'POST',
      schema: PresignResponseSchema,
      body: {
        purpose: 'document',
        fileName: action.fileName,
        fileType: 'text/markdown',
      },
    });
    const uploadResponse = await fetch(presigned.uploadUrl, {
      method: 'PUT',
      body: action.content,
    });
    if (!uploadResponse.ok) {
      throw new Error(`${action.sourceKey} storage upload failed: HTTP ${uploadResponse.status}`);
    }
    const document = await this.requestJson({
      path: '/v1/knowledge-base/documents/upload',
      method: 'POST',
      schema: DocumentUploadResponseSchema,
      body: {
        organizationId: this.organizationId,
        fileName: action.fileName,
        fileType: 'text/markdown',
        s3Key: presigned.s3Key,
        description: `PHI-free evidence synchronized from ${action.sourceKey}`,
      },
    });
    await this.processById(document.id);
  }

  async processDocument(action: DocumentAction): Promise<void> {
    if (!action.documentId) {
      throw new Error(`${action.sourceKey} has no Comp document ID`);
    }
    await this.processById(action.documentId);
  }

  private async processById(documentId: string): Promise<void> {
    await this.requestJson({
      path: '/v1/knowledge-base/documents/process',
      method: 'POST',
      schema: z.object({}).passthrough(),
      body: {
        organizationId: this.organizationId,
        documentIds: [documentId],
      },
    });
  }
}
