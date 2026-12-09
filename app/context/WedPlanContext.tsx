'use client';

import React, { createContext, useCallback, useContext, useEffect, useReducer, useRef } from 'react';
import type { Booking, Service, ServiceCategory, User } from '../types';
import { authClient } from '../lib/auth-client';
import { api, ApiError, setApiToken } from '../lib/api';
import { initialState, wedPlanReducer } from './wedplan-state';
import type { AccountData, Action, ToastMessage } from './wedplan-state';

export type { ToastMessage } from './wedplan-state';

interface Result { success: boolean; error?: string }
interface AuthResult extends Result { user?: User }
interface Registration {
  name: string;
  email: string;
  password?: string;
  role: 'customer' | 'vendor';
  businessName?: string;
  image?: string;
}
interface ServiceInput {
  serviceName: string;
  category: ServiceCategory;
  description: string;
  price: number;
  priceUnit?: string;
  location: string;
  images: string[];
  features?: string[];
}
interface BookingInput {
  serviceId: string;
  eventDate: string;
  eventLocation: string;
  guestCount?: number;
  message?: string;
}

interface WedPlanContextType extends AccountData {
  currentUser: User | null;
  publicServices: Service[];
  toasts: ToastMessage[];
  isLoading: boolean;
  isAuthLoading: boolean;
  authError: string | null;
  dataError: string | null;
  servicesLoading: boolean;
  servicesError: string | null;
  refreshServices: () => Promise<void>;
  refreshData: () => Promise<void>;
  retrySession: () => Promise<void>;
  refreshCurrentUser: () => Promise<User | null>;
  login: (email: string, password?: string) => Promise<AuthResult>;
  register: (data: Registration) => Promise<AuthResult>;
  logout: () => Promise<void>;
  updateProfile: (data: Partial<User>) => Promise<Result>;
  getServiceById: (id: string) => Service | undefined;
  createService: (data: ServiceInput) => Promise<Result & { service?: Service }>;
  updateService: (id: string, data: Partial<Service>) => Promise<Result>;
  deleteService: (id: string) => Promise<Result>;
  toggleServiceActive: (id: string) => Promise<Result>;
  adminApproveService: (id: string) => Promise<void>;
  adminRejectService: (id: string) => Promise<void>;
  adminDeleteService: (id: string) => Promise<void>;
  adminToggleUserBlock: (id: string) => Promise<void>;
  createBooking: (data: BookingInput) => Promise<Result & { booking?: Booking }>;
  cancelBooking: (id: string) => Promise<Result>;
  vendorUpdateBookingStatus: (id: string, status: 'accepted' | 'rejected') => Promise<Result>;
  upgradeToPremium: (vendorId: string) => Promise<Result>;
  showToast: (message: string, type?: ToastMessage['type']) => void;
  removeToast: (id: string) => void;
}

const WedPlanContext = createContext<WedPlanContextType | undefined>(undefined);

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 503) {
    return 'The service database is unavailable. Please try again shortly.';
  }
  if (error instanceof TypeError) return 'Cannot reach the API. Please check your connection and try again.';
  return error instanceof Error ? error.message : 'The request failed. Please try again.';
}

