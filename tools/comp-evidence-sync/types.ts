export type CompTaskStatus =
  | 'todo'
  | 'in_progress'
  | 'in_review'
  | 'done'
  | 'not_relevant'
  | 'failed';

export interface ApprovedWorkItem {
  id: number;
  title: string;
  state: string;
  workItemType: string;
  iterationPath?: string;
  tags: string[];
  changedDate?: string;
  url: string;
}

export interface CompTask {
  id: string;
  title: string;
  description: string;
  status: CompTaskStatus;
}

export interface EvidenceArtifact {
  key: string;
  title: string;
  content: string;
  sourceUrl?: string;
}

export interface CompDocument {
  id: string;
  name: string;
  processingStatus?: string;
}

export interface TaskAction {
  kind: 'create' | 'update' | 'skip';
  sourceKey: string;
  taskId?: string;
  title: string;
  description: string;
  status: CompTaskStatus;
}

export interface DocumentAction {
  kind: 'upload' | 'process' | 'skip';
  sourceKey: string;
  documentId?: string;
  fileName: string;
  content: string;
}

export interface SyncInput {
  workItems: ApprovedWorkItem[];
  currentTasks: CompTask[];
  artifacts: EvidenceArtifact[];
  currentDocuments: CompDocument[];
}

export interface SyncPlan {
  taskActions: TaskAction[];
  documentActions: DocumentAction[];
}
