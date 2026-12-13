export type UserRole = 'ADMIN' | 'USER';

export type IpoStatus = 'UPCOMING' | 'OPEN' | 'CLOSED' | 'LISTED';
export type PublicationStatus = 'DRAFT' | 'PUBLISHED';
export type IpoRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type ApplicationStatus = 'APPLIED' | 'ALLOTTED' | 'NOT_ALLOTTED';

export type NotificationType =
  | 'APPLICATION_CREATED'
  | 'APPLICATION_UPDATED'
  | 'APPLICATION_STATUS_CHANGED'
  | 'APPLICATION_DELETED'
  | 'IPO_PUBLISHED'
  | 'IPO_REQUEST_CREATED'
  | 'IPO_REQUEST_APPROVED'
  | 'IPO_REQUEST_REJECTED';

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
