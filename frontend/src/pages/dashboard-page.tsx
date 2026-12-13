/**
 * Operational dashboard (70% MVP).
 *
 * Metrics are derived directly from existing list endpoints for machines,
 * machine models, manuals, processing jobs, and troubleshooting conversations.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  apiClient,
  type ConversationSummary,
  type MachineModelRecord,
  type MachineRecord,
  type ManualRecord,
  type ProcessingJob,
} from '../lib/api-client';
import { useApi } from '../lib/use-api';
import { useAuth } from '../lib/auth';
import {
  Badge,
  Card,
  PageHeader,
  Skeleton,
  StatTile,
} from '../components/ui';
import { EmptyState, ErrorState } from '../components/states';
import { machineStatus, processingStatus } from '../lib/labels';
import { formatBytes, formatDate } from '../lib/format';
import './page.css';

interface DashboardData {
  machines: MachineRecord[];
  models: MachineModelRecord[];
  manuals: ManualRecord[];
  jobs: ProcessingJob[];
  conversations: ConversationSummary[];
}

function sortByDateDesc<T>(items: T[], key: keyof T): T[] {
  return [...items].sort(
    (a, b) => new Date(String(b[key])).getTime() - new Date(String(a[key])).getTime(),
  );
}

export function DashboardPage(): JSX.Element {
  const { user } = useAuth();
  const { data, error, isInitialLoading, isLoading, refetch } = useApi<DashboardData>(
    async () => {
      const [machines, models, manuals, jobs, conversations] = await Promise.all([
        apiClient.listMachines({ limit: 100 }).then((r) => r.data),
        apiClient.listModels({ limit: 100 }).then((r) => r.data),
        apiClient.listManuals({ limit: 100, sortBy: 'createdAt', sortOrder: 'desc' }).then((r) => r.data),
        apiClient.listProcessingJobs({ limit: 50 }).then((r) => r.data),
        apiClient.listConversations({ limit: 100 }).then((r) => r.data),
      ]);
      return { machines, models, manuals, jobs, conversations };
    },
    [],
  );

  const metrics = useMemo(() => {
    if (!data) return null;
    const activeJobs = data.jobs.filter((j) => ['queued', 'running', 'retrying'].includes(j.status));
    const processingManuals = data.manuals.filter((m) => m.processingStatus !== 'completed');
    const indexedManuals = data.manuals.filter((m) => m.isSearchable);
    const activeConversations = data.conversations.filter((c) => c.status === 'active');
    return {
      activeJobs,
      processingManuals,
      indexedManuals,
      activeConversations,
      recentManuals: sortByDateDesc(data.manuals, 'createdAt').slice(0, 5),
      recentConversations: sortByDateDesc(activeConversations, 'updatedAt').slice(0, 5),
      recentMachines: sortByDateDesc(data.machines, 'updatedAt').slice(0, 5),
    };
  }, [data]);

  return (
    <div className="page">
      <PageHeader
        title={`Welcome${user?.fullName ? `, ${user.fullName.split(' ')[0]}` : ''}`}
        description="Overview of your registered machines, indexed PDF manuals, and grounded RAG troubleshooting conversations."
        actions={
          <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
            <Link to="/manuals/upload" className="btn btn--secondary">
              Upload manual
            </Link>
            <Link to="/conversations/new" className="btn btn--primary">
              Start troubleshooting
            </Link>
          </div>
        }
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'Dashboard' }]}
      />

      {isInitialLoading && (
        <Card>
          <Skeleton lines={6} />
        </Card>
      )}

      {error && !isInitialLoading && (
        <ErrorState error={error} onRetry={refetch} title="Could not load the dashboard" />
      )}

      {metrics && (
        <>
          <div className="stat-grid" aria-label="Key metrics" aria-live="polite">
            <StatTile label="Machine models" value={data?.models.length ?? 0} icon="▤" to="/machine-models" />
            <StatTile label="Total machines" value={data?.machines.length ?? 0} icon="⚙" tone="info" to="/machines" />
            <StatTile label="Manuals indexed" value={metrics.indexedManuals.length} icon="📄" tone="ok" to="/manuals" />
            <StatTile
              label="Manuals processing"
              value={metrics.processingManuals.length}
              icon="◷"
              tone={metrics.activeJobs.length ? 'info' : undefined}
              to="/manuals"
            />
            <StatTile
              label="Active troubleshooting chats"
              value={metrics.activeConversations.length}
              icon="💬"
              tone="info"
              to="/conversations"
            />
          </div>

          <div className="dashboard-grid">
            <Card className="dashboard-card" labelledBy="dash-manuals">
              <div className="section-head">
                <h2 id="dash-manuals">Recently uploaded manuals</h2>
                <Link to="/manuals" className="btn btn--ghost btn--sm">
                  All manuals
                </Link>
              </div>
              {metrics.recentManuals.length === 0 ? (
                <EmptyState title="No manuals yet" message="Upload a digital PDF manual to power troubleshooting answers." />
              ) : (
                <ul className="dash-list">
                  {metrics.recentManuals.map((manual) => (
                    <li key={manual.id} className="dash-list__item">
                      <Badge presentation={processingStatus(manual.processingStatus)} size="sm" />
                      <span className="dash-list__text">
                        <Link to={`/manuals/${manual.id}`}>{manual.title}</Link>
                        <span className="muted"> · {formatBytes(manual.fileSizeBytes)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="dashboard-card" labelledBy="dash-machines">
              <div className="section-head">
                <h2 id="dash-machines">Registered machines</h2>
                <Link to="/machines" className="btn btn--ghost btn--sm">
                  All machines
                </Link>
              </div>
              {metrics.recentMachines.length === 0 ? (
                <EmptyState title="No machines yet" message="Register a machine instance to scope troubleshooting." />
              ) : (
                <ul className="dash-list">
                  {metrics.recentMachines.map((machine) => (
                    <li key={machine.id} className="dash-list__item">
                      <Badge presentation={machineStatus(machine.status)} size="sm" />
                      <span className="dash-list__text">
                        <Link to={`/machines/${machine.id}`}>{machine.displayName ?? machine.assetTag}</Link>
                        <span className="muted"> · {machine.assetTag}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="dashboard-card dashboard-card--wide" labelledBy="dash-conversations">
              <div className="section-head">
                <h2 id="dash-conversations">Recent troubleshooting activity</h2>
                <Link to="/conversations" className="btn btn--ghost btn--sm">
                  All conversations
                </Link>
              </div>
              {metrics.recentConversations.length === 0 ? (
                <EmptyState
                  title="No active conversations"
                  message="Start a troubleshooting conversation scoped to a machine."
                  icon="💬"
                  action={
                    <Link to="/conversations/new" className="btn btn--primary btn--sm">
                      New conversation
                    </Link>
                  }
                />
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Topic</th>
                        <th>Machine</th>
                        <th>Messages</th>
                        <th>Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metrics.recentConversations.map((conversation) => (
                        <tr key={conversation.id}>
                          <td>
                            <Link to={`/conversations/${conversation.id}`}>
                              {conversation.title ?? 'Untitled conversation'}
                            </Link>
                          </td>
                          <td>{conversation.machineLabel ?? '—'}</td>
                          <td className="num">{conversation.messageCount}</td>
                          <td>{formatDate(conversation.lastMessageAt ?? conversation.updatedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          {isLoading && !isInitialLoading && (
            <p className="page__note" role="status">
              Refreshing…
            </p>
          )}
        </>
      )}
    </div>
  );
}