export function WedPlanProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(wedPlanReducer, initialState);
  const epoch = useRef(0);
  const sessionIdentity = useRef<string | null | undefined>(undefined);
  const authBusy = useRef(false);
  const restoreRequest = useRef(0);
  const catalogueRequest = useRef(0);
  const accountRequest = useRef(0);
  const catalogueController = useRef<AbortController | null>(null);
  const toastTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const removeToast = useCallback((id: string) => {
    const timer = toastTimers.current.get(id);
    if (timer) clearTimeout(timer);
    toastTimers.current.delete(id);
    dispatch({ type: 'toast/remove', id });
  }, []);

  const showToast = useCallback((message: string, type: ToastMessage['type'] = 'info') => {
    const id = crypto.randomUUID();
    dispatch({ type: 'toast/add', toast: { id, message, type } });
    toastTimers.current.set(id, setTimeout(() => removeToast(id), 4500));
  }, [removeToast]);

  const refreshServices = useCallback(async () => {
    catalogueController.current?.abort();
    const controller = new AbortController();
    catalogueController.current = controller;
    const request = ++catalogueRequest.current;
    dispatch({ type: 'catalogue/start', request });
    try {
      // Public browsing never waits for Better Auth or sends an old JWT.
      const services = await api.getServices(undefined, { authenticated: false, signal: controller.signal });
      if (!controller.signal.aborted) dispatch({ type: 'catalogue/loaded', request, services });
    } catch (error) {
      if (!controller.signal.aborted) {
        dispatch({ type: 'catalogue/loaded', request, services: [], error: errorMessage(error) });
      }
    }
  }, []);

  const establishSession = useCallback(async (email: string, id: string, token: string, version: number) => {
    const result = await api.exchangeToken(email.toLowerCase(), id, token);
    if (version !== epoch.current) throw new Error('Your session changed. Please try again.');
    setApiToken(result.token);
    sessionIdentity.current = token;
    dispatch({ type: 'session/resolved', epoch: version, user: result.user });
    return result.user;
  }, []);

  const retrySession = useCallback(async () => {
    if (authBusy.current) return;
    const request = ++restoreRequest.current;
    let version = epoch.current;
    try {
      const result = await authClient.getSession();
      if (request !== restoreRequest.current || version !== epoch.current) return;
      if (result.error) throw new Error(result.error.message || 'Could not restore your session.');
      const session = result.data;
      const identity = session?.session.token ?? null;
      if (identity === sessionIdentity.current) return;
      version = ++epoch.current;
      setApiToken(null);
      dispatch({ type: 'session/start', epoch: version });
      if (!session) {
        sessionIdentity.current = null;
        dispatch({ type: 'session/resolved', epoch: version, user: null });
        return;
      }
      await establishSession(session.user.email, session.user.id, session.session.token, version);
    } catch (error) {
      if (request !== restoreRequest.current || version !== epoch.current) return;
      sessionIdentity.current = undefined;
      setApiToken(null);
      dispatch({ type: 'session/resolved', epoch: version, user: null, error: errorMessage(error) });
    }
  }, [establishSession]);

  // Browser-only work begins after hydration. No user, role, or data is read
  // from localStorage, and no auth-store snapshot participates in rendering.
  useEffect(() => {
    void refreshServices();
    void retrySession();
    const onFocus = () => { void retrySession(); };
    window.addEventListener('focus', onFocus);
    try {
      for (const key of ['wedplan_user_session', 'wedplan_users_data', 'wedplan_services_data',
        'wedplan_bookings_data', 'wedplan_transactions_data', 'wedplan_api_token']) {
        localStorage.removeItem(key);
      }
    } catch { /* Storage is optional; blocked storage must not prevent startup. */ }
    const timers = toastTimers.current;
    return () => {
      window.removeEventListener('focus', onFocus);
      epoch.current += 1;
      restoreRequest.current += 1;
      catalogueController.current?.abort();
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, [refreshServices, retrySession]);

  const refreshData = useCallback(async () => {
    const user = state.currentUser;
    if (!user) return;
    const version = epoch.current;
    const request = ++accountRequest.current;
    const [services, bookings, users, transactions] = await Promise.allSettled([
      api.getServices(),
      api.getBookings(),
      user.role === 'admin' ? api.getUsers() : Promise.resolve([user]),
      user.role === 'customer' ? Promise.resolve([]) : api.getTransactions(),
    ] as const);
    if (version !== epoch.current || request !== accountRequest.current) return;
    const errors = [services, bookings, users, transactions]
      .filter((result) => result.status === 'rejected')
      .map((result) => errorMessage(result.reason));
    dispatch({ type: 'account/loaded', epoch: version, data: {
      services: services.status === 'fulfilled' ? services.value : [],
      bookings: bookings.status === 'fulfilled' ? bookings.value : [],
      users: users.status === 'fulfilled' ? users.value : [],
      transactions: transactions.status === 'fulfilled' ? transactions.value : [],
    }, error: errors.length ? [...new Set(errors)].join(' ') : null });
  }, [state.currentUser]);

  useEffect(() => { void refreshData(); }, [refreshData]);

  const beginAuth = () => {
    const version = ++epoch.current;
    restoreRequest.current += 1;
    sessionIdentity.current = undefined;
    authBusy.current = true;
    setApiToken(null);
    dispatch({ type: 'session/start', epoch: version });
    return version;
  };

  const authFailure = (error: unknown, version: number): AuthResult => {
    const message = errorMessage(error);
    if (version === epoch.current) {
      dispatch({ type: 'session/resolved', epoch: version, user: null, error: message });
      showToast(message, 'error');
    }
    return { success: false, error: message };
  };

  const login = async (email: string, password?: string): Promise<AuthResult> => {
    if (!password) return { success: false, error: 'Password is required.' };
    if (authBusy.current) return { success: false, error: 'Another sign-in request is in progress.' };
    const version = beginAuth();
    try {
      const result = await authClient.signIn.email({ email: email.trim().toLowerCase(), password });
      if (result.error) throw new Error(result.error.message || 'Invalid email or password.');
      if (!result.data?.user || !result.data.token) throw new Error('Sign-in did not return a valid session.');
      const user = await establishSession(result.data.user.email, result.data.user.id, result.data.token, version);
      showToast(`Welcome back, ${user.name}!`, 'success');
      return { success: true, user };
    } catch (error) { return authFailure(error, version); }
    finally { authBusy.current = false; }
  };

  const register = async (data: Registration): Promise<AuthResult> => {
    if (!data.password || data.password.length < 6 || !/[A-Z]/.test(data.password) || !/[a-z]/.test(data.password)) {
      return { success: false, error: 'Use at least 6 characters with uppercase and lowercase letters.' };
    }
    if (authBusy.current) return { success: false, error: 'Another authentication request is in progress.' };
    const version = beginAuth();
    try {
      const email = data.email.trim().toLowerCase();
      const result = await authClient.signUp.email({
        email, password: data.password, name: data.name, image: data.image,
      });
      if (result.error) throw new Error(result.error.message || 'Could not create your account.');
      if (!result.data?.user) throw new Error('Registration did not return a user.');
      // Create the business profile before exchanging the auth session.
      await api.syncUser({ _id: result.data.user.id, email, name: data.name,
        role: data.role, businessName: data.businessName, image: data.image });
      if (!result.data.token) throw new Error('Account created. Verify your email and sign in to continue.');
      const user = await establishSession(email, result.data.user.id, result.data.token, version);
      showToast(`Welcome to WedPlan, ${user.name}!`, 'success');
      return { success: true, user };
    } catch (error) { return authFailure(error, version); }
    finally { authBusy.current = false; }
  };

  const logout = async () => {
    if (authBusy.current) return;
    authBusy.current = true;
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message || 'Could not sign out. Please try again.');
      const version = ++epoch.current;
      restoreRequest.current += 1;
      sessionIdentity.current = null;
      setApiToken(null);
      dispatch({ type: 'session/resolved', epoch: version, user: null });
      showToast('Signed out successfully.', 'info');
    } catch (error) { showToast(errorMessage(error), 'error'); }
    finally { authBusy.current = false; }
  };

  // Mutations only commit returned server records. A failed request never
  // fabricates IDs, changes local approval status, or reports success.
  async function mutate<T>(operation: () => Promise<T>, action: (data: T, version: number) => Action | null,
    message: string): Promise<Result & { data?: T }> {
    if (!state.currentUser || state.currentUser.isBlocked) {
      const error = state.currentUser?.isBlocked ? 'Your account is blocked.' : 'Please sign in to continue.';
      showToast(error, 'error');
      return { success: false, error };
    }
    const version = epoch.current;
    try {
      const data = await operation();
      if (version !== epoch.current) return { success: false, error: 'Your session changed. Please try again.' };
      const update = action(data, version);
      if (update) dispatch(update);
      showToast(message, 'success');
      return { success: true, data };
    } catch (error) {
      const message = errorMessage(error);
      if (version === epoch.current) showToast(message, 'error');
      return { success: false, error: message };
    }
  }

  const userId = state.currentUser?._id;
  const refreshCurrentUser = useCallback(async () => {
    if (!userId) return null;
    const version = epoch.current;
    const user = await api.getUserById(userId);
    if (version !== epoch.current) return null;
    dispatch({ type: 'user/saved', epoch: version, user });
    return user;
  }, [userId]);

  const updateProfile = (data: Partial<User>) => {
    const { name, image, businessName, phone, bio, location } = data;
    return mutate(() => api.updateProfile(state.currentUser!._id,
      { name, image, businessName, phone, bio, location }),
    (user, epoch) => ({ type: 'user/saved', user, epoch }), 'Profile updated.');
  };

  const saveService = (service: Service, epoch: number): Action => ({ type: 'service/saved', service, epoch });
  const saveBooking = (booking: Booking, epoch: number): Action => ({ type: 'booking/saved', booking, epoch });
  const deleteService = (id: string) => mutate(() => api.deleteService(id),
    (_, epoch) => ({ type: 'service/deleted', id, epoch }), 'Service removed.');
  const createService = async (data: ServiceInput) => {
    const result = await mutate(() => api.createService({ ...data, vendorId: state.currentUser!._id }),
      saveService, 'Service submitted for admin approval.');
    return { success: result.success, error: result.error, service: result.data };
  };
  const createBooking = async (data: BookingInput) => {
    const result = await mutate(() => api.createBooking({ ...data, customerId: state.currentUser!._id }),
      saveBooking, 'Booking request sent.');
    return { success: result.success, error: result.error, booking: result.data };
  };

  const services = state.currentUser ? state.account.services : state.publicServices;
  const value: WedPlanContextType = {
    ...state.account, services, publicServices: state.publicServices,
    currentUser: state.currentUser, toasts: state.toasts,
    isLoading: state.authLoading || state.dataLoading, isAuthLoading: state.authLoading,
    authError: state.authError, dataError: state.dataError,
    servicesLoading: state.servicesLoading, servicesError: state.servicesError,
    refreshServices, refreshData, retrySession, refreshCurrentUser,
    login, register, logout, updateProfile,
    getServiceById: (id) => services.find((service) => service._id === id),
    createService, deleteService, createBooking,
    updateService: (id, data) => mutate(() => api.updateService(id, data), saveService, 'Service updated.'),
    toggleServiceActive: (id) => mutate(() => api.toggleServiceActive(id), saveService, 'Service availability updated.'),
    adminApproveService: async (id) => { await mutate(() => api.updateServiceStatus(id, 'approved'), saveService, 'Service approved.'); },
    adminRejectService: async (id) => { await mutate(() => api.updateServiceStatus(id, 'rejected'), saveService, 'Service rejected.'); },
    adminDeleteService: async (id) => { await deleteService(id); },
    adminToggleUserBlock: async (id) => { await mutate(() => api.toggleUserBlock(id),
      (user, epoch) => ({ type: 'user/saved', user, epoch }), 'User access updated.'); },
    cancelBooking: (id) => mutate(() => api.cancelBooking(id), saveBooking, 'Booking cancelled.'),
    vendorUpdateBookingStatus: (id, status) => mutate(() => api.updateBookingStatus(id, status), saveBooking, `Booking ${status}.`),
    upgradeToPremium: async (vendorId) => {
      if (state.currentUser?._id !== vendorId) return { success: false, error: 'Please sign in as this vendor.' };
      const result = await mutate(() => api.createCheckoutSession(), () => null, 'Opening checkout.');
      if (result.data) window.location.assign(result.data.url);
      return { success: result.success, error: result.error };
    },
    showToast, removeToast,
  };

  return <WedPlanContext.Provider value={value}>{children}</WedPlanContext.Provider>;
}

export function useWedPlan() {
  const context = useContext(WedPlanContext);
  if (!context) throw new Error('useWedPlan must be used within a WedPlanProvider');
  return context;
}
