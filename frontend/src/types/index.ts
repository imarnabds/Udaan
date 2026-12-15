export type UserRole = 'ADMIN' | 'USER';

export type IpoStatus = 'UPCOMING' | 'OPEN' | 'CLOSED' | 'LISTED';
export type PublicationStatus = 'DRAFT' | 'PUBLISHED';
export type RegistrarCode =
  | 'NONE'
  | 'MOCK_REGISTRAR'
  | 'KFINTECH'
  | 'LINKINTIME'
  | 'BIGSHARE'
  | 'CAMEO'
  | 'SKYLINE';
export type IpoRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type ApplicationStatus = 'APPLIED' | 'ALLOTTED' | 'NOT_ALLOTTED';
export type UserConsentStatus = 'PENDING' | 'GRANTED' | 'REVOKED';
export type AdminConsentStatus = 'PENDING' | 'VERIFIED' | 'REVOKED';
export type ConsentProofSource =
  | 'NOT_COLLECTED'
  | 'WRITTEN'
  | 'VERBAL_RECORDED'
  | 'DIGITAL_AUTHORIZATION';
export type AuditEntityType =
  | 'USER'
  | 'IPO'
  | 'IPO_REQUEST'
  | 'APPLICATION'
  | 'AUTH'
  | 'ALLOTMENT_CONSENT'
  | 'ALLOTMENT_PROVIDER'
  | 'ALLOTMENT_IMPORT'
  | 'ALLOTMENT_CHECK';

export type NotificationType =
  | 'APPLICATION_CREATED'
  | 'APPLICATION_UPDATED'
  | 'APPLICATION_STATUS_CHANGED'
  | 'APPLICATION_DELETED'
  | 'IPO_PUBLISHED'
  | 'IPO_REQUEST_CREATED'
  | 'IPO_REQUEST_APPROVED'
  | 'IPO_REQUEST_REJECTED'
  | 'ALLOTMENT_CONSENT_UPDATED'
  | 'ALLOTMENT_RESULT_VERIFIED'
  | 'ALLOTMENT_CHECK_REVIEW_REQUIRED';

export interface UserDto {
  id: string;
  name: string;
  username: string;
  email: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  totalApplications?: number;
}

export interface IpoDto {
  id: string;
  companyName: string;
  ipoName: string;
  ipoPrice: number | null;
  openDate: string;
  closeDate: string;
  listingDate: string | null;
  status: IpoStatus;
  publicationStatus: PublicationStatus;
  publishedAt: string | null;
  isActive: boolean;
  description: string;
  registrarCode?: RegistrarCode;
  registrarReferenceId?: string;
  autoAllotmentCheckEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
  applicantCount?: number;
  requestCount?: number;
}

export interface AvailableIpoDto extends IpoDto {
  requestStatus: IpoRequestStatus | null;
  requestId: string | null;
  rejectionReason: string;
  canRequest: boolean;
  canReRequest: boolean;
}

export interface IpoRequestDto {
  id: string;
  userId: string;
  ipoId: string;
  status: IpoRequestStatus;
  requestedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    name: string;
    username: string;
    email: string | null;
    isActive: boolean;
  };
  reviewer?: {
    id: string;
    name: string;
    username: string;
  } | null;
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
    ipoPrice: number | null;
    openDate: string;
    closeDate: string;
    listingDate: string | null;
    status: IpoStatus;
    publicationStatus: PublicationStatus;
    isActive: boolean;
  };
  applicantCount?: number;
}

export interface AdminApplicationDto {
  id: string;
  userId: string;
  ipoId: string;
  applicantName: string;
  panMasked: string;
  upiMasked: string;
  status: ApplicationStatus;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    name: string;
    username: string;
  };
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
    ipoPrice: number | null;
    status: IpoStatus;
  };
}

export interface UserApplicationDto {
  id: string;
  userId: string;
  ipoId: string;
  applicantName: string;
  upiMasked: string;
  status: ApplicationStatus;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
    ipoPrice: number | null;
    status: IpoStatus;
  };
}

