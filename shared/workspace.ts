export type WorkspaceKind = 'paper' | 'draft' | 'review';

export interface WorkspaceItem {
  id: string;
  kind: WorkspaceKind;
  title: string;
  detail: string;
  path: string;
}

export interface WorkspaceOverview {
  papers: number;
  drafts: number;
  pending: number;
  recent: WorkspaceItem[];
}
