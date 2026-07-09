import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { db } from '@db';
import { vectorIndex } from '@/vector-store/lib/core/client';
import { findEmbeddingsForSource } from '@/vector-store/lib/core/find-existing-embeddings';
import { batchUpsertEmbeddings } from '@/vector-store/lib/core/upsert-embedding';
import { chunkText } from '@/vector-store/lib/utils/chunk-text';
import { extractContentFromFile } from '@/trigger/vector-store/helpers/extract-content-from-file';

export interface ProcessDocumentPayload {
  documentId: string;
  organizationId: string;
}

export interface ProcessDocumentLogger {
  info(message: string, data?: Record<string, unknown>): void | Promise<void>;
  warn(message: string, data?: Record<string, unknown>): void | Promise<void>;
  error(message: string, data?: Record<string, unknown>): void | Promise<void>;
}

export type ProcessDocumentResult =
  | { success: true; documentId: string; chunkCount: number }
  | { success: false; documentId: string; error: string };

function createS3Client(): S3Client {
  const accessKeyId = process.env.APP_AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.APP_AWS_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      'S3 credentials are missing for knowledge-base processing.',
    );
  }
  const endpoint = process.env.APP_AWS_ENDPOINT;
  return new S3Client({
    region: process.env.APP_AWS_REGION || 'us-east-1',
    ...(endpoint && { endpoint, forcePathStyle: true }),
    credentials: { accessKeyId, secretAccessKey },
  });
}

async function extractDocumentContent({
  s3Key,
  fileType,
}: {
  s3Key: string;
  fileType: string;
}): Promise<string> {
  const bucket = process.env.APP_AWS_KNOWLEDGE_BASE_BUCKET;
  if (!bucket) throw new Error('Knowledge-base bucket is not configured.');
  const response = await createS3Client().send(
    new GetObjectCommand({ Bucket: bucket, Key: s3Key }),
  );
  if (!response.Body) throw new Error('Knowledge-base document has no body.');
  const bytes = await response.Body.transformToByteArray();
  const fileData = Buffer.from(bytes).toString('base64');
  const detectedType =
    response.ContentType || fileType || 'application/octet-stream';
  return extractContentFromFile(fileData, detectedType);
}

async function markFailed(documentId: string): Promise<void> {
  await db.knowledgeBaseDocument.update({
    where: { id: documentId },
    data: { processingStatus: 'failed', processedAt: new Date() },
  });
}

export async function processKnowledgeBaseDocument({
  payload,
  logger,
}: {
  payload: ProcessDocumentPayload;
  logger: ProcessDocumentLogger;
}): Promise<ProcessDocumentResult> {
  await logger.info('Processing knowledge-base document', { ...payload });
  try {
    const document = await db.knowledgeBaseDocument.findUnique({
      where: {
        id: payload.documentId,
        organizationId: payload.organizationId,
      },
    });
    if (!document) {
      return {
        success: false,
        documentId: payload.documentId,
        error: 'Document not found',
      };
    }

    await db.knowledgeBaseDocument.update({
      where: { id: document.id },
      data: { processingStatus: 'processing' },
    });
    const content = await extractDocumentContent({
      s3Key: document.s3Key,
      fileType: document.fileType,
    });
    if (!content.trim()) {
      await markFailed(document.id);
      return {
        success: false,
        documentId: document.id,
        error: 'No content extracted from document',
      };
    }

    const existing = await findEmbeddingsForSource(
      document.id,
      'knowledge_base_document',
      payload.organizationId,
    );
    if (existing.length > 0 && vectorIndex) {
      try {
        await vectorIndex.delete(existing.map((embedding) => embedding.id));
      } catch (error) {
        await logger.warn('Existing document embeddings could not be deleted', {
          documentId: document.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    const updatedAt = document.updatedAt.toISOString();
    const chunkItems = chunkText(content, 500, 50)
      .filter((chunk) => chunk.trim().length > 0)
      .map((chunk, chunkIndex) => ({
        id: `knowledge_base_document_${document.id}_chunk${chunkIndex}`,
        text: chunk,
        metadata: {
          organizationId: payload.organizationId,
          sourceType: 'knowledge_base_document' as const,
          sourceId: document.id,
          content: chunk,
          documentName: document.name,
          updatedAt,
        },
      }));
    if (chunkItems.length === 0) {
      await markFailed(document.id);
      return {
        success: false,
        documentId: document.id,
        error: 'No chunks created from document',
      };
    }

    await batchUpsertEmbeddings(chunkItems);
    await db.knowledgeBaseDocument.update({
      where: { id: document.id },
      data: { processingStatus: 'completed', processedAt: new Date() },
    });
    await logger.info('Knowledge-base document processed', {
      documentId: document.id,
      chunkCount: chunkItems.length,
    });
    return {
      success: true,
      documentId: document.id,
      chunkCount: chunkItems.length,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logger.error('Knowledge-base document processing failed', {
      documentId: payload.documentId,
      error: message,
    });
    try {
      await markFailed(payload.documentId);
    } catch (updateError) {
      await logger.error('Failed to mark knowledge-base document as failed', {
        documentId: payload.documentId,
        error:
          updateError instanceof Error ? updateError.message : 'Unknown error',
      });
    }
    return { success: false, documentId: payload.documentId, error: message };
  }
}
