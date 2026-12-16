import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AdminService } from "./adminService";
import { getAppDataMode, isMockDataMode, type AppDataMode } from "./appMode";
import { httpShopperService } from "./httpShopperService";
import type { StaffService } from "./staffService";
import type { SupportService, UserSession } from "./supportService";

const productionUnavailableAdminService: AdminService = {
  isPrototypeMode: false,
  async listDocuments() {
    return [];
  },
  async uploadDocument() {
    throw new Error("Live Knowledge API pending Milestone 10.");
  },
  async retryFailedVersion() {
    throw new Error("Live Knowledge API pending Milestone 10.");
  },
  async publishVersion() {
    throw new Error("Live Knowledge API pending Milestone 10.");
  },
  async retireVersion() {
    throw new Error("Live Knowledge API pending Milestone 10.");
  },
  async getAnalytics() {
    throw new Error("Live Reports API pending Milestone 15.");
  },
};

const productionUnavailableStaffService: StaffService = {
  isPrototypeMode: false,
  async listTickets() {
    return [];
  },
  async getTicket() {
    throw new Error("Live Staff API pending Milestone 13.");
  },
  async claimTicket() {
    throw new Error("Live Staff API pending Milestone 13.");
  },
  async sendPublicReply() {
    throw new Error("Live Staff API pending Milestone 13.");
  },
  async addInternalNote() {
    throw new Error("Live Staff API pending Milestone 13.");
  },
  async reassignTicket() {
    throw new Error("Live Staff API pending Milestone 13.");
  },
  async resolveTicket() {
    throw new Error("Live Staff API pending Milestone 13.");
  },
};

interface SupportAppContextValue {
  dataMode: AppDataMode;
  service: SupportService;
  adminService: AdminService;
  staffService: StaffService;
  session: UserSession | null;
  sessionReady: boolean;
  sessionError: string | null;
  signIn: (email: string, password: string) => Promise<UserSession>;
  signOut: () => Promise<void>;
}

const SupportAppContext = createContext<SupportAppContextValue | null>(null);

export function SupportAppProvider({
  children,
  overrideService,
  overrideAdminService,
  overrideStaffService,
}: {
  children: ReactNode;
  overrideService?: SupportService;
  overrideAdminService?: AdminService;
  overrideStaffService?: StaffService;
}) {
  const queryClient = useQueryClient();
  const [service, setService] = useState<SupportService>(
    overrideService ?? httpShopperService
  );
  const [adminService, setAdminService] = useState<AdminService>(
    overrideAdminService ?? productionUnavailableAdminService
  );
  const [staffService, setStaffService] = useState<StaffService>(
    overrideStaffService ?? productionUnavailableStaffService
  );
  const [session, setSession] = useState<UserSession | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const dataMode: AppDataMode = overrideService
    ? overrideService.isPrototypeMode
      ? "mock"
      : "live"
    : getAppDataMode();

  useEffect(() => {
    let active = true;
    let unsubscribeUnauthorized: (() => void) | undefined;

    async function init() {
      let resolvedSupport = overrideService ?? httpShopperService;
      let resolvedAdmin = overrideAdminService ?? productionUnavailableAdminService;
      let resolvedStaff = overrideStaffService ?? productionUnavailableStaffService;

      if (import.meta.env.DEV && isMockDataMode()) {
        if (!overrideService) {
          const mod = await import("./mockShopperService");
          resolvedSupport = mod.mockShopperService;
        }
        if (!overrideAdminService) {
          const adminMod = await import("./mockAdminService");
          resolvedAdmin = adminMod.mockAdminService;
        }
        if (!overrideStaffService) {
          const staffMod = await import("./mockStaffService");
          resolvedStaff = staffMod.mockStaffService;
        }
      }

      if (!active) return;
      unsubscribeUnauthorized = resolvedSupport.onUnauthorized?.(() => {
        if (!active) return;
        queryClient.clear();
        setSession(null);
      });

      setService(resolvedSupport);
      setAdminService(resolvedAdmin);
      setStaffService(resolvedStaff);
      queryClient.clear();

      try {
        const current = await resolvedSupport.getSession();
        if (!active) return;
        setSession(current);
        setSessionError(null);
      } catch (err) {
        if (!active) return;
        setSession(null);
        setSessionError(
          err instanceof Error ? err.message : "Unable to verify session."
        );
      } finally {
        if (active) {
          setSessionReady(true);
        }
      }
    }

    void init();
    return () => {
      active = false;
      unsubscribeUnauthorized?.();
    };
  }, [overrideService, overrideAdminService, overrideStaffService, queryClient]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const user = await service.signIn(email, password);
      queryClient.clear();
      setSession(user);
      setSessionError(null);
      return user;
    },
    [queryClient, service]
  );

  const signOut = useCallback(async () => {
    try {
      await service.signOut();
    } finally {
      queryClient.clear();
      setSession(null);
    }
  }, [queryClient, service]);

  return (
    <SupportAppContext.Provider
      value={{
        dataMode,
        service,
        adminService,
        staffService,
        session,
        sessionReady,
        sessionError,
        signIn,
        signOut,
      }}
    >
      {children}
    </SupportAppContext.Provider>
  );
}

export function useSupportApp(): SupportAppContextValue {
  const ctx = useContext(SupportAppContext);
  if (!ctx) {
    throw new Error("useSupportApp must be used inside SupportAppProvider");
  }
  return ctx;
}
