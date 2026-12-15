import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { setCsrfToken, setUnauthorizedHandler } from '@/services/api';
import {
  changePasswordApi,
  fetchMeApi,
  loginApi,
  logoutApi,
  type ChangePasswordPayload,
  type LoginPayload,
} from '@/services/authApi';
import type { UserDto } from '@/types';

interface AuthContextValue {
  user: UserDto | null;
  isLoading: boolean;
  login: (payload: LoginPayload) => Promise<UserDto>;
  logout: () => Promise<void>;
  changePassword: (payload: ChangePasswordPayload) => Promise<UserDto>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryClient = useQueryClient();

  const clearAuth = useCallback(() => {
    setCsrfToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const refreshUser = useCallback(async () => {
    try {
      const data = await fetchMeApi();
      setUser(data.user);
    } catch {
      setCsrfToken(null);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearAuth);
    void refreshUser();
  }, [clearAuth, refreshUser]);

  const login = useCallback(
    async (payload: LoginPayload): Promise<UserDto> => {
      setCsrfToken(null);
      queryClient.clear();
      const data = await loginApi(payload);
      setUser(data.user);
      return data.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    await logoutApi();
    clearAuth();
  }, [clearAuth]);

  const changePassword = useCallback(async (payload: ChangePasswordPayload): Promise<UserDto> => {
    const data = await changePasswordApi(payload);
    setUser(data.user);
    return data.user;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        login,
        logout,
        changePassword,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
