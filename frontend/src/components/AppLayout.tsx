import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Briefcase,
  Check,
  ClipboardCheck,
  ClipboardList,
  FileText,
  History,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Settings,
  ShieldCheck,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Link, NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { toast } from 'sonner';
import { ThemeToggle } from '@/components/ThemeToggle';
import { UdaanEmblem } from '@/components/UdaanLogo';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAuth } from '@/context/AuthContext';
import { useSocketStatus } from '@/context/SocketContext';
import { getPageVariants, SIDEBAR_SPRING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import {
  fetchUserNotifications,
  markAllUserNotificationsRead,
  markUserNotificationRead,
} from '@/services/userApi';
import { formatDateTime } from '@/utils/format';

interface NavItem {
  label: string;
  to: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const ADMIN_NAV: NavItem[] = [
  { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'User Management', to: '/admin/users', icon: Users },
  { label: 'IPO Management', to: '/admin/ipos', icon: Briefcase },
  { label: 'IPO Requests', to: '/admin/requests', icon: Inbox },
  { label: 'Applicant Management', to: '/admin/applications', icon: FileText },
  { label: 'Allotment Verification', to: '/admin/allotment', icon: ShieldCheck },
  { label: 'Activity Logs', to: '/admin/audit-logs', icon: History },
  { label: 'Settings', to: '/admin/settings', icon: Settings },
];

const USER_NAV: NavItem[] = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, end: true },
  { label: 'Available IPOs', to: '/available-ipos', icon: Briefcase },
  { label: 'My IPO Requests', to: '/my-requests', icon: ClipboardList },
  { label: 'My Applications', to: '/my-applications', icon: ClipboardCheck },
  { label: 'Notifications', to: '/notifications', icon: Bell },
  { label: 'Profile', to: '/profile', icon: UserIcon },
];

const COLLAPSED_WIDTH = 0;
const EXPANDED_WIDTH = 268;
const COLLAPSE_DELAY_MS = 250;
const WORKSPACE_EASE = [0.4, 0, 0.2, 1] as const;

type ViewportMode = 'mobile' | 'tablet' | 'desktop-hover' | 'desktop-touch';

function detectViewportMode(): ViewportMode {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return 'desktop-hover';
  }
  if (window.matchMedia('(max-width: 767px)').matches) {
    return 'mobile';
  }
  const hasHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (window.matchMedia('(min-width: 1024px)').matches) {
    return hasHover ? 'desktop-hover' : 'desktop-touch';
  }
  return 'tablet';
}

