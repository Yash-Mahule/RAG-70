/**
 * Machine detail.
 *
 * Aggregates information about one asset:
 *  - GET /machines/:id                metadata
 *  - GET /manuals?machineModelId=…    manuals for the machine's model
 *  - GET /conversations (filtered)    troubleshooting conversations
 *
 * No relationship the API does not support is invented.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  apiClient,
  type ConversationSummary,
  type MachineRecord,
  type ManualRecord,
} from '../lib/api-client';
import { useApi } from '../lib/use-api';
import { useAuth } from '../lib/auth';
import { useManualDownload } from '../hooks/use-manual-download';
import { formatDate, formatLocation, titleCase } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  DescriptionList,
  EmptyState,
  PageHeader,
  TabPanel,
  Tabs,
} from '../components/ui';
import { ErrorState, LoadingState } from '../components/states';
import { machineStatus, processingStatus } from '../lib/labels';
import { formatBytes } from '../lib/format';
import './page.css';

interface MachineDetailData {
  machine: MachineRecord;
  manuals: ManualRecord[];
  conversations: ConversationSummary[];
}

export function MachineDetailPage(): JSX.Element {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const { downloadingId, downloadManual } = useManualDownload();
  const [tab, setTab] = useState('overview');

  const { data, error, isInitialLoading, refetch } = useApi<MachineDetailData>(
    async () => {
      const machineResult = await apiClient.getMachine(id);
      const machine = machineResult.machine;
      const [manualsResult, conversationsResult] = await Promise.all([
        apiClient.listManuals({ machineModelId: machine.machineModelId, limit: 100 }),
        apiClient.listConversations({ limit: 100 }),
      ]);
      return {
        machine,
        manuals: manualsResult.data,
        conversations: conversationsResult.data.filter((c) => c.machineId === id),
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id],
  );

  if (isInitialLoading) {
    return (
      <div className="page">
        <Card>
          <LoadingState message="Loading machine…" />
        </Card>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="page">
        <Card>
          <ErrorState
            error={error ?? new Error('Not found')}
            onRetry={refetch}
            title="Could not load this machine"
          />
        </Card>
      </div>
    );
  }

  const { machine, manuals, conversations } = data;

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'manuals', label: 'Manuals', count: manuals.length },
    { id: 'conversations', label: 'Conversations', count: conversations.length },
  ];

  return (
    <div className="page">
      <PageHeader
        breadcrumbs={[{ label: 'Machines', to: '/machines' }, { label: machine.assetTag }]}
        title={machine.displayName ?? machine.assetTag}
        description={
          machine.modelSnapshot
            ? `${machine.modelSnapshot.manufacturer} ${machine.modelSnapshot.modelName} · ${machine.modelSnapshot.machineType}`
            : 'Machine model reference missing'
        }
        actions={
          can('machine.update') ? (
            <Link to={`/machines/${machine.id}/edit`} className="btn btn--secondary btn--sm">
              Edit machine
            </Link>
          ) : null
        }
      />

      <Card>
        <div className="entity-header">
          <div>
            <h2 style={{ marginBottom: 4 }}>{machine.assetTag}</h2>
            <p className="entity-header__meta">
              Serial {machine.serialNumber ?? '—'} · Registered {formatDate(machine.createdAt, false)}
            </p>
          </div>
          <div className="entity-header__badges">
            <Badge presentation={machineStatus(machine.status)} />
          </div>
        </div>

        <Tabs tabs={tabs} active={tab} onChange={setTab} />

        <TabPanel id="overview" active={tab}>
          <DescriptionList
            items={[
              { label: 'Asset tag', value: <span className="mono">{machine.assetTag}</span> },
              { label: 'Display name', value: machine.displayName ?? '—' },
              { label: 'Model', value: machine.modelSnapshot ? `${machine.modelSnapshot.manufacturer} ${machine.modelSnapshot.modelName}` : '—' },
              { label: 'Machine type', value: machine.modelSnapshot ? titleCase(machine.modelSnapshot.machineType) : '—' },
              { label: 'Serial number', value: machine.serialNumber ?? '—' },
              { label: 'Location', value: formatLocation(machine.location) },
              { label: 'Criticality', value: machine.criticality ? titleCase(machine.criticality) : '—' },
              { label: 'Installed', value: formatDate(machine.installedAt, false) },
              { label: 'Commissioned', value: formatDate(machine.commissionedAt, false) },
            ]}
          />
          {machine.notes && (
            <>
              <h3 className="subsection">Notes</h3>
              <p style={{ whiteSpace: 'pre-wrap' }}>{machine.notes}</p>
            </>
          )}
        </TabPanel>

        <TabPanel id="manuals" active={tab}>
          {manuals.length === 0 ? (
            <EmptyState
              title="No manuals for this model"
              message="Upload a manual for this machine's model to power grounded troubleshooting answers."
              action={
                can('manual.create') ? (
                  <Link to={`/manuals/upload?modelId=${machine.machineModelId}`} className="btn btn--primary btn--sm">
                    Upload manual
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Version</th>
                    <th>Processing</th>
                    <th>Size</th>
                    {can('manual.read') && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {manuals.map((manual) => (
                    <tr key={manual.id}>
                      <td>
                        <Link to={`/manuals/${manual.id}`}>{manual.title}</Link>
                      </td>
                      <td>{manual.documentVersion ?? '—'}</td>
                      <td>
                        <Badge presentation={processingStatus(manual.processingStatus)} size="sm" />
                      </td>
                      <td>{formatBytes(manual.fileSizeBytes)}</td>
                      {can('manual.read') && (
                        <td>
                          <Button
                            variant="ghost"
                            className="btn--sm"
                            loading={downloadingId === manual.id}
                            onClick={() => void downloadManual(manual)}
                            aria-label={`Download ${manual.title}`}
                          >
                            Download
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabPanel>

        <TabPanel id="conversations" active={tab}>
          {conversations.length === 0 ? (
            <EmptyState
              title="No troubleshooting conversations"
              message="Start a conversation scoped to this machine."
              icon="💬"
              action={
                can('conversation.create') ? (
                  <Link to={`/conversations/new?machineId=${machine.id}`} className="btn btn--primary btn--sm">
                    Start conversation
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Topic</th>
                    <th>Issue status</th>
                    <th>Messages</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {conversations.map((conversation) => (
                    <tr key={conversation.id}>
                      <td>
                        <Link to={`/conversations/${conversation.id}`}>
                          {conversation.title ?? 'Untitled conversation'}
                        </Link>
                      </td>
                      <td>{titleCase(conversation.issueStatus.replace(/_/g, ' '))}</td>
                      <td className="num">{conversation.messageCount}</td>
                      <td>{formatDate(conversation.lastMessageAt ?? conversation.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabPanel>

      </Card>

      <div className="form-actions">
        <Link to="/machines" className="btn btn--ghost">
          ← Back to machines
        </Link>
        {can('conversation.create') && (
          <Link to={`/conversations/new?machineId=${machine.id}`} className="btn btn--secondary">
            Start troubleshooting
          </Link>
        )}
        <Button variant="ghost" onClick={() => refetch()}>
          Refresh
        </Button>
      </div>
    </div>
  );
}
