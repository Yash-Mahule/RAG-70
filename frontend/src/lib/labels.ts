/**
 * Canonical human labels + semantic tone for status enums used in the app.
 */

export type Tone = 'ok' | 'info' | 'warn' | 'error' | 'neutral';

export interface StatusPresentation {
  icon: string;
  label: string;
  tone: Tone;
}

function map(entries: Record<string, StatusPresentation>, fallbackLabel?: (key: string) => string) {
  return (status: string): StatusPresentation =>
    entries[status] ?? {
      icon: '·',
      label: fallbackLabel ? fallbackLabel(status) : status.replace(/_/g, ' '),
      tone: 'neutral',
    };
}

export const issueStatus = map({
  unknown: { icon: '?', label: 'Unknown', tone: 'neutral' },
  investigating: { icon: '▶', label: 'Investigating', tone: 'info' },
  temporary_fix: { icon: '◐', label: 'Temporary fix in place', tone: 'warn' },
  resolved: { icon: '✓', label: 'Resolved', tone: 'ok' },
  unresolved: { icon: '✕', label: 'Unresolved', tone: 'error' },
  recurring: { icon: '↻', label: 'Recurring', tone: 'warn' },
  escalated: { icon: '↑', label: 'Escalated', tone: 'error' },
});

export const processingStatus = map({
  queued: { icon: '◷', label: 'Queued', tone: 'neutral' },
  processing: { icon: '▶', label: 'Processing', tone: 'info' },
  extraction_failed: { icon: '✕', label: 'Extraction failed', tone: 'error' },
  chunking_failed: { icon: '✕', label: 'Chunking failed', tone: 'error' },
  embedding_failed: { icon: '✕', label: 'Embedding failed', tone: 'error' },
  failed: { icon: '✕', label: 'Failed', tone: 'error' },
  completed: { icon: '✓', label: 'Completed — searchable', tone: 'ok' },
});

export const jobStatus = map({
  queued: { icon: '◷', label: 'Queued', tone: 'neutral' },
  running: { icon: '▶', label: 'Running', tone: 'info' },
  succeeded: { icon: '✓', label: 'Succeeded', tone: 'ok' },
  completed: { icon: '✓', label: 'Completed', tone: 'ok' },
  failed: { icon: '✕', label: 'Failed', tone: 'error' },
  cancelled: { icon: '✕', label: 'Cancelled', tone: 'neutral' },
  retrying: { icon: '↻', label: 'Retrying', tone: 'warn' },
});

export const machineStatus = map({
  operational: { icon: '●', label: 'Operational', tone: 'ok' },
  down: { icon: '■', label: 'Down', tone: 'error' },
  maintenance: { icon: '⚙', label: 'Out for service', tone: 'warn' },
  retired: { icon: '○', label: 'Retired', tone: 'neutral' },
});

export const conversationStatus = map({
  active: { icon: '▶', label: 'Active', tone: 'info' },
  closed: { icon: '■', label: 'Closed', tone: 'neutral' },
  archived: { icon: '▤', label: 'Archived', tone: 'neutral' },
});

export const techActionStatus = map({
  planned: { icon: '◷', label: 'Planned', tone: 'neutral' },
  attempted: { icon: '▶', label: 'Attempted', tone: 'info' },
  completed: { icon: '✓', label: 'Completed', tone: 'ok' },
  failed: { icon: '✕', label: 'Failed', tone: 'error' },
  not_applicable: { icon: '—', label: 'Not applicable', tone: 'neutral' },
});
