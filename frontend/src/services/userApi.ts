import type {
  ApplicationStatus,
  AvailableIpoDto,
  IpoDto,
  IpoRequestDto,
  IpoRequestStatus,
  NotificationDto,
  PaginatedResponse,
  PaginationMeta,
  UserAllotmentConsentDto,
  UserApplicationDto,
  UserConsentStatus,
  UserDashboardData,
} from '@/types';
import { apiRequest, buildQueryString } from './api';

export function fetchUserDashboard(ipoId?: string): Promise<UserDashboardData> {
  return apiRequest<UserDashboardData>(
    `/api/user/dashboard${buildQueryString({ ipoId })}`,
  );
}

export function fetchUserAvailableIpos(): Promise<{ ipos: AvailableIpoDto[] }> {
  return apiRequest<{ ipos: AvailableIpoDto[] }>('/api/user/available-ipos');
}

export function fetchUserRequests(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: 'ALL' | IpoRequestStatus;
}): Promise<PaginatedResponse<IpoRequestDto>> {
  return apiRequest<PaginatedResponse<IpoRequestDto>>(
    `/api/user/requests${buildQueryString(params)}`,
  );
}

export function createUserRequest(ipoId: string): Promise<{ request: IpoRequestDto }> {
  return apiRequest<{ request: IpoRequestDto }>('/api/user/requests', {
    method: 'POST',
    body: { ipoId },
  });
}

export function fetchUserIpos(): Promise<{ ipos: IpoDto[] }> {
  return apiRequest<{ ipos: IpoDto[] }>('/api/user/ipos');
}

export function fetchUserApplications(params: {
  page?: number;
  limit?: number;
  search?: string;
  ipoId?: string;
  status?: 'ALL' | ApplicationStatus;
  sortBy?: 'updatedAt' | 'createdAt' | 'applicantName' | 'status';
  sortOrder?: 'asc' | 'desc';
}): Promise<PaginatedResponse<UserApplicationDto>> {
  return apiRequest<PaginatedResponse<UserApplicationDto>>(
    `/api/user/applications${buildQueryString(params)}`,
  );
}

export function fetchUserApplicationSensitive(
  applicationId: string,
): Promise<{ id: string; upiId: string }> {
  return apiRequest<{ id: string; upiId: string }>(
    `/api/user/applications/${applicationId}/sensitive`,
  );
}

export function fetchUserNotifications(params: {
  page?: number;
  limit?: number;
  unreadOnly?: 'true' | 'false';
}): Promise<{
  items: NotificationDto[];
  unreadCount: number;
  pagination: PaginationMeta;
}> {
  return apiRequest<{
    items: NotificationDto[];
    unreadCount: number;
    pagination: PaginationMeta;
  }>(`/api/user/notifications${buildQueryString(params)}`);
}

export function markUserNotificationRead(
  notificationId: string,
): Promise<{ notification: NotificationDto }> {
  return apiRequest<{ notification: NotificationDto }>(
    `/api/user/notifications/${notificationId}/read`,
    {
      method: 'PATCH',
    },
  );
}

export function markAllUserNotificationsRead(): Promise<{ modifiedCount: number }> {
  return apiRequest<{ modifiedCount: number }>('/api/user/notifications/read-all', {
    method: 'PATCH',
  });
}

export function fetchUserAllotmentConsents(params: {
  page?: number;
  limit?: number;
  search?: string;
  ipoId?: string;
  userGateStatus?: 'ALL' | UserConsentStatus;
}): Promise<PaginatedResponse<UserAllotmentConsentDto>> {
  return apiRequest<PaginatedResponse<UserAllotmentConsentDto>>(
    `/api/user/allotment-consents${buildQueryString(params)}`,
  );
}

export function updateUserApplicationConsent(
  applicationId: string,
  payload: { status: 'GRANTED' | 'REVOKED'; note?: string },
): Promise<{ consent: UserAllotmentConsentDto }> {
  return apiRequest<{ consent: UserAllotmentConsentDto }>(
    `/api/user/allotment-consents/application/${applicationId}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
}

export function bulkUpdateUserIpoConsent(
  ipoId: string,
  payload: { status: 'GRANTED' | 'REVOKED'; note?: string },
): Promise<{ updatedCount: number; consents: UserAllotmentConsentDto[] }> {
  return apiRequest<{ updatedCount: number; consents: UserAllotmentConsentDto[] }>(
    `/api/user/allotment-consents/ipo/${ipoId}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
}
