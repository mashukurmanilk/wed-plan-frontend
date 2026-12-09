# Application state responsibilities

The previous `app/context/WedPlanContext.tsx` combined these responsibilities:

| Responsibility | Functions / startup work |
| --- | --- |
| Restore browser data | Hydration effect and `persistUsers`, `persistServices`, `persistBookings`, `persistTransactions`, `persistCurrentUser` |
| Restore identity | `authClient.useSession`, session synchronization effect, token exchange effect, `refreshCurrentUser` |
| Load application records | Initial effect requesting services, bookings, users, and transactions, plus authenticated refresh effect |
| Authentication | `login`, `register`, `logout` |
| Edit profile | `updateProfile` |
| Manage services | `getServiceById`, `createService`, `updateService`, `deleteService`, `toggleServiceActive` |
| Admin moderation | `adminApproveService`, `adminRejectService`, `adminDeleteService`, `adminToggleUserBlock` |
| Manage bookings | `createBooking`, `cancelBooking`, `vendorUpdateBookingStatus` |
| Subscription checkout | `upgradeToPremium` |
| Notifications | `showToast`, `removeToast`, toast expiration timers |

Previously, four startup effects could write conflicting state: browser cache hydration,
public/protected API loading, auth-store synchronization, and authenticated refresh.
Several mutations fabricated local records or reported success after failed API calls.

## Replacement

`WedPlanContext.tsx` is rewritten. `wedplan-state.ts` owns deterministic initial state
and state transitions. The provider keeps the existing public action names and adds
explicit loading/error/retry values for public services and account data.

Startup runs after mount:

1. `refreshServices` fetches the public catalogue without a JWT, independently of auth.
2. `retrySession` reads the Better Auth cookie session. If present, `establishSession`
   verifies it with the backend and installs the returned token in browser memory.
3. `refreshData` runs after the verified business profile is available. Bookings are
   authenticated, users are fetched only for admins, and transactions only for vendors/admins.
4. Focus rechecks the session so expiration and changes in other tabs are recognized.

The server and first client render start with the same null user and loading state.
The navbar uses that loading state. Browser snapshots no longer decide identities,
roles, services, bookings, or transaction records; legacy cache keys are removed.

Mutations pass through `mutate`, which commits only successful server responses.
Session generations prevent responses from previous accounts from modifying current
state. Catalogue and account request numbers prevent older fetches replacing newer ones.
Logout clears private records and token after successful cookie-session sign-out.

The homepage and directory share the public catalogue. Dashboard and details views
wait for account restoration, show errors separately from empty/not-found states,
and expose retry actions. Sign-in redirects using its returned verified user rather
than an obsolete users-array closure.

## Database availability

The frontend cannot repair MongoDB network access. A backend 503 is shown as a
recoverable data-loading error, with no fabricated fallback data or unhandled promise.
Live database verification requires the Express health endpoint to report
`database: "connected"`. The Next.js `/services` HTML response alone does not verify it.