export interface NotificationDto {
  id: string;
  userId: string;
  applicationId: string | null;
  ipoRequestId: string | null;
  ipoId: string | null;
  type: NotificationType;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  adminId: string;
  admin?: {
    id: string;
    name: string;
    username: string;
  };
  action: string;
  entityType: string;
  entityId: string;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  timestamp: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface AdminDashboardData {
  stats: {
    totalUsers: number;
    activeUsers: number;
    totalActiveIpos: number;
    publishedIposCount: number;
    totalIpos: number;
    pendingRequestsCount: number;
    approvedRequestsCount: number;
    totalApplicants: number;
    appliedCount: number;
    allottedCount: number;
    notAllottedCount: number;
  };
  userBreakdown: Array<{
    userId: string;
    name: string;
    username: string;
    isActive: boolean;
    total: number;
    applied: number;
    allotted: number;
    notAllotted: number;
  }>;
  recentAuditLogs: AuditLogDto[];
}

export interface UserDashboardData {
  stats: {
    totalApplicants: number;
    appliedCount: number;
    allottedCount: number;
    notAllottedCount: number;
    pendingRequestsCount: number;
    approvedRequestsCount: number;
    publishedIposCount: number;
    unreadNotificationsCount: number;
  };
}

export interface UserAllotmentConsentDto {
  id: string;
  applicationId: string;
  userId: string;
  ipoId: string;
  applicantName: string;
  upiMasked: string;
  applicationStatus: ApplicationStatus;
  userGate: {
    status: UserConsentStatus;
    updatedAt: string | null;
    note: string;
  };
  adminGate: {
    status: AdminConsentStatus;
    consentSource: ConsentProofSource;
    verifiedAt: string | null;
    revokedAt: string | null;
  };
  isDualConsentAuthorized: boolean;
  consentVersion: number;
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
    status: IpoStatus;
    registrarCode: RegistrarCode;
    autoAllotmentCheckEnabled: boolean;
  };
  updatedAt: string;
}

export interface AdminAllotmentConsentDto {
  id: string;
  applicationId: string;
  userId: string;
  ipoId: string;
  applicantName: string;
  panMasked: string;
  upiMasked: string;
  applicationStatus: ApplicationStatus;
  userGate: {
    status: UserConsentStatus;
    updatedAt: string | null;
    note: string;
  };
  adminGate: {
    status: AdminConsentStatus;
    verifiedByAdminId: string | null;
    verifiedAt: string | null;
    consentSource: ConsentProofSource;
    proofReference: string;
    revokedAt: string | null;
    revocationReason: string;
  };
  isDualConsentAuthorized: boolean;
  consentVersion: number;
  user?: {
    id: string;
    name: string;
    username: string;
  };
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
    status: IpoStatus;
    registrarCode: RegistrarCode;
    autoAllotmentCheckEnabled: boolean;
  };
  updatedAt: string;
}

export interface RegistrarDescriptorDto {
  code: RegistrarCode;
  displayName: string;
  mechanism: 'NONE' | 'MOCK_SYNTHETIC' | 'OFFICIAL_API' | 'CSV_XLSX_IMPORT';
  supportsPanLookup: boolean;
  supportsCsvXlsxFallback: boolean;
  requiresCaptcha: boolean;
  requiresOtp: boolean;
  hasOfficialApiConfigured: boolean;
  externalNetworkCall: boolean;
  isDevelopmentOnly: boolean;
  notes: string;
}

export interface ProviderFeasibilityReportDto {
  ipoId: string;
  ipoName: string;
  ipoStatus: IpoStatus;
  registrarCode: RegistrarCode;
  registrarDisplayName: string;
  autoAllotmentCheckEnabled: boolean;
  canExecuteAutomatedPanLookup: boolean;
  supportedMechanisms: Array<'NONE' | 'MOCK_SYNTHETIC' | 'OFFICIAL_API' | 'CSV_XLSX_IMPORT'>;
  recommendedAction: string;
  fallbackMechanism: 'OFFICIAL_CSV_XLSX_IMPORT' | 'MANUAL_REVIEW';
  blockers: Array<{
    code: string;
    message: string;
  }>;
  descriptor: RegistrarDescriptorDto;
}

