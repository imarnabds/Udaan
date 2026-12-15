import type {
  AdminAllotmentConsentDto,
  AdminApplicationDto,
  AdminConsentStatus,
  AdminDashboardData,
  AllotmentCheckRunDto,
  AllotmentImportBatchDto,
  AllotmentSchedulerStatusDto,
  AllotmentVerificationRecordDto,
  ApplicationStatus,
  AuditEntityType,
  AuditLogDto,
  ConsentProofSource,
  IpoConsentReadinessDto,
  IpoDto,
  IpoRequestDto,
  IpoRequestStatus,
  IpoStatus,
  PaginatedResponse,
  PaginationMeta,
  ProviderFeasibilityReportDto,
  PublicationStatus,
  RegistrarCode,
  RegistrarDescriptorDto,
  UserConsentStatus,
  UserDto,
  UserSummaryData,
  VerificationReviewState,
} from '@/types';
import { apiRequest, buildQueryString } from './api';

export function fetchAdminDashboard(): Promise<AdminDashboardData> {
  return apiRequest<AdminDashboardData>('/api/admin/dashboard');
}

export function fetchAdminUsers(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: 'all' | 'active' | 'inactive';
  sortBy?: 'createdAt' | 'name' | 'username';
  sortOrder?: 'asc' | 'desc';
}): Promise<PaginatedResponse<UserDto>> {
  return apiRequest<PaginatedResponse<UserDto>>(
    `/api/admin/users${buildQueryString(params)}`,
  );
}

export function fetchAdminUserSummary(userId: string): Promise<UserSummaryData> {
  return apiRequest<UserSummaryData>(`/api/admin/users/${userId}/summary`);
}

export function fetchAdminUserApprovedIpos(userId: string): Promise<{ ipos: IpoDto[] }> {
  return apiRequest<{ ipos: IpoDto[] }>(`/api/admin/users/${userId}/approved-ipos`);
}

export function createAdminUser(payload: {
  name: string;
  username: string;
  email?: string;
  password: string;
  mustChangePassword?: boolean;
  isActive?: boolean;
}): Promise<{ user: UserDto }> {
  return apiRequest<{ user: UserDto }>('/api/admin/users', {
    method: 'POST',
    body: payload,
  });
}

