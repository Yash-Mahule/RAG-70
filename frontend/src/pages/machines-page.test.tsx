/**
 * Machines list page tests: data render, empty state, and error retry.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { MachinesPage } from './machines-page';
import { AuthProvider } from '../lib/auth';
import { ToastProvider } from '../lib/toast';
import { apiClient, ApiClientError } from '../lib/api-client';
import type { MachineRecord } from '../lib/api-client';

function makeUser() {
  return {
    id: 'u1',
    username: 'tech',
    email: 'tech@example.test',
    fullName: 'Tech User',
    role: 'user' as const,
    isActive: true,
    mustChangePassword: false,
    lastLoginAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function renderAs(user: ReturnType<typeof makeUser>): void {
  sessionStorage.setItem('itp.accessToken', 'token');
  sessionStorage.setItem('itp.user', JSON.stringify(user));
  vi.spyOn(apiClient, 'me').mockResolvedValue({ user });
  render(
    <MemoryRouter>
      <AuthProvider>
        <ToastProvider>
          <MachinesPage />
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

const machine: MachineRecord = {
  id: 'm1', assetTag: 'CNC-01', machineModelId: 'mdl1',
  modelSnapshot: { manufacturer: 'Haas', modelName: 'VF-2', machineType: 'cnc_mill' },
  displayName: 'Mill 1', serialNumber: 'SN-1', location: { site: 'Plant A', area: 'Line 2' },
  status: 'operational', installedAt: null, commissionedAt: null, criticality: 'high',
  notes: null,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('MachinesPage', () => {
  it('renders machines with status badge', async () => {
    vi.spyOn(apiClient, 'listMachines').mockResolvedValue({
      data: [machine],
      meta: { requestId: 'r1', timestamp: '', pagination: { page: 1, limit: 15, total: 1, totalPages: 1 } },
      status: 200,
    });
    vi.spyOn(apiClient, 'listModels').mockResolvedValue({
      data: [], meta: { requestId: 'r2', timestamp: '' }, status: 200,
    });
    renderAs(makeUser());

    expect(await screen.findByText('CNC-01')).toBeInTheDocument();
    expect(screen.getByText('Mill 1')).toBeInTheDocument();
    expect(screen.getAllByText('Operational').length).toBeGreaterThan(0);
    expect(screen.getByText('Plant A · Line 2')).toBeInTheDocument();
  });

  it('shows empty state and offers register action', async () => {
    vi.spyOn(apiClient, 'listMachines').mockResolvedValue({
      data: [],
      meta: { requestId: 'r1', timestamp: '', pagination: { page: 1, limit: 15, total: 0, totalPages: 0 } },
      status: 200,
    });
    vi.spyOn(apiClient, 'listModels').mockResolvedValue({
      data: [], meta: { requestId: 'r2', timestamp: '' }, status: 200,
    });
    renderAs(makeUser());

    expect(await screen.findByText(/no machines found/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: /register machine/i }).length).toBeGreaterThan(0),
    );
  });

  it('renders an error state and retries', async () => {
    const list = vi
      .spyOn(apiClient, 'listMachines')
      .mockRejectedValueOnce(new ApiClientError('NETWORK_ERROR', 'Cannot reach the API.'))
      .mockResolvedValueOnce({
        data: [machine],
        meta: { requestId: 'r1', timestamp: '', pagination: { page: 1, limit: 15, total: 1, totalPages: 1 } },
        status: 200,
      });
    vi.spyOn(apiClient, 'listModels').mockResolvedValue({
      data: [], meta: { requestId: 'r2', timestamp: '' }, status: 200,
    });
    renderAs(makeUser());

    expect(await screen.findByText(/could not load machines/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('CNC-01')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });
});
