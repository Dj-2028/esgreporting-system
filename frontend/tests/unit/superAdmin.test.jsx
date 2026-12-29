import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { PlatformDashboardPage } from '../../src/features/superAdmin/SuperAdminPages.jsx';
import { superAdminApi } from '../../src/api/endpoints.js';

vi.mock('../../src/api/endpoints.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    superAdminApi: {
      ...actual.superAdminApi,
      getDashboard: vi.fn(),
    },
  };
});

describe('Super Admin UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    superAdminApi.getDashboard.mockResolvedValue({
      summary: {
        total_organisations: 2,
        active_organisations: 2,
        suspended_organisations: 0,
        total_users: 9,
        active_reporting_periods: 3,
        pending_approvals: 4,
      },
      organisation_progress: [
        {
          id: 'org1',
          organization_name: 'Hosho Demo Corporation',
          organization_code: 'DEMO',
          approved_records: 6,
          total_records: 8,
          completion_pct: 75,
        },
      ],
      recent_activity: [],
    });
  });

  test('PlatformDashboardPage renders KPI summary cards and organisation progress', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PlatformDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: /Platform Dashboard/i })).toBeInTheDocument();
    expect(screen.getByText(/Hosho Demo Corporation \(DEMO\)/i)).toBeInTheDocument();
    expect(screen.getByText(/75%/i)).toBeInTheDocument();
  });
});