export function updateAdminUser(
  userId: string,
  payload: { name?: string; username?: string; email?: string | null },
): Promise<{ user: UserDto }> {
  return apiRequest<{ user: UserDto }>(`/api/admin/users/${userId}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function updateAdminUserStatus(
  userId: string,
  isActive: boolean,
): Promise<{ user: UserDto }> {
  return apiRequest<{ user: UserDto }>(`/api/admin/users/${userId}/status`, {
    method: 'PATCH',
    body: { isActive },
  });
}

export function resetAdminUserPassword(
  userId: string,
  payload: { newPassword: string; mustChangePassword: boolean },
): Promise<{ user: UserDto; message: string }> {
  return apiRequest<{ user: UserDto; message: string }>(
    `/api/admin/users/${userId}/reset-password`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
}

export function fetchAdminIpos(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: 'ALL' | IpoStatus;
  publicationStatus?: 'ALL' | PublicationStatus;
  active?: 'all' | 'true' | 'false';
  sortBy?: 'createdAt' | 'openDate' | 'closeDate' | 'ipoName';
  sortOrder?: 'asc' | 'desc';
}): Promise<PaginatedResponse<IpoDto>> {
  return apiRequest<PaginatedResponse<IpoDto>>(
    `/api/admin/ipos${buildQueryString(params)}`,
  );
}

export function createAdminIpo(payload: {
  companyName: string;
  ipoName: string;
  ipoPrice: number;
  openDate: string;
  closeDate: string;
  listingDate?: string | null;
  status: IpoStatus;
  publicationStatus?: PublicationStatus;
  description?: string;
  isActive: boolean;
}): Promise<{ ipo: IpoDto }> {
  return apiRequest<{ ipo: IpoDto }>('/api/admin/ipos', {
    method: 'POST',
    body: payload,
  });
}

export function updateAdminIpo(
  ipoId: string,
  payload: {
    companyName?: string;
    ipoName?: string;
    ipoPrice?: number;
    openDate?: string;
    closeDate?: string;
    listingDate?: string | null;
    status?: IpoStatus;
    publicationStatus?: PublicationStatus;
    description?: string;
    isActive?: boolean;
  },
): Promise<{ ipo: IpoDto }> {
  return apiRequest<{ ipo: IpoDto }>(`/api/admin/ipos/${ipoId}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function publishAdminIpo(
  ipoId: string,
  publicationStatus: PublicationStatus,
): Promise<{ ipo: IpoDto }> {
  return apiRequest<{ ipo: IpoDto }>(`/api/admin/ipos/${ipoId}/publish`, {
    method: 'PATCH',
    body: { publicationStatus },
  });
}

export function fetchAdminRequests(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: 'ALL' | IpoRequestStatus;
  userId?: string;
  ipoId?: string;
}): Promise<PaginatedResponse<IpoRequestDto>> {
  return apiRequest<PaginatedResponse<IpoRequestDto>>(
    `/api/admin/requests${buildQueryString(params)}`,
  );
}

export function fetchAdminRequestById(requestId: string): Promise<{ request: IpoRequestDto }> {
  return apiRequest<{ request: IpoRequestDto }>(`/api/admin/requests/${requestId}`);
}

export function approveAdminRequest(requestId: string): Promise<{ request: IpoRequestDto }> {
  return apiRequest<{ request: IpoRequestDto }>(`/api/admin/requests/${requestId}/approve`, {
    method: 'PATCH',
  });
}

export function rejectAdminRequest(
  requestId: string,
  rejectionReason = '',
): Promise<{ request: IpoRequestDto }> {
  return apiRequest<{ request: IpoRequestDto }>(`/api/admin/requests/${requestId}/reject`, {
    method: 'PATCH',
    body: { rejectionReason },
  });
}

export function fetchAdminApplications(params: {
  page?: number;
  limit?: number;
  search?: string;
  userId?: string;
  ipoId?: string;
  status?: 'ALL' | ApplicationStatus;
  sortBy?: 'updatedAt' | 'createdAt' | 'applicantName' | 'status';
  sortOrder?: 'asc' | 'desc';
}): Promise<PaginatedResponse<AdminApplicationDto>> {
  return apiRequest<PaginatedResponse<AdminApplicationDto>>(
    `/api/admin/applications${buildQueryString(params)}`,
  );
}

export function fetchAdminApplicationSensitive(
  applicationId: string,
): Promise<{ id: string; pan: string; upiId: string }> {
  return apiRequest<{ id: string; pan: string; upiId: string }>(
    `/api/admin/applications/${applicationId}/sensitive`,
  );
}

export function createAdminApplication(payload: {
  userId: string;
  ipoId: string;
  applicantName: string;
  pan: string;
  upiId: string;
  status: ApplicationStatus;
}): Promise<{ application: AdminApplicationDto }> {
  return apiRequest<{ application: AdminApplicationDto }>('/api/admin/applications', {
    method: 'POST',
    body: payload,
  });
}

export function updateAdminApplication(
  applicationId: string,
  payload: {
    userId?: string;
    ipoId?: string;
    applicantName?: string;
    pan?: string;
    upiId?: string;
    status?: ApplicationStatus;
  },
): Promise<{ application: AdminApplicationDto }> {
  return apiRequest<{ application: AdminApplicationDto }>(
    `/api/admin/applications/${applicationId}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
}

export function deleteAdminApplication(
  applicationId: string,
): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(
    `/api/admin/applications/${applicationId}`,
    {
      method: 'DELETE',
    },
  );
}

export function fetchAdminAuditLogs(params: {
  page?: number;
  limit?: number;
  search?: string;
  entityType?: 'ALL' | AuditEntityType;
  action?: string;
}): Promise<PaginatedResponse<AuditLogDto>> {
  return apiRequest<PaginatedResponse<AuditLogDto>>(
    `/api/admin/audit-logs${buildQueryString(params)}`,
  );
}

export function fetchAdminAllotmentProviders(): Promise<{
  providers: RegistrarDescriptorDto[];
  environment: {
    nodeEnv: string;
    mockProviderEnabled: boolean;
    externalProvidersEnabled: boolean;
    schedulerEnabled: boolean;
    schedulerIntervalMs: number;
  };
}> {
  return apiRequest('/api/admin/allotment/providers');
}

export function fetchAdminIpoFeasibility(ipoId: string): Promise<{
  feasibility: ProviderFeasibilityReportDto;
  readiness: IpoConsentReadinessDto;
}> {
  return apiRequest(`/api/admin/allotment/ipos/${ipoId}/feasibility`);
}

export function updateAdminIpoRegistrarConfig(
  ipoId: string,
  payload: {
    registrarCode: RegistrarCode;
    registrarReferenceId: string;
    autoAllotmentCheckEnabled: boolean;
  },
): Promise<{ ipo: IpoDto; feasibility: ProviderFeasibilityReportDto }> {
  return apiRequest(`/api/admin/allotment/ipos/${ipoId}/registrar`, {
    method: 'PATCH',
    body: payload,
  });
}

export function fetchAdminAllotmentConsents(params: {
  page?: number;
  limit?: number;
  search?: string;
  userId?: string;
  ipoId?: string;
  userGateStatus?: 'ALL' | UserConsentStatus;
  adminGateStatus?: 'ALL' | AdminConsentStatus;
  dualAuthorized?: 'all' | 'true' | 'false';
}): Promise<PaginatedResponse<AdminAllotmentConsentDto>> {
  return apiRequest<PaginatedResponse<AdminAllotmentConsentDto>>(
    `/api/admin/allotment/consents${buildQueryString(params)}`,
  );
}

export function verifyAdminAllotmentConsent(
  applicationId: string,
  payload: {
    status: 'VERIFIED' | 'REVOKED';
    consentSource?: ConsentProofSource;
    proofReference?: string;
    revocationReason?: string;
  },
): Promise<{ consent: AdminAllotmentConsentDto }> {
  return apiRequest(`/api/admin/allotment/consents/${applicationId}/verify`, {
    method: 'PATCH',
    body: payload,
  });
}

export function bulkVerifyAdminAllotmentConsent(payload: {
  applicationIds: string[];
  status: 'VERIFIED' | 'REVOKED';
  consentSource?: ConsentProofSource;
  proofReference?: string;
  revocationReason?: string;
}): Promise<{ updatedCount: number; consents: AdminAllotmentConsentDto[] }> {
  return apiRequest('/api/admin/allotment/consents/bulk-verify', {
    method: 'PATCH',
    body: payload,
  });
}

export function importAllotmentReport(payload: {
  ipoId: string;
  sourceRegistrar?: RegistrarCode;
  applyMode: 'PREVIEW' | 'APPLY_EXACT_MATCHES';
  file: File;
}): Promise<{
  batch: AllotmentImportBatchDto;
  records: AllotmentVerificationRecordDto[];
}> {
  const form = new FormData();
  form.append('ipoId', payload.ipoId);
  form.append('applyMode', payload.applyMode);
  if (payload.sourceRegistrar) {
    form.append('sourceRegistrar', payload.sourceRegistrar);
  }
  form.append('reportFile', payload.file);
  return apiRequest('/api/admin/allotment/import', {
    method: 'POST',
    body: form,
  });
}

export function applyImportBatchExactMatches(batchId: string): Promise<{
  batch: AllotmentImportBatchDto;
  appliedCount: number;
}> {
  return apiRequest(`/api/admin/allotment/batches/${batchId}/apply-exact`, {
    method: 'POST',
  });
}

export function fetchImportBatches(params: {
  page?: number;
  limit?: number;
  ipoId?: string;
  search?: string;
}): Promise<PaginatedResponse<AllotmentImportBatchDto>> {
  return apiRequest(`/api/admin/allotment/batches${buildQueryString(params)}`);
}

export function fetchVerificationRecords(params: {
  page?: number;
  limit?: number;
  search?: string;
  ipoId?: string;
  batchId?: string;
  reviewState?: 'ALL' | VerificationReviewState;
  reportedOutcome?: string;
}): Promise<PaginatedResponse<AllotmentVerificationRecordDto>> {
  return apiRequest(`/api/admin/allotment/records${buildQueryString(params)}`);
}

export function resolveVerificationRecord(
  recordId: string,
  payload: {
    action: 'APPROVE_AND_APPLY' | 'DISMISS';
    targetStatus?: Extract<ApplicationStatus, 'ALLOTTED' | 'NOT_ALLOTTED'>;
    remarks?: string;
  },
): Promise<{ record: AllotmentVerificationRecordDto }> {
  return apiRequest(`/api/admin/allotment/records/${recordId}/resolve`, {
    method: 'PATCH',
    body: payload,
  });
}

export function triggerAllotmentRun(payload: {
  ipoId?: string;
  forceRetry?: boolean;
}): Promise<{
  run: AllotmentCheckRunDto;
  scheduler: AllotmentSchedulerStatusDto;
}> {
  return apiRequest('/api/admin/allotment/runs', {
    method: 'POST',
    body: payload,
  });
}

export function fetchAllotmentRuns(params: {
  page?: number;
  limit?: number;
  ipoId?: string;
}): Promise<{
  items: AllotmentCheckRunDto[];
  scheduler: AllotmentSchedulerStatusDto;
  pagination: PaginationMeta;
}> {
  return apiRequest(`/api/admin/allotment/runs${buildQueryString(params)}`);
}

export function triggerSingleApplicationCheck(applicationId: string): Promise<{
  executedProvider: boolean;
  previousStatus: ApplicationStatus;
  nextStatus: ApplicationStatus;
  statusUpdated: boolean;
  result: { outcome: string; message: string; allottedUnits: number | null };
}> {
  return apiRequest(`/api/admin/allotment/applications/${applicationId}/check`, {
    method: 'POST',
  });
}

export function seedLocalMockFixtures(payload: {
  ipoId: string;
  entries: Array<{
    pan: string;
    outcome: 'ALLOTTED' | 'NOT_ALLOTTED' | 'RESULT_NOT_PUBLISHED' | 'AMBIGUOUS' | 'NOT_FOUND' | 'PROVIDER_UNAVAILABLE';
    allottedUnits?: number;
    remarks?: string;
  }>;
}): Promise<{ seeded: boolean; ipoId: string; entryCount: number }> {
  return apiRequest('/api/admin/allotment/mock-fixtures', {
    method: 'POST',
    body: payload,
  });
}
