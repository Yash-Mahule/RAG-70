/**
 * Manuals list page tests: render rows and trigger authenticated PDF download.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ManualsPage } from './manuals-page';
import { AuthProvider } from '../lib/auth';
import { ToastProvider } from '../lib/toast';
import { apiClient, type ManualRecord } from '../lib/api-client';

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

const manual: ManualRecord = {
  id: 'man1',
  title: 'VF-2 Service Manual',
  description: null,
  manufacturer: 'Haas',
  scope: 'model',
  machineModelId: 'mdl1',
  machineId: null,
  documentType: 'service',
  documentNumber: 'DOC-1',
  documentVersion: 'v1.0',
  revision: null,
  isActive: true,
  language: 'en',
  originalFilename: 'haas-vf2.pdf',
  fileSizeBytes: 2048,
  sha256: 'abc',
  mimeType: 'application/pdf',
  pageCount: 12,
  processingStatus: 'completed',
  processingVersion: '1.0',
  indexedChunkCount: 8,
  extractionMethod: 'pypdf',
  indexedAt: '2026-01-01T00:00:00.000Z',
  processedAt: '2026-01-01T00:00:00.000Z',
  failedAt: null,
  failureReason: null,
  isSearchable: true,
  uploadedBy: 'u1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function renderPage(): void {
  const user = makeUser();
  sessionStorage.setItem('itp.accessToken', 'token');
  sessionStorage.setItem('itp.user', JSON.stringify(user));
  vi.spyOn(apiClient, 'me').mockResolvedValue({ user });
  render(
    <MemoryRouter>
      <AuthProvider>
        <ToastProvider>
          <ManualsPage />
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('ManualsPage', () => {
  it('renders manuals and downloads the selected PDF', async () => {
    vi.spyOn(apiClient, 'listModels').mockResolvedValue({
      data: [],
      meta: { requestId: 'r1', timestamp: '' },
      status: 200,
    });
    vi.spyOn(apiClient, 'listManuals').mockResolvedValue({
      data: [manual],
      meta: {
        requestId: 'r2',
        timestamp: '',
        pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
      },
      status: 200,
    });
    const downloadSpy = vi.spyOn(apiClient, 'downloadManual').mockResolvedValue();

    renderPage();

    const btn = await screen.findByRole('button', { name: 'Download VF-2 Service Manual' });
    await userEvent.click(btn);

    expect(downloadSpy).toHaveBeenCalledWith('man1', 'haas-vf2.pdf');
  });
});
