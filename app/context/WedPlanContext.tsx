'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User, Service, Booking, Transaction, UserRole, ServiceCategory } from '../types';
import { authClient } from '../lib/auth-client';
import { api, setApiToken } from '../lib/api';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface WedPlanContextType {
  currentUser: User | null;
  users: User[];
  services: Service[];
  bookings: Booking[];
  transactions: Transaction[];
  toasts: ToastMessage[];
  isLoading: boolean;
  refreshCurrentUser: () => Promise<User | null>;
  
  // Auth
  login: (email: string, password?: string) => Promise<{ success: boolean; error?: string }>;
  register: (data: {
    name: string;
    email: string;
    password?: string;
    role: 'customer' | 'vendor';
    businessName?: string;
    image?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  updateProfile: (data: Partial<User>) => Promise<{ success: boolean; error?: string }>;

  // Services
  getServiceById: (id: string) => Service | undefined;
  createService: (data: {
    serviceName: string;
    category: ServiceCategory;
    description: string;
    price: number;
    priceUnit?: string;
    location: string;
    images: string[];
    features?: string[];
  }) => Promise<{ success: boolean; error?: string; service?: Service }>;
  updateService: (id: string, data: Partial<Service>) => Promise<{ success: boolean; error?: string }>;
  deleteService: (id: string) => Promise<{ success: boolean; error?: string }>;
  toggleServiceActive: (id: string) => Promise<{ success: boolean; error?: string }>;
  
  // Admin Service Actions
  adminApproveService: (id: string) => Promise<void>;
  adminRejectService: (id: string) => Promise<void>;
  adminDeleteService: (id: string) => Promise<void>;
  
  // Admin User Actions
  adminToggleUserBlock: (userId: string) => Promise<void>;

  // Bookings
  createBooking: (data: {
    serviceId: string;
    eventDate: string;
    eventLocation: string;
    guestCount?: number;
    message?: string;
  }) => Promise<{ success: boolean; error?: string; booking?: Booking }>;
  cancelBooking: (bookingId: string) => Promise<{ success: boolean; error?: string }>;
  vendorUpdateBookingStatus: (bookingId: string, status: 'accepted' | 'rejected') => Promise<{ success: boolean; error?: string }>;

  // Stripe & Subscriptions
  upgradeToPremium: (vendorId: string) => Promise<{ success: boolean; error?: string }>;

  // Toast
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
}

const WedPlanContext = createContext<WedPlanContextType | undefined>(undefined);

const STORAGE_KEYS = {
  USER: 'wedplan_user_session',
  USERS: 'wedplan_users_data',
  SERVICES: 'wedplan_services_data',
  BOOKINGS: 'wedplan_bookings_data',
  TRANSACTIONS: 'wedplan_transactions_data',
};

export const WedPlanProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Better Auth session hook
  const { data: sessionData, isPending: isSessionPending } = authClient.useSession();

  // 1. Hydrate session & cached data from localStorage while backend loads
  useEffect(() => {
    try {
      const storedUsers = localStorage.getItem(STORAGE_KEYS.USERS);
      const storedServices = localStorage.getItem(STORAGE_KEYS.SERVICES);
      const storedBookings = localStorage.getItem(STORAGE_KEYS.BOOKINGS);
      const storedTransactions = localStorage.getItem(STORAGE_KEYS.TRANSACTIONS);
      const storedUser = localStorage.getItem(STORAGE_KEYS.USER);

      if (storedUsers) setUsers(JSON.parse(storedUsers));
      if (storedServices) setServices(JSON.parse(storedServices));
      if (storedBookings) setBookings(JSON.parse(storedBookings));
      if (storedTransactions) setTransactions(JSON.parse(storedTransactions));

      if (storedUser) {
        const parsed = JSON.parse(storedUser);
        const allUsers: User[] = storedUsers ? JSON.parse(storedUsers) : [];
        const fresh = allUsers.find((u: User) => u._id === parsed._id) || parsed;
        setCurrentUser(fresh);
      } else {
        setCurrentUser(null);
      }
    } catch (e) {
      console.error('Error hydrating localStorage:', e);
      setCurrentUser(null);
    }
  }, []);

  // Once authenticated, refresh role-protected records from the API. In particular,
  // the admin views must use server data instead of unauthenticated local cache.
  useEffect(() => {
    if (!currentUser) return;
    if (isSessionPending) return;
    const authUser = sessionData?.user;
    const sessionToken = sessionData?.session?.token;
    if (!authUser || !sessionToken || authUser.email.toLowerCase() !== currentUser.email.toLowerCase()) return;

    let active = true;
    const refresh = async () => {
      try {
        const { user: serverUser } = await api.exchangeToken(
          authUser.email.toLowerCase(),
          authUser.id,
          sessionToken
        );
        if (!active) return;
        setUsers((previous) => {
          const next = [...previous.filter((user) => user._id !== serverUser._id), serverUser];
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(next));
          return next;
        });
        setCurrentUser(serverUser);
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(serverUser));

        const me = await api.getUserById(serverUser._id);
        if (active) {
          setCurrentUser(me);
          localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(me));
        }
      } catch (error) {
        console.warn('Current user refresh:', error);
        return;
      }
      const requests = [api.getServices(), api.getBookings(), api.getTransactions()];
      const [serviceResult, bookingResult, transactionResult] = await Promise.allSettled(requests);
      if (!active) return;
      if (serviceResult.status === 'fulfilled') persistServices(serviceResult.value);
      if (bookingResult.status === 'fulfilled') persistBookings(bookingResult.value);
      if (transactionResult.status === 'fulfilled') persistTransactions(transactionResult.value);
      if (currentUser.role === 'admin') {
        try { persistUsers(await api.getUsers()); } catch (error) { console.warn('Admin user refresh:', error); }
      }
    };
    refresh().catch((error) => console.warn('Authenticated data refresh:', error));
    return () => { active = false; };
  }, [currentUser?._id, currentUser?.email, currentUser?.role, isSessionPending, sessionData?.user?.id, sessionData?.user?.email, sessionData?.session?.token]);

  // 2. Load live data from Backend API (Express + MongoDB)
  useEffect(() => {
    let isMounted = true;

    async function loadDataFromBackend() {
      try {
        const [servicesRes, bookingsRes, usersRes, txnsRes] = await Promise.allSettled([
          api.getServices(),
          api.getBookings(),
          api.getUsers(),
          api.getTransactions(),
        ]);

        if (!isMounted) return;

        if (servicesRes.status === 'fulfilled' && Array.isArray(servicesRes.value)) {
          setServices(servicesRes.value);
          localStorage.setItem(STORAGE_KEYS.SERVICES, JSON.stringify(servicesRes.value));
        } else if (servicesRes.status === 'rejected') {
          console.error('Failed to fetch services from the API:', servicesRes.reason);
        }

        if (bookingsRes.status === 'fulfilled' && Array.isArray(bookingsRes.value) && bookingsRes.value.length > 0) {
          setBookings(bookingsRes.value);
          localStorage.setItem(STORAGE_KEYS.BOOKINGS, JSON.stringify(bookingsRes.value));
        }

        if (usersRes.status === 'fulfilled' && Array.isArray(usersRes.value) && usersRes.value.length > 0) {
          setUsers(usersRes.value);
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(usersRes.value));
        }

        if (txnsRes.status === 'fulfilled' && Array.isArray(txnsRes.value) && txnsRes.value.length > 0) {
          setTransactions(txnsRes.value);
          localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(txnsRes.value));
        }
      } catch (err) {
        console.warn('Backend API connection notice (using offline/local cache):', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadDataFromBackend();

    return () => {
      isMounted = false;
    };
  }, []);

  // Sync Better Auth Session with WedPlanContext currentUser
  useEffect(() => {
    if (sessionData?.user) {
      const existing = users.find(
        (u) => u.email.toLowerCase() === sessionData.user.email.toLowerCase()
      );
      const role = (existing?.role ||
        (sessionData.user as Record<string, unknown>).role ||
        'customer') as UserRole;

      const betterUser: User = {
        _id: existing?._id || sessionData.user.id || `usr_${Date.now()}`,
        name: sessionData.user.name || existing?.name || 'Wedding Planner',
        email: sessionData.user.email,
        image: sessionData.user.image || existing?.image,
        role,
        isBlocked:
          existing?.isBlocked ??
          ((sessionData.user as Record<string, unknown>).isBlocked as boolean) ??
          false,
        businessName:
          ((sessionData.user as Record<string, unknown>).businessName as string) ||
          existing?.businessName,
        subscriptionPlan: (existing?.subscriptionPlan ||
          ((sessionData.user as Record<string, unknown>).subscriptionPlan as string) ||
          'free') as 'free' | 'premium',
        phone:
          ((sessionData.user as Record<string, unknown>).phone as string) || existing?.phone,
        bio: ((sessionData.user as Record<string, unknown>).bio as string) || existing?.bio,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setCurrentUser(betterUser);
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(betterUser));
    } else if (!isSessionPending && !localStorage.getItem(STORAGE_KEYS.USER)) {
      setCurrentUser(null);
    }
  }, [sessionData, isSessionPending, users]);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now().toString() + Math.random().toString().slice(2, 6);
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      removeToast(id);
    }, 4500);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const persistUsers = (newUsers: User[]) => {
    setUsers(newUsers);
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(newUsers));
  };

  const persistServices = (newServices: Service[]) => {
    setServices(newServices);
    localStorage.setItem(STORAGE_KEYS.SERVICES, JSON.stringify(newServices));
  };

  const persistBookings = (newBookings: Booking[]) => {
    setBookings(newBookings);
    localStorage.setItem(STORAGE_KEYS.BOOKINGS, JSON.stringify(newBookings));
  };

  const persistTransactions = (newTransactions: Transaction[]) => {
    setTransactions(newTransactions);
    localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(newTransactions));
  };

  const persistCurrentUser = (user: User | null) => {
    setCurrentUser(user);
    if (user) {
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEYS.USER);
    }
  };

  const refreshCurrentUser = useCallback(async () => {
    if (!currentUser) return null;
    const freshUser = await api.getUserById(currentUser._id);
    setUsers((previous) => {
      const next = [...previous.filter((user) => user._id !== freshUser._id), freshUser];
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(next));
      return next;
    });
    setCurrentUser(freshUser);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(freshUser));
    return freshUser;
  }, [currentUser?._id]);

  // Auth Operations
  const login = async (email: string, password?: string) => {
    if (!password) {
      showToast('Password is required to sign in.', 'error');
      return { success: false, error: 'Password is required.' };
    }

    try {
      const res = await authClient.signIn.email({
        email,
        password,
      });

      if (res.error) {
        const msg = res.error.message || 'Invalid email or password.';
        showToast(msg, 'error');
        return { success: false, error: msg };
      }

      // Exchange Better Auth session for a backend JWT so protected routes work
      const tokenRes = await api.exchangeToken(
        email.toLowerCase(),
        res.data?.user?.id,
        res.data?.session?.token
      );
      const dbUser = tokenRes.user as User;
      persistUsers([...users.filter((u) => u._id !== dbUser._id), dbUser]);

      if (!dbUser) {
        showToast('User profile not found in database.', 'error');
        return { success: false, error: 'User profile not found.' };
      }

      if (dbUser.isBlocked) {
        await authClient.signOut();
        setApiToken(null);
        showToast('Your account is blocked. Please contact support.', 'error');
        return { success: false, error: 'Account is blocked by administrator.' };
      }

      persistCurrentUser(dbUser);
      showToast(`Welcome back, ${dbUser.name}!`, 'success');
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to sign in.';
      showToast(msg, 'error');
      return { success: false, error: msg };
    }
  };

  const register = async (data: {
    name: string;
    email: string;
    password?: string;
    role: 'customer' | 'vendor';
    businessName?: string;
    image?: string;
  }) => {
    if (!data.password || data.password.length < 6) {
      showToast('Password must be at least 6 characters.', 'error');
      return { success: false, error: 'Password must be at least 6 characters.' };
    }
    if (!/[A-Z]/.test(data.password) || !/[a-z]/.test(data.password)) {
      showToast('Password must contain at least one uppercase and one lowercase letter.', 'error');
      return { success: false, error: 'Password must contain uppercase and lowercase letters.' };
    }

    try {
      const res = await authClient.signUp.email({
        email: data.email,
        password: data.password,
        name: data.name,
        image: data.image,
        role: data.role,
        businessName: data.businessName,
      } as Parameters<typeof authClient.signUp.email>[0]);

      if (res.error) {
        const msg = res.error.message || 'Failed to create account.';
        showToast(msg, 'error');
        return { success: false, error: msg };
      }

      const authUserId = res.data?.user?.id || `usr_${Date.now()}`;
      const newUserPayload: Partial<User> = {
        _id: authUserId,
        name: data.name,
        email: data.email.toLowerCase(),
        role: data.role,
        isBlocked: false,
        businessName: data.businessName,
        image:
          data.image ||
          (data.role === 'vendor'
            ? 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=500&q=80'
            : 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=500&q=80'),
        subscriptionPlan: 'free',
      };

      const savedUser = await api.syncUser(newUserPayload);
      const updatedUsers = [...users.filter((u) => u._id !== savedUser._id), savedUser];
      persistUsers(updatedUsers);

      // Exchange for backend JWT so API calls are authenticated immediately
      try {
        await api.exchangeToken(data.email.toLowerCase(), res.data?.user?.id, res.data?.session?.token);
      } catch (tokenErr) {
        console.warn('Token exchange after register:', tokenErr);
      }

      persistCurrentUser(savedUser);
      showToast(`Account successfully created! Welcome to WedPlan, ${savedUser.name}.`, 'success');
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create account.';
      showToast(msg, 'error');
      return { success: false, error: msg };
    }
  };

  const logout = async () => {
    try {
      await authClient.signOut();
    } catch (e) {
      console.warn('Better-auth signOut notice:', e);
    }
    setApiToken(null);
    persistCurrentUser(null);
    showToast('Signed out successfully.', 'info');
  };

  const updateProfile = async (data: Partial<User>) => {
    if (!currentUser) return { success: false, error: 'Not authenticated' };

    const safeData = { ...data };
    delete safeData.role;
    delete safeData.subscriptionPlan;
    delete safeData.subscriptionExpiresAt;
    delete safeData.isBlocked;

    const updatedUser: User = {
      ...currentUser,
      ...safeData,
      updatedAt: new Date().toISOString(),
    };

    // Sync to backend API
    try {
      await api.updateProfile(currentUser._id, safeData);
    } catch (e) {
      console.warn('API updateProfile notice:', e);
    }

    const newUsers = users.map((u) => (u._id === currentUser._id ? updatedUser : u));
    persistUsers(newUsers);
    persistCurrentUser(updatedUser);
    showToast('Profile updated successfully!', 'success');
    return { success: true };
  };

  // Services Operations
  const getServiceById = (id: string) => {
    return services.find((s) => s._id === id);
  };

  const createService = async (data: {
    serviceName: string;
    category: ServiceCategory;
    description: string;
    price: number;
    priceUnit?: string;
    location: string;
    images: string[];
    features?: string[];
  }) => {
    if (!currentUser) {
      showToast('You must be signed in to add a service.', 'error');
      return { success: false, error: 'Authentication required' };
    }
    if (currentUser.role !== 'vendor') {
      showToast('Only vendors can publish wedding services.', 'error');
      return { success: false, error: 'Vendor permission required' };
    }
    if (currentUser.isBlocked) {
      showToast('Your account is blocked from creating services.', 'error');
      return { success: false, error: 'Account blocked' };
    }

    if (currentUser.subscriptionPlan === 'free') {
      const activeCount = services.filter(
        (s) => s.vendorId === currentUser._id && s.isActive
      ).length;

      if (activeCount >= 3) {
        showToast(
          'Free tier vendors can publish a maximum of 3 active services. Upgrade to Premium for unlimited listings!',
          'error'
        );
        return {
          success: false,
          error: 'Free plan limit reached (maximum 3 active services). Please upgrade to Premium.',
        };
      }
    }

    let newService: Service;

    try {
      newService = await api.createService({
        serviceName: data.serviceName,
        category: data.category,
        description: data.description,
        price: data.price,
        priceUnit: data.priceUnit || 'Starting Package',
        location: data.location,
        images: data.images.length > 0 ? data.images : [
          'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80'
        ],
        features: data.features || ['Premium Customer Consultation', 'Dedicated Service Coordinator'],
        vendorId: currentUser._id,
        vendorName: currentUser.name,
        vendorBusinessName: currentUser.businessName || currentUser.name,
        vendorAvatar: currentUser.image,
      });
    } catch (apiErr) {
      console.warn('API createService failed or offline, falling back locally:', apiErr);
      newService = {
        _id: `srv_${Date.now()}`,
        vendorId: currentUser._id,
        vendorName: currentUser.name,
        vendorBusinessName: currentUser.businessName || currentUser.name,
        vendorAvatar: currentUser.image,
        vendorRating: 5.0,
        vendorReviewCount: 1,
        serviceName: data.serviceName,
        category: data.category,
        description: data.description,
        price: data.price,
        priceUnit: data.priceUnit || 'Starting Package',
        location: data.location,
        images: data.images.length > 0 ? data.images : [
          'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80'
        ],
        features: data.features || ['Premium Customer Consultation', 'Dedicated Service Coordinator'],
        status: 'pending',
        isActive: true,
        featured: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    const updated = [newService, ...services.filter((s) => s._id !== newService._id)];
    persistServices(updated);
    showToast('Service submitted successfully! It is now pending admin approval.', 'success');
    return { success: true, service: newService };
  };

  const updateService = async (id: string, data: Partial<Service>) => {
    if (!currentUser) return { success: false, error: 'Authentication required' };

    const service = services.find((s) => s._id === id);
    if (!service) return { success: false, error: 'Service not found' };

    if (service.vendorId !== currentUser._id && currentUser.role !== 'admin') {
      showToast('You do not have permission to edit this service.', 'error');
      return { success: false, error: 'Permission denied' };
    }

    try {
      await api.updateService(id, data);
    } catch (e) {
      console.warn('API updateService notice:', e);
    }

    const updated = services.map((s) =>
      s._id === id
        ? {
            ...s,
            ...data,
            updatedAt: new Date().toISOString(),
          }
        : s
    );
    persistServices(updated);
    showToast('Service updated successfully!', 'success');
    return { success: true };
  };

  const deleteService = async (id: string) => {
    if (!currentUser) return { success: false, error: 'Authentication required' };

    const service = services.find((s) => s._id === id);
    if (!service) return { success: false, error: 'Service not found' };

    if (service.vendorId !== currentUser._id && currentUser.role !== 'admin') {
      showToast('You do not have permission to delete this service.', 'error');
      return { success: false, error: 'Permission denied' };
    }

    try {
      await api.deleteService(id);
    } catch (e) {
      console.warn('API deleteService notice:', e);
    }

    const filtered = services.filter((s) => s._id !== id);
    persistServices(filtered);
    showToast('Service removed successfully.', 'info');
    return { success: true };
  };

  const toggleServiceActive = async (id: string) => {
    if (!currentUser) return { success: false, error: 'Authentication required' };

    const service = services.find((s) => s._id === id);
    if (!service) return { success: false, error: 'Service not found' };

    if (service.vendorId !== currentUser._id && currentUser.role !== 'admin') {
      return { success: false, error: 'Permission denied' };
    }

    if (!service.isActive && currentUser.subscriptionPlan === 'free') {
      const activeCount = services.filter(
        (s) => s.vendorId === currentUser._id && s.isActive
      ).length;
      if (activeCount >= 3) {
        showToast('Cannot activate: Free plan limit is 3 active services. Upgrade to Premium!', 'error');
        return { success: false, error: 'Free plan limit reached' };
      }
    }

    try {
      await api.toggleServiceActive(id);
    } catch (e) {
      console.warn('API toggleServiceActive notice:', e);
    }

    const updated = services.map((s) =>
      s._id === id ? { ...s, isActive: !s.isActive, updatedAt: new Date().toISOString() } : s
    );
    persistServices(updated);
    showToast(`Service ${!service.isActive ? 'activated' : 'paused'}.`, 'info');
    return { success: true };
  };

  // Admin moderation
  const adminApproveService = async (id: string) => {
    if (currentUser?.role !== 'admin') return;

    try {
      await api.updateServiceStatus(id, 'approved');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not approve service.', 'error');
      return;
    }

    const updated = services.map((s) =>
      s._id === id ? { ...s, status: 'approved' as const, updatedAt: new Date().toISOString() } : s
    );
    persistServices(updated);
    showToast('Service approved and published to marketplace.', 'success');
  };

  const adminRejectService = async (id: string) => {
    if (currentUser?.role !== 'admin') return;

    try {
      await api.updateServiceStatus(id, 'rejected');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not reject service.', 'error');
      return;
    }

    const updated = services.map((s) =>
      s._id === id ? { ...s, status: 'rejected' as const, updatedAt: new Date().toISOString() } : s
    );
    persistServices(updated);
    showToast('Service marked as rejected.', 'info');
  };

  const adminDeleteService = async (id: string) => {
    if (currentUser?.role !== 'admin') return;

    try {
      await api.deleteService(id);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not delete service.', 'error');
      return;
    }

    const filtered = services.filter((s) => s._id !== id);
    persistServices(filtered);
    showToast('Inappropriate service permanently deleted by Admin.', 'info');
  };

  const adminToggleUserBlock = async (userId: string) => {
    if (currentUser?.role !== 'admin') return;
    const user = users.find((u) => u._id === userId);
    if (!user) return;

    try {
      await api.toggleUserBlock(userId);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update user access.', 'error');
      return;
    }

    const newBlocked = !user.isBlocked;
    const updated = users.map((u) =>
      u._id === userId ? { ...u, isBlocked: newBlocked, updatedAt: new Date().toISOString() } : u
    );
    persistUsers(updated);

    if (currentUser._id === userId) {
      persistCurrentUser({ ...currentUser, isBlocked: newBlocked });
    }
    showToast(`User ${user.name} has been ${newBlocked ? 'blocked' : 'unblocked'}.`, 'info');
  };

  // Bookings Operations
  const createBooking = async (data: {
    serviceId: string;
    eventDate: string;
    eventLocation: string;
    guestCount?: number;
    message?: string;
  }) => {
    if (!currentUser) {
      showToast('Please sign in to request a booking.', 'error');
      return { success: false, error: 'Authentication required' };
    }
    if (currentUser.role !== 'customer') {
      showToast('Only couples / customers can book wedding services.', 'error');
      return { success: false, error: 'Only customers can book wedding services.' };
    }
    if (currentUser.isBlocked) {
      showToast('Your account is blocked from creating bookings.', 'error');
      return { success: false, error: 'Account blocked' };
    }

    const service = services.find((s) => s._id === data.serviceId);
    if (!service) {
      showToast('Selected service was not found.', 'error');
      return { success: false, error: 'Service not found' };
    }

    if (service.vendorId === currentUser._id) {
      showToast('You cannot book your own service listing.', 'error');
      return { success: false, error: 'Vendors cannot book their own services.' };
    }

    const duplicate = bookings.find(
      (b) =>
        b.serviceId === data.serviceId &&
        b.eventDate === data.eventDate &&
        (b.status === 'pending' || b.status === 'accepted')
    );
    if (duplicate) {
      showToast(
        'An active booking already exists for this service on this date. Please choose another date.',
        'error'
      );
      return { success: false, error: 'Duplicate booking on selected date.' };
    }

    let newBooking: Booking;

    try {
      newBooking = await api.createBooking({
        serviceId: service._id,
        customerId: currentUser._id,
        customerName: currentUser.name,
        customerEmail: currentUser.email,
        customerPhone: currentUser.phone || '',
        eventDate: data.eventDate,
        eventLocation: data.eventLocation,
        guestCount: data.guestCount || 100,
        message: data.message || '',
      });
    } catch (apiErr) {
      console.warn('API createBooking fallback:', apiErr);
      newBooking = {
        _id: `bkg_${Date.now()}`,
        serviceId: service._id,
        serviceName: service.serviceName,
        serviceImage: service.images[0] || 'https://images.unsplash.com/photo-1519741497674-611481863552',
        serviceCategory: service.category,
        vendorId: service.vendorId,
        vendorName: service.vendorName,
        vendorBusinessName: service.vendorBusinessName,
        customerId: currentUser._id,
        customerName: currentUser.name,
        customerEmail: currentUser.email,
        customerPhone: currentUser.phone || '',
        eventDate: data.eventDate,
        eventLocation: data.eventLocation,
        estimatedPrice: service.price,
        guestCount: data.guestCount || 100,
        message: data.message || 'We look forward to coordinating with you!',
        status: 'pending',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    const updatedBookings = [newBooking, ...bookings.filter((b) => b._id !== newBooking._id)];
    persistBookings(updatedBookings);
    showToast('Booking request sent successfully to vendor!', 'success');
    return { success: true, booking: newBooking };
  };

  const cancelBooking = async (bookingId: string) => {
    if (!currentUser) return { success: false, error: 'Authentication required' };

    const booking = bookings.find((b) => b._id === bookingId);
    if (!booking) return { success: false, error: 'Booking not found' };

    if (booking.customerId !== currentUser._id) {
      showToast('You do not own this booking request.', 'error');
      return { success: false, error: 'Unauthorized' };
    }

    if (booking.status !== 'pending') {
      showToast(`Cannot cancel a booking that is already ${booking.status}.`, 'error');
      return { success: false, error: 'Only pending requests can be cancelled.' };
    }

    try {
      await api.cancelBooking(bookingId);
    } catch (e) {
      console.warn('API cancelBooking notice:', e);
    }

    const updated = bookings.map((b) =>
      b._id === bookingId
        ? { ...b, status: 'cancelled' as const, updatedAt: new Date().toISOString() }
        : b
    );
    persistBookings(updated);
    showToast('Booking request was cancelled.', 'info');
    return { success: true };
  };

  const vendorUpdateBookingStatus = async (
    bookingId: string,
    newStatus: 'accepted' | 'rejected'
  ) => {
    if (!currentUser) return { success: false, error: 'Authentication required' };

    const booking = bookings.find((b) => b._id === bookingId);
    if (!booking) return { success: false, error: 'Booking not found' };

    if (booking.vendorId !== currentUser._id && currentUser.role !== 'admin') {
      showToast('You are not authorized to moderate this booking.', 'error');
      return { success: false, error: 'Unauthorized' };
    }

    if (booking.status !== 'pending') {
      showToast(`This booking has already been ${booking.status}. Decision is immutable.`, 'error');
      return { success: false, error: 'Booking decision already finalized.' };
    }

    try {
      await api.updateBookingStatus(bookingId, newStatus);
    } catch (e) {
      console.warn('API updateBookingStatus notice:', e);
    }

    const updated = bookings.map((b) =>
      b._id === bookingId
        ? { ...b, status: newStatus, updatedAt: new Date().toISOString() }
        : b
    );
    persistBookings(updated);
    showToast(`Booking request ${newStatus === 'accepted' ? 'accepted 🎉' : 'rejected'}.`, 'success');
    return { success: true };
  };

  // Stripe & Subscriptions
  const upgradeToPremium = async (_vendorId: string) => {
    try {
      const session = await api.createCheckoutSession();
      window.location.assign(session.url);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to start Stripe Checkout.';
      showToast(message, 'error');
      return { success: false, error: message };
    }
  };

  return (
    <WedPlanContext.Provider
      value={{
        currentUser,
        users,
        services,
        bookings,
        transactions,
        toasts,
        isLoading,
        refreshCurrentUser,
        login,
        register,
        logout,
        updateProfile,
        getServiceById,
        createService,
        updateService,
        deleteService,
        toggleServiceActive,
        adminApproveService,
        adminRejectService,
        adminDeleteService,
        adminToggleUserBlock,
        createBooking,
        cancelBooking,
        vendorUpdateBookingStatus,
        upgradeToPremium,
        showToast,
        removeToast,
      }}
    >
      {children}
    </WedPlanContext.Provider>
  );
};

export const useWedPlan = () => {
  const context = useContext(WedPlanContext);
  if (!context) {
    throw new Error('useWedPlan must be used within a WedPlanProvider');
  }
  return context;
};
