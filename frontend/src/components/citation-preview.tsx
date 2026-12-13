/**
 * Citation preview: clicking a source lands on the real manual content.
 *
 * Manual sources fetch the actual stored chunk (section path, pages, text)
 * from `GET /manuals/:id/chunks/:chunkId`.
 */
import { useApi } from '../lib/use-api';
import { apiClient, type ManualChunk, type MessageRecord } from '../lib/api-client';
import { ErrorState, LoadingState } from './states';

type Source = MessageRecord['sources'][number];

interface Props {
  source: Source;
  onClose: () => void;
}

export function CitationPreview({ source, onClose }: Props): JSX.Element {
  const chunkQuery = useApi<ManualChunk | null>(
    () =>
      source.manualId && source.chunkId
        ? apiClient.getManualChunk(source.manualId, source.chunkId).then((r) => r.chunk)
        : Promise.resolve(null),
    [source.sourceId],
  );

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="source-title">
      <div className="modal__card modal__card--wide">
        <header className="modal__head">
          <h2 id="source-title" className="modal__title">
            {source.manualTitle}
          </h2>
          <button type="button" className="modal__close" onClick={onClose} aria-label="Close preview">
            ×
          </button>
        </header>

        <dl className="kv">
          <div className="kv__row">
            <dt>Version</dt>
            <dd>{source.manualVersion || '—'}</dd>
          </div>
          <div className="kv__row">
            <dt>Pages</dt>
            <dd>
              {source.pageStart
                ? source.pageEnd && source.pageEnd !== source.pageStart
                  ? `${source.pageStart}–${source.pageEnd}`
                  : String(source.pageStart)
                : '—'}
            </dd>
          </div>
          {source.sectionTitle && (
            <div className="kv__row">
              <dt>Section</dt>
              <dd>{source.sectionTitle}</dd>
            </div>
          )}
          <div className="kv__row">
            <dt>Source id</dt>
            <dd>
              <code>{source.sourceId}</code>
            </dd>
          </div>
        </dl>

        <div className="chunk-preview">
          {chunkQuery.isLoading && <LoadingState message="Loading the exact source chunk…" />}
          {chunkQuery.error && !chunkQuery.isLoading && (
            <ErrorState
              error={chunkQuery.error}
              onRetry={chunkQuery.refetch}
              title="Could not load the source chunk"
            />
          )}
          {chunkQuery.data && (
            <>
              {chunkQuery.data.sectionPath && chunkQuery.data.sectionPath.length > 0 && (
                <p className="chunk-preview__path">
                  {chunkQuery.data.sectionPath.join(' › ')}
                </p>
              )}
              <blockquote className="chunk-preview__text" data-testid="chunk-preview-text">
                {chunkQuery.data.text}
              </blockquote>
              <p className="chunk-preview__note">
                This is the exact chunk the answer was grounded on (pages{' '}
                {chunkQuery.data.pageStart}
                {chunkQuery.data.pageEnd !== chunkQuery.data.pageStart
                  ? `–${chunkQuery.data.pageEnd}`
                  : ''}
                ).
              </p>
            </>
          )}
        </div>

        <footer className="modal__foot">
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
