import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { MappingStatusBadge, ConfidenceBadge } from '../../src/features/evidence/evidenceShared.jsx';
import { MappingReviewPage } from '../../src/features/evidence/MappingReviewPage.jsx';
import { useAuthStore } from '../../src/store/authStore.js';
import { cycleApi, evidenceMgmtApi, masterApi } from '../../src/api/endpoints.js';

vi.mock('../../src/api/endpoints.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    cycleApi: {
      ...actual.cycleApi,
      listPeriods: vi.fn(),
      listRecords: vi.fn(),
    },
    masterApi: {
      ...actual.masterApi,
      listDepartments: vi.fn(),
    },
    evidenceMgmtApi: {
      ...actual.evidenceMgmtApi,
      getAnalytics: vi.fn(),
      listMappings: vi.fn(),
    },
  };
});

function renderWithProviders(ui) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Evidence Management UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      user: { id: 'u1', display_name: 'Asha Admin', roles: ['Admin'] },
      accessToken: 'tok',
      status: 'authed',
    });
    cycleApi.listPeriods.mockResolvedValue({ data: [] });
    masterApi.listDepartments.mockResolvedValue({ data: [] });
    evidenceMgmtApi.getAnalytics.mockResolvedValue({
      total_documents: 4,
      successfully_mapped: 3,
      pending_review: 1,
      unmapped_documents: 1,
      failed_processing: 0,
      confirmed_mappings: 2,
      coverage_by_pillar: [{ pillar_code: 'E', pillar_name: 'Environmental', total_kpis: 4, covered_kpis: 2, coverage_pct: 50 }],
    });
    evidenceMgmtApi.listMappings.mockResolvedValue({
      data: [
        {
          id: 'd1',
          document_id: 'd1',
          file_name: 'electricity_bill_q1.csv',
          document_type: 'Electricity Bill',
          mime_type: 'text/csv',
          file_size_bytes: 512,
          mapping_status: 'Suggested',
          extracted_data: { measurement_value: 12400, unit: 'kWh' },
          period: { id: 'p1', period_name: 'FY2026 Q1' },
          department: { id: 'dep1', department_name: 'Operations' },
          primary_mapping: {
            id: 'm1',
            kpi_record_id: 'r1',
            mapping_status: 'Suggested',
            confidence_score: 0.92,
            extracted_value: 12400,
            extracted_unit: 'kWh',
            kpi: { id: 'k1', kpi_code: 'ENV-01', kpi_name: 'Grid Electricity' },
            period: { id: 'p1', period_name: 'FY2026 Q1' },
          },
          mappings: [],
        },
      ],
      meta: { page: 1, limit: 20, total: 1, total_pages: 1 },
    });
  });

  test('MappingStatusBadge and ConfidenceBadge render labels and percentages', () => {
    render(
      <div>
        <MappingStatusBadge status="Review Required" />
        <ConfidenceBadge score={0.86} />
      </div>,
    );
    expect(screen.getByText('Review Required')).toBeInTheDocument();
    expect(screen.getByText('86%')).toBeInTheDocument();
  });

  test('MappingReviewPage renders analytics cards, pillar coverage, and suggested mapping row', async () => {
    renderWithProviders(<MappingReviewPage />);
    expect(await screen.findByText('electricity_bill_q1.csv')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Electricity Bill' })).toBeInTheDocument();
    expect(screen.getByText('ENV-01')).toBeInTheDocument();
    expect(screen.getByText('92%')).toBeInTheDocument();
    expect(screen.getByText(/Evidence Coverage by ESG Pillar/i)).toBeInTheDocument();
  });
});
