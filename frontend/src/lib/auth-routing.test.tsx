/**
 * Protected-route integration tests for single-role MVP authentication.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, RequireAuth, RequireCapability } from './auth';
import { apiClient } from './api-client';

function mvpUser() {
  return {
    id: 'u1', username: 'user', email: 'u@example.test', fullName: 'Operator User',
    role: 'user' as const, isActive: true, mustChangePassword: false,
    lastLoginAt: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function renderWith(ui: React.ReactNode, initialPath = '/protected') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>{ui}</AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('RequireAuth', () => {
  it('redirects unauthenticated users to /login with the original path', async () => {
    renderWith(
      <Routes>
        <Route path="/login" element={<p>login page</p>} />
        <Route
          path="/protected"
          element={
            <RequireAuth>
              <p>secret content</p>
            </RequireAuth>
          }
        />
      </Routes>,
    );
    await waitFor(() => expect(screen.getByText('login page')).toBeInTheDocument());
    expect(screen.queryByText('secret content')).not.toBeInTheDocument();
  });

  it('renders content for an authenticated user', async () => {
    const user = mvpUser();
    sessionStorage.setItem('itp.accessToken', 'token');
    sessionStorage.setItem('itp.user', JSON.stringify(user));
    vi.spyOn(apiClient, 'me').mockResolvedValue({ user });

    renderWith(
      <Routes>
        <Route path="/login" element={<p>login page</p>} />
        <Route
          path="/protected"
          element={
            <RequireAuth>
              <p>secret content</p>
            </RequireAuth>
          }
        />
      </Routes>,
    );
    await waitFor(() => expect(screen.getByText('secret content')).toBeInTheDocument());
  });
});

describe('RequireCapability', () => {
  it('allows an authenticated user holding the MVP capability', async () => {
    const user = mvpUser();
    sessionStorage.setItem('itp.accessToken', 'token');
    sessionStorage.setItem('itp.user', JSON.stringify(user));
    vi.spyOn(apiClient, 'me').mockResolvedValue({ user });

    renderWith(
      <Routes>
        <Route path="/forbidden" element={<p>forbidden page</p>} />
        <Route
          path="/manuals"
          element={
            <RequireCapability capability="manual.create">
              <p>manual upload content</p>
            </RequireCapability>
          }
        />
      </Routes>,
      '/manuals',
    );
    await waitFor(() => expect(screen.getByText('manual upload content')).toBeInTheDocument());
  });
});