export interface IpoConsentReadinessDto {
  totalActiveApplications: number;
  totalApplied: number;
  decidedCount: number;
  dualConsentReady: number;
  userGatePending: number;
  adminGatePending: number;
  revokedCount: number;
}

export interface AllotmentImportBatchDto {
  id: string;
  ipoId: string;
  uploadedByAdminId: string;
  sourceRegistrar: RegistrarCode;
  fileName: string;
  fileType: 'CSV' | 'XLSX';
  fileSha256: string;
  applyMode: 'PREVIEW' | 'APPLY_EXACT_MATCHES';
  status: 'PREVIEWED' | 'APPLIED' | 'PARTIAL_REVIEW';
  summary: {
    totalRows: number;
    exactMatches: number;
    appliedCount: number;
    pendingReviewCount: number;
    unmatchedCount: number;
    ambiguousCount: number;
    notPublishedCount: number;
    skippedAlreadyDecidedCount: number;
  };
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
  };
  createdAt: string;
  updatedAt: string;
}

export type VerificationReviewState =
  | 'AUTO_APPLIED'
  | 'PENDING_REVIEW'
  | 'APPROVED_AND_APPLIED'
  | 'RETRY_SCHEDULED'
  | 'DISMISSED';

export interface AllotmentVerificationRecordDto {
  id: string;
  ipoId: string;
  applicationId: string | null;
  userId: string | null;
  batchId: string | null;
  runId: string | null;
  sourceType: 'MOCK_PROVIDER' | 'OFFICIAL_API' | 'CSV_XLSX_IMPORT';
  providerCode: RegistrarCode;
  rowNumber: number | null;
  applicantNameSnapshot: string;
  panMasked: string;
  externalReference: string;
  matchType: string;
  confidence: number;
  reportedOutcome: string;
  allottedUnits: number | null;
  previousApplicationStatus: ApplicationStatus | null;
  appliedStatus: ApplicationStatus | null;
  dualConsentAuthorized: boolean;
  reviewState: VerificationReviewState;
  retryCount: number;
  nextRetryAt: string | null;
  remarks: string;
  resolvedByAdminId: string | null;
  resolvedAt: string | null;
  ipo?: {
    id: string;
    ipoName: string;
  };
  user?: {
    id: string;
    name: string;
    username: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface AllotmentCheckRunDto {
  id: string;
  ipoId: string | null;
  triggeredByAdminId: string | null;
  trigger: 'SCHEDULER' | 'MANUAL_ADMIN';
  status: 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'SKIPPED_LOCKED';
  metrics: {
    iposEvaluated: number;
    applicationsEvaluated: number;
    executedProviderLookups: number;
    allottedUpdates: number;
    notAllottedUpdates: number;
    retainedAppliedForRetry: number;
    flaggedForAdminReview: number;
    blockedNoConsent: number;
    blockedFeasibility: number;
    skippedRetryCooldown: number;
  };
  errorSummary: string;
  startedAt: string;
  finishedAt: string;
}

export interface AllotmentSchedulerStatusDto {
  enabledByConfig: boolean;
  timerActive: boolean;
  isSweepRunning: boolean;
  intervalMs: number;
  lastRunSummary: {
    runId: string;
    trigger: 'SCHEDULER' | 'MANUAL_ADMIN';
    status: string;
    finishedAt: string;
  } | null;
}

export interface UserSummaryData {
  user: UserDto;
  summary: {
    totalApplications: number;
    appliedCount: number;
    allottedCount: number;
    notAllottedCount: number;
    iposAppliedCount: number;
  };
}
