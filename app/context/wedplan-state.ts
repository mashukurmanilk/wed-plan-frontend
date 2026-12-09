import type { Booking, Service, Transaction, User } from '../types';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface AccountData {
  services: Service[];
  bookings: Booking[];
  users: User[];
  transactions: Transaction[];
}

export interface WedPlanState {
  currentUser: User | null;
  epoch: number;
  authLoading: boolean;
  authError: string | null;
  dataLoading: boolean;
  dataError: string | null;
  account: AccountData;
  publicServices: Service[];
  servicesLoading: boolean;
  servicesError: string | null;
  catalogueRequest: number;
  toasts: ToastMessage[];
}

const emptyAccount = (): AccountData => ({ services: [], bookings: [], users: [], transactions: [] });

// Identical on the server and the first browser render. Browser storage and
// Better Auth's client cache never supply initial render state.
export const initialState: WedPlanState = {
  currentUser: null,
  epoch: 0,
  authLoading: true,
  authError: null,
  dataLoading: false,
  dataError: null,
  account: emptyAccount(),
  publicServices: [],
  servicesLoading: true,
  servicesError: null,
  catalogueRequest: 0,
  toasts: [],
};

export type Action =
  | { type: 'session/start'; epoch: number }
  | { type: 'session/resolved'; epoch: number; user: User | null; error?: string }
  | { type: 'account/loaded'; epoch: number; data: AccountData; error: string | null }
  | { type: 'user/saved'; epoch: number; user: User }
  | { type: 'service/saved'; epoch: number; service: Service }
  | { type: 'service/deleted'; epoch: number; id: string }
  | { type: 'booking/saved'; epoch: number; booking: Booking }
  | { type: 'catalogue/start'; request: number }
  | { type: 'catalogue/loaded'; request: number; services: Service[]; error?: string }
  | { type: 'toast/add'; toast: ToastMessage }
  | { type: 'toast/remove'; id: string };

function upsert<T extends { _id: string }>(items: T[], item: T): T[] {
  return items.some((entry) => entry._id === item._id)
    ? items.map((entry) => entry._id === item._id ? item : entry)
    : [item, ...items];
}

export function wedPlanReducer(state: WedPlanState, action: Action): WedPlanState {
  // Responses from an old session must never overwrite a new account.
  if ('epoch' in action && action.epoch < state.epoch) return state;
  switch (action.type) {
    case 'session/start':
      return { ...state, epoch: action.epoch, currentUser: null, authLoading: true,
        authError: null, account: emptyAccount(), dataLoading: false, dataError: null };
    case 'session/resolved':
      return { ...state, epoch: action.epoch, currentUser: action.user, authLoading: false,
        authError: action.error ?? null, account: emptyAccount(),
        dataLoading: Boolean(action.user), dataError: null };
    case 'account/loaded':
      return { ...state, account: action.data, dataLoading: false, dataError: action.error };
    case 'user/saved':
      return { ...state,
        currentUser: state.currentUser?._id === action.user._id ? action.user : state.currentUser,
        account: { ...state.account, users: upsert(state.account.users, action.user) } };
    case 'service/saved':
      return { ...state, account: { ...state.account, services: upsert(state.account.services, action.service) },
        publicServices: action.service.status === 'approved' && action.service.isActive
          ? upsert(state.publicServices, action.service)
          : state.publicServices.filter((service) => service._id !== action.service._id) };
    case 'service/deleted':
      return { ...state, account: { ...state.account,
        services: state.account.services.filter((service) => service._id !== action.id) },
        publicServices: state.publicServices.filter((service) => service._id !== action.id) };
    case 'booking/saved':
      return { ...state, account: { ...state.account, bookings: upsert(state.account.bookings, action.booking) } };
    case 'catalogue/start':
      return { ...state, catalogueRequest: action.request, servicesLoading: true, servicesError: null };
    case 'catalogue/loaded':
      if (action.request !== state.catalogueRequest) return state;
      return { ...state, publicServices: action.services, servicesLoading: false, servicesError: action.error ?? null };
    case 'toast/add':
      return { ...state, toasts: [...state.toasts, action.toast] };
    case 'toast/remove':
      return { ...state, toasts: state.toasts.filter((toast) => toast.id !== action.id) };
  }
}
