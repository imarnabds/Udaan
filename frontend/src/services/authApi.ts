import type { UserDto } from '@/types';
import { apiRequest, ensureCsrfToken, setCsrfToken } from './api';

export interface LoginPayload {
  username: string;
  password: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface AuthResponse {
  user: UserDto;
  csrfToken: string;
  sessionExpiresAt?: string;
}

export async function loginApi(payload: LoginPayload): Promise<AuthResponse> {
  setCsrfToken(null);
  const data = await apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: payload,
    skipAuthRedirect: true,
  });
  setCsrfToken(data.csrfToken || null);
  if (!data.csrfToken) {
    await ensureCsrfToken(true);
  }
  return data;
}

export async function logoutApi(): Promise<void> {
  try {
    await apiRequest<{ loggedOut: boolean }>('/api/auth/logout', {
      method: 'POST',
      skipAuthRedirect: true,
    });
  } finally {
    setCsrfToken(null);
  }
}

export async function fetchMeApi(): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/me', {
    method: 'GET',
    skipAuthRedirect: true,
  });
}

export async function fetchSocketTokenApi(): Promise<{
  socketToken: string;
  expiresInSeconds: number;
}> {
  return apiRequest<{ socketToken: string; expiresInSeconds: number }>('/api/auth/socket-token', {
    method: 'GET',
    skipAuthRedirect: true,
  });
}

export async function changePasswordApi(
  payload: ChangePasswordPayload,
): Promise<{ user: UserDto; csrfToken?: string; message: string }> {
  await ensureCsrfToken(false);
  return apiRequest<{ user: UserDto; csrfToken?: string; message: string }>(
    '/api/auth/change-password',
    {
      method: 'POST',
      body: payload,
    },
  );
}