export function AppLayout({ children }: { children?: ReactNode }) {
  const { user, logout } = useAuth();
  const socketStatus = useSocketStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const outlet = useOutlet();
  const queryClient = useQueryClient();
  const prefersReduced = useReducedMotion();

  const [viewportMode, setViewportMode] = useState<ViewportMode>(detectViewportMode);
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [tabletExpanded, setTabletExpanded] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const sidebarRef = useRef<HTMLElement | null>(null);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);
  const hoverOpenedAtRef = useRef(0);
  const suppressHoverRef = useRef(false);

  const isMobile = viewportMode === 'mobile';
  const isDesktopHover = viewportMode === 'desktop-hover';
  const isTapExpandRail = viewportMode === 'tablet' || viewportMode === 'desktop-touch';
  const isSidebarExpanded = isDesktopHover
    ? hoverExpanded || pinnedOpen
    : isTapExpandRail
      ? tabletExpanded
      : false;
  const isAnyNavOpen = isMobile ? mobileNavOpen : isSidebarExpanded;

  const isAdmin = user?.role === 'ADMIN';
  const navItems = isAdmin ? ADMIN_NAV : USER_NAV;

  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const queries = [
      window.matchMedia('(max-width: 767px)'),
      window.matchMedia('(min-width: 1024px)'),
      window.matchMedia('(hover: hover) and (pointer: fine)'),
    ];
    const handleViewportChange = () => {
      const nextMode = detectViewportMode();
      setViewportMode(nextMode);
      if (nextMode === 'mobile') {
        setHoverExpanded(false);
        setPinnedOpen(false);
        setTabletExpanded(false);
      } else {
        setMobileNavOpen(false);
      }
    };

    queries.forEach((mq) => mq.addEventListener('change', handleViewportChange));
    return () => {
      queries.forEach((mq) => mq.removeEventListener('change', handleViewportChange));
    };
  }, []);

  // Keep completely collapsed sidebar non-focusable and non-interactive for assistive tech
  useEffect(() => {
    if (sidebarRef.current) {
      sidebarRef.current.inert = !isSidebarExpanded;
    }
  }, [isSidebarExpanded]);

  useEffect(() => {
    return () => {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current);
      }
    };
  }, []);

  // Automatically close mobile drawer on route change
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  // Escape key & scroll lock for mobile drawer
  useEffect(() => {
    if (!mobileNavOpen) {
      document.body.style.overflow = '';
      return undefined;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileNavOpen]);

  const cancelCollapseTimer = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  // Track pointer position while desktop hover-expanded so fast edge-brush exits never stall open
  useEffect(() => {
    if (!isDesktopHover || !hoverExpanded) return undefined;

    const scheduleCollapseIfOutside = (clientX: number, clientY: number) => {
      const rect = toggleBtnRef.current?.getBoundingClientRect();
      const inToggle = rect
        ? clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        : false;
      const inSidebarBand = clientX >= 0 && clientX <= EXPANDED_WIDTH;

      if (inToggle || inSidebarBand) {
        pointerInsideRef.current = true;
        cancelCollapseTimer();
        return;
      }

      pointerInsideRef.current = false;
      suppressHoverRef.current = false;
      if (collapseTimerRef.current === null) {
        collapseTimerRef.current = window.setTimeout(() => {
          collapseTimerRef.current = null;
          if (!pointerInsideRef.current) {
            setHoverExpanded(false);
          }
        }, COLLAPSE_DELAY_MS);
      }
    };

    const onWindowPointerMove = (e: globalThis.PointerEvent) => {
      scheduleCollapseIfOutside(e.clientX, e.clientY);
    };

    const onDocumentMouseLeave = () => {
      pointerInsideRef.current = false;
      suppressHoverRef.current = false;
      if (collapseTimerRef.current === null) {
        collapseTimerRef.current = window.setTimeout(() => {
          collapseTimerRef.current = null;
          if (!pointerInsideRef.current) {
            setHoverExpanded(false);
          }
        }, COLLAPSE_DELAY_MS);
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    document.addEventListener('mouseleave', onDocumentMouseLeave);
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      document.removeEventListener('mouseleave', onDocumentMouseLeave);
    };
  }, [cancelCollapseTimer, hoverExpanded, isDesktopHover]);

  const isNodeInsideNavTrigger = useCallback((node: Node | null) => {
    return Boolean(
      node && (sidebarRef.current?.contains(node) || toggleBtnRef.current?.contains(node)),
    );
  }, []);

  const handlePointerEnterSidebar = useCallback(() => {
    pointerInsideRef.current = true;
    cancelCollapseTimer();
    if (!isDesktopHover || suppressHoverRef.current) return;
    if (!hoverExpanded && !pinnedOpen) {
      hoverOpenedAtRef.current = Date.now();
      setHoverExpanded(true);
    }
  }, [cancelCollapseTimer, hoverExpanded, isDesktopHover, pinnedOpen]);

  const handlePointerLeaveSidebar = useCallback(
    (e?: PointerEvent<HTMLElement> | MouseEvent<HTMLElement>) => {
      const related = e?.relatedTarget as Node | null;
      if (isNodeInsideNavTrigger(related)) {
        return;
      }
      pointerInsideRef.current = false;
      suppressHoverRef.current = false;
      if (!isDesktopHover) return;
      cancelCollapseTimer();
      collapseTimerRef.current = window.setTimeout(() => {
        collapseTimerRef.current = null;
        if (!pointerInsideRef.current) {
          setHoverExpanded(false);
        }
      }, COLLAPSE_DELAY_MS);
    },
    [cancelCollapseTimer, isDesktopHover, isNodeInsideNavTrigger],
  );

  const handleSidebarFocusCapture = useCallback(
    (e: FocusEvent<HTMLElement>) => {
      if (!isDesktopHover) return;
      if (e.target.matches(':focus-visible')) {
        cancelCollapseTimer();
        setHoverExpanded(true);
      }
    },
    [cancelCollapseTimer, isDesktopHover],
  );

  const handleSidebarBlurCapture = useCallback(
    (e: FocusEvent<HTMLElement>) => {
      if (!isDesktopHover) return;
      const nextFocused = e.relatedTarget as Node | null;
      if (isNodeInsideNavTrigger(nextFocused)) {
        return;
      }
      if (!pointerInsideRef.current) {
        cancelCollapseTimer();
        collapseTimerRef.current = window.setTimeout(() => {
          collapseTimerRef.current = null;
          if (!pointerInsideRef.current) {
            setHoverExpanded(false);
          }
        }, COLLAPSE_DELAY_MS);
      }
    },
    [cancelCollapseTimer, isDesktopHover, isNodeInsideNavTrigger],
  );

  const handleBirdToggleClick = useCallback(() => {
    if (isMobile) {
      setMobileNavOpen((prev) => !prev);
      return;
    }
    if (isTapExpandRail) {
      setTabletExpanded((prev) => !prev);
      return;
    }
    cancelCollapseTimer();
    const shouldPinOpen =
      !isSidebarExpanded || (!pinnedOpen && Date.now() - hoverOpenedAtRef.current < 320);

    if (shouldPinOpen) {
      suppressHoverRef.current = false;
      setPinnedOpen(true);
      setHoverExpanded(true);
      return;
    }

    setPinnedOpen(false);
    setHoverExpanded(false);
    pointerInsideRef.current = false;
    suppressHoverRef.current = true;
  }, [cancelCollapseTimer, isMobile, isSidebarExpanded, isTapExpandRail, pinnedOpen]);

  const { data: notificationsData } = useQuery({
    queryKey: ['notifications', 'header', user?.id],
    queryFn: () => fetchUserNotifications({ page: 1, limit: 6 }),
    enabled: Boolean(user && !user.mustChangePassword),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markUserNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['user', 'notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['user', 'dashboard'] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: markAllUserNotificationsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['user', 'notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['user', 'dashboard'] });
      toast.success('All notifications marked as read');
    },
  });

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
    toast.success('Signed out cleanly');
  };

  const unreadCount = notificationsData?.unreadCount ?? 0;
  const pageVariants = getPageVariants(prefersReduced);

  const renderSidebarContent = (isMobileDrawer: boolean) => {
    const indicatorId = isMobileDrawer ? 'sidebar-active-mobile' : 'sidebar-active-desktop';

    return (
      <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
        {/* Top Udaan Brand Header (aligns next to the stationary top-left bird emblem button) */}
        <div className="flex h-16 shrink-0 items-center border-b border-sidebar-border pl-[68px] pr-3">
          <Link
            to={isAdmin ? '/admin' : '/dashboard'}
            aria-label="Udaan Investor Workspace Home"
            onClick={() => isMobileDrawer && setMobileNavOpen(false)}
            className="flex min-w-0 items-center rounded-md py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            <div className="min-w-0 overflow-hidden whitespace-nowrap leading-none">
              <div className="text-[15px] font-semibold tracking-tight text-sidebar-foreground">
                Udaan
              </div>
              <div className="mt-0.5 text-[11px] font-medium tracking-wide text-gold">
                Investor Workspace
              </div>
            </div>
          </Link>
        </div>

        {/* Navigation Links */}
        <nav
          aria-label="Primary Navigation"
          className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                aria-label={item.label}
                onClick={() => isMobileDrawer && setMobileNavOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'group relative flex items-center rounded-md py-2.5 pl-[18px] pr-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold',
                    isActive
                      ? 'text-sidebar-foreground'
                      : 'text-sidebar-muted hover:bg-sidebar-hover/85 hover:text-sidebar-foreground',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? (
                      <motion.span
                        layoutId={prefersReduced ? undefined : indicatorId}
                        transition={prefersReduced ? { duration: 0 } : SIDEBAR_SPRING}
                        className="absolute inset-0 rounded-md border border-[var(--accent-gold-border)] bg-[var(--sidebar-active-bg)]"
                      >
                        <span className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r-full bg-gold" />
                      </motion.span>
                    ) : null}

                    {/* Accessible label always retained for keyboard & screen readers */}
                    <span className="sr-only">{item.label}</span>

                    <span className="relative z-10 flex min-w-0 flex-1 items-center gap-3">
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0 transition-colors duration-150',
                          isActive
                            ? 'text-gold'
                            : 'text-sidebar-muted group-hover:text-sidebar-foreground',
                        )}
                      />
                      <span aria-hidden="true" className="truncate whitespace-nowrap">
                        {item.label}
                      </span>
                    </span>

                    {item.to === '/notifications' && unreadCount > 0 ? (
                      <span className="relative z-10 ml-2 shrink-0 rounded-full bg-gold px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#0D1512]">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    ) : null}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom User Profile & Logout Section */}
        <div className="shrink-0 space-y-2 border-t border-sidebar-border px-2.5 py-3">
          <div className="flex items-center gap-2.5 overflow-hidden rounded-md bg-sidebar-hover/65 py-2 pl-[12px] pr-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-xs font-semibold text-gold">
              {user?.name?.charAt(0).toUpperCase() ?? 'U'}
            </span>
            <div className="min-w-0 flex-1 whitespace-nowrap">
              <div className="truncate text-xs font-semibold text-sidebar-foreground">
                {user?.name}
              </div>
              <div className="truncate text-[11px] text-sidebar-muted">
                @{user?.username} &middot; {isAdmin ? 'Administrator' : 'Investor'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Logout"
            className="flex w-full items-center gap-3 rounded-md py-2 pl-[18px] pr-3 text-sm font-medium text-sidebar-muted transition-colors duration-150 hover:bg-sidebar-hover hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-background text-foreground">
      {/* Stationary Fixed Top-Left Udaan Bird-Checkmark Logo Button (Desktop, Tablet & Mobile) */}
      <motion.button
        ref={toggleBtnRef}
        type="button"
        data-testid="udaan-sidebar-toggle"
        aria-label={isAnyNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={isAnyNavOpen}
        aria-controls={isMobile ? 'udaan-mobile-drawer' : 'udaan-desktop-sidebar'}
        title={
          isMobile
            ? isAnyNavOpen
              ? 'Close navigation menu'
              : 'Open navigation menu'
            : pinnedOpen
              ? 'Click to close navigation menu'
              : isAnyNavOpen
                ? 'Click to close navigation menu'
                : 'Hover or click to open menu'
        }
        onClick={handleBirdToggleClick}
        onPointerEnter={handlePointerEnterSidebar}
        onMouseEnter={handlePointerEnterSidebar}
        onPointerLeave={handlePointerLeaveSidebar}
        onMouseLeave={handlePointerLeaveSidebar}
        whileTap={prefersReduced ? undefined : { scale: 0.94 }}
        className={cn(
          'fixed left-4 top-3 z-50 inline-flex h-10 w-10 items-center justify-center rounded-md border shadow-sm transition-colors duration-180 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold',
          isAnyNavOpen
            ? 'border-gold bg-forest-secondary shadow-[0_0_0_1px_var(--accent-gold-border)]'
            : 'border-[var(--accent-gold-border)] bg-forest hover:border-gold hover:bg-forest-secondary',
        )}
      >
        <motion.span
          animate={
            prefersReduced
              ? undefined
              : { rotate: isAnyNavOpen ? -6 : 0, scale: isAnyNavOpen ? 0.96 : 1 }
          }
          transition={{ duration: 0.18, ease: WORKSPACE_EASE }}
          className="flex items-center justify-center"
        >
          <UdaanEmblem onDark className="h-5 w-5" />
        </motion.span>
      </motion.button>

      {/* Desktop Left-Edge Activation Zone (16px trigger strip when sidebar is closed) */}
      {isDesktopHover && !isSidebarExpanded ? (
        <div
          data-testid="sidebar-activation-zone"
          aria-hidden="true"
          onPointerEnter={handlePointerEnterSidebar}
          onMouseEnter={handlePointerEnterSidebar}
          className="fixed inset-y-0 left-0 z-40 hidden w-4 md:block"
        />
      ) : null}

      {/* Desktop / Tablet Persistent Flex Sidebar (0px Hidden Until Activated, Non-Overlay Resize) */}
      <motion.aside
        id="udaan-desktop-sidebar"
        ref={sidebarRef}
        aria-label="Sidebar Container"
        aria-hidden={!isSidebarExpanded}
        data-expanded={isSidebarExpanded ? 'true' : 'false'}
        initial={false}
        animate={{ width: isSidebarExpanded ? EXPANDED_WIDTH : COLLAPSED_WIDTH }}
        transition={
          prefersReduced
            ? { duration: 0 }
            : {
                duration: isSidebarExpanded ? 0.28 : 0.25,
                ease: WORKSPACE_EASE,
              }
        }
        onPointerEnter={handlePointerEnterSidebar}
        onMouseEnter={handlePointerEnterSidebar}
        onPointerLeave={handlePointerLeaveSidebar}
        onMouseLeave={handlePointerLeaveSidebar}
        onFocusCapture={handleSidebarFocusCapture}
        onBlurCapture={handleSidebarBlurCapture}
        className={cn(
          'sticky top-0 z-30 hidden h-screen shrink-0 overflow-hidden bg-sidebar md:block',
          isSidebarExpanded
            ? 'border-r border-sidebar-border shadow-sm'
            : 'pointer-events-none border-r-0',
        )}
      >
        <motion.div
          initial={false}
          animate={{ opacity: isSidebarExpanded ? 1 : 0 }}
          transition={{
            duration: prefersReduced ? 0 : isSidebarExpanded ? 0.22 : 0.14,
            ease: WORKSPACE_EASE,
          }}
          className="h-full w-[268px]"
        >
          {renderSidebarContent(false)}
        </motion.div>
      </motion.aside>

      {/* Main Content Flex Column — Automatically Resizes With Sidebar */}
      <div className="flex min-w-0 flex-1 flex-col transition-[width] duration-280 ease-in-out">
        {/* Sticky Header Bar */}
        <header
          className={cn(
            'sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-border bg-surface/95 pr-4 backdrop-blur-sm transition-[padding] duration-280 ease-in-out sm:pr-6 md:z-20',
            isSidebarExpanded && !isMobile ? 'pl-4 sm:pl-6' : 'pl-[68px]',
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            {!isSidebarExpanded || isMobile ? (
              <div className="hidden items-center gap-2 sm:flex">
                <span className="text-sm font-semibold tracking-tight text-foreground">Udaan</span>
                <span className="text-xs text-border-strong">&middot;</span>
                <span className="text-xs font-medium text-gold">Investor Workspace</span>
                <span className="hidden text-xs text-border-strong xl:inline">/</span>
                <span className="hidden text-xs font-medium text-muted-foreground xl:inline">
                  {isAdmin ? 'Administrator Desk' : 'Portfolio Desk'}
                </span>
              </div>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <span className="text-xs font-medium text-muted-foreground">
                  {isAdmin ? 'Administrator Desk' : 'Portfolio Desk'}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {/* Real-time status capsule */}
            <div
              className="flex items-center gap-1.5 rounded-md border border-border bg-subtle/60 px-2.5 py-1.5 text-xs font-medium text-muted-foreground"
              title="Real-time synchronization status"
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full transition-colors duration-200',
                  socketStatus === 'connected'
                    ? 'bg-[var(--status-success)]'
                    : socketStatus === 'connecting'
                      ? 'bg-[var(--status-warning)]'
                      : 'bg-muted-foreground',
                )}
              />
              <span className="hidden sm:inline">
                {socketStatus === 'connected'
                  ? 'Live Sync'
                  : socketStatus === 'connecting'
                    ? 'Connecting'
                    : 'Offline'}
              </span>
            </div>

            {/* Light / Dark Theme Toggle */}
            <ThemeToggle />

            {/* Notifications Popover */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="relative"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4 text-foreground" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-semibold tabular-nums text-[#0D1512]">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  ) : null}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80">
                <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-foreground">Notifications</span>
                  {unreadCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => markAllReadMutation.mutate()}
                      className="text-xs font-medium text-gold transition-colors hover:underline"
                    >
                      Mark all read
                    </button>
                  ) : null}
                </div>
                <div className="max-h-72 divide-y divide-border overflow-y-auto">
                  {!notificationsData || notificationsData.items.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                      No notifications yet.
                    </div>
                  ) : (
                    notificationsData.items.map((n) => (
                      <div
                        key={n.id}
                        className={cn(
                          'flex items-start justify-between gap-2 px-3.5 py-2.5 text-xs transition-colors',
                          !n.isRead && 'bg-[var(--accent-gold-soft)]',
                        )}
                      >
                        <div className="min-w-0">
                          <p className="text-foreground">{n.message}</p>
                          <span className="mt-1 block text-[11px] text-muted-foreground tabular-nums">
                            {formatDateTime(n.createdAt)}
                          </span>
                        </div>
                        {!n.isRead ? (
                          <button
                            type="button"
                            title="Mark as read"
                            onClick={() => markReadMutation.mutate(n.id)}
                            className="shrink-0 rounded p-1 text-gold transition-colors hover:bg-subtle"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
                <div className="border-t border-border bg-subtle/40 px-3 py-2 text-center">
                  <Link
                    to={isAdmin ? '/admin/requests' : '/notifications'}
                    className="text-xs font-medium text-gold hover:underline"
                  >
                    {isAdmin ? 'View IPO requests' : 'View all notifications'}
                  </Link>
                </div>
              </PopoverContent>
            </Popover>

            {/* Account Dropdown Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="gap-2 pl-2 pr-3">
                  <span className="flex h-5 w-5 items-center justify-center rounded bg-forest text-[11px] font-semibold text-[#F5F1E8] dark:bg-gold dark:text-[#0D1512]">
                    {user?.name?.charAt(0).toUpperCase() ?? 'U'}
                  </span>
                  <span className="hidden text-xs font-medium text-foreground sm:inline">
                    {user?.name}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-3 py-2">
                  <div className="text-xs font-semibold text-foreground">{user?.name}</div>
                  <div className="text-xs text-muted-foreground">
                    @{user?.username} &middot; {user?.role}
                  </div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => navigate(isAdmin ? '/admin/settings' : '/profile')}
                >
                  <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{isAdmin ? 'Settings & Password' : 'Profile & Password'}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="text-[var(--status-danger-fg)] focus:bg-[var(--status-danger-bg)]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Logout</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Main Workspace With Synchronized Route Transitions */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-[1440px]">
            {children ? (
              children
            ) : (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={location.pathname}
                  variants={pageVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="w-full"
                >
                  {outlet}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Slide-Out Drawer (Instant mount/unmount under reduced motion) */}
      {prefersReduced ? (
        isMobile && mobileNavOpen ? (
          <div
            id="udaan-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Udaan navigation drawer"
            className="fixed inset-0 z-40 flex md:hidden"
          >
            <div
              data-testid="mobile-drawer-backdrop"
              className="fixed inset-0 bg-[var(--overlay-backdrop)] backdrop-blur-[2px]"
              onClick={() => setMobileNavOpen(false)}
            />
            <div
              data-testid="mobile-drawer-panel"
              className="relative z-10 h-full w-72 max-w-[82vw] border-r border-sidebar-border shadow-elevated"
            >
              {renderSidebarContent(true)}
            </div>
          </div>
        ) : null
      ) : (
        <AnimatePresence>
          {isMobile && mobileNavOpen ? (
            <motion.div
              key="mobile-drawer"
              id="udaan-mobile-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Udaan navigation drawer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: WORKSPACE_EASE }}
              className="fixed inset-0 z-40 flex md:hidden"
            >
              <div
                data-testid="mobile-drawer-backdrop"
                className="fixed inset-0 bg-[var(--overlay-backdrop)] backdrop-blur-[2px]"
                onClick={() => setMobileNavOpen(false)}
              />
              <motion.div
                data-testid="mobile-drawer-panel"
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ duration: 0.28, ease: WORKSPACE_EASE }}
                className="relative z-10 h-full w-72 max-w-[82vw] border-r border-sidebar-border shadow-elevated"
              >
                {renderSidebarContent(true)}
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      )}
    </div>
  );
}
