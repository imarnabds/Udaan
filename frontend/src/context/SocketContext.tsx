import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { fetchSocketTokenApi } from '@/services/authApi';
import type { IpoDto, IpoRequestDto, NotificationDto, UserApplicationDto } from '@/types';

export type SocketConnectionState = 'connected' | 'connecting' | 'disconnected';

interface SocketContextValue {
  status: SocketConnectionState;
}

const SocketContext = createContext<SocketContextValue>({ status: 'disconnected' });

const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL as string | undefined)?.trim() || undefined;

export function SocketProvider({ children }: { children: ReactNode }) {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SocketConnectionState>('disconnected');

  useEffect(() => {
    if (!user || user.mustChangePassword) {
      setStatus('disconnected');
      return;
    }

    setStatus('connecting');

    const socket: Socket = SOCKET_URL
      ? io(SOCKET_URL, {
          withCredentials: true,
          transports: ['websocket', 'polling'],
          auth: (cb) => {
            void fetchSocketTokenApi()
              .then((res) => cb({ token: res.socketToken }))
              .catch(() => cb({}));
          },
        })
      : io({
          withCredentials: true,
          transports: ['websocket', 'polling'],
        });

    const invalidateUserState = () => {
      void queryClient.invalidateQueries({ queryKey: ['user'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    const invalidateAdminState = () => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    socket.on('connect', () => {
      setStatus('connected');
      if (user.role === 'ADMIN') {
        invalidateAdminState();
      } else {
        invalidateUserState();
      }
    });

    socket.on('disconnect', () => {
      setStatus('disconnected');
    });

    socket.on('session:revoked', () => {
      setStatus('disconnected');
      void refreshUser();
    });

    socket.on('connect_error', () => {
      setStatus('disconnected');
    });

    socket.on('ipo:published', (_payload: { ipo: IpoDto }) => {
      invalidateUserState();
    });

    socket.on('ipo:unpublished', (_payload: { ipoId: string; ipoName: string }) => {
      invalidateUserState();
    });

    socket.on('ipo:request:created', (_req: IpoRequestDto) => {
      invalidateAdminState();
    });

    socket.on('ipo:request:updated', (_req: IpoRequestDto) => {
      invalidateUserState();
    });

    socket.on('application:created', (_app: UserApplicationDto) => {
      invalidateUserState();
    });

    socket.on('application:updated', (_app: UserApplicationDto) => {
      invalidateUserState();
    });

    socket.on('application:deleted', (_payload: { applicationId: string; ipoId: string }) => {
      invalidateUserState();
    });

    socket.on('allotment:consent:updated', () => {
      if (user.role === 'ADMIN') {
        invalidateAdminState();
      } else {
        invalidateUserState();
      }
    });

    socket.on('allotment:run:updated', () => {
      if (user.role === 'ADMIN') {
        invalidateAdminState();
      }
    });

    socket.on('notification:new', (notification: NotificationDto) => {
      if (user.role === 'ADMIN') {
        invalidateAdminState();
      } else {
        invalidateUserState();
      }
      toast.info(notification.message);
    });

    return () => {
      socket.disconnect();
      setStatus('disconnected');
    };
  }, [user, queryClient, refreshUser]);

  return <SocketContext.Provider value={{ status }}>{children}</SocketContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSocketStatus(): SocketConnectionState {
  return useContext(SocketContext).status;
}
