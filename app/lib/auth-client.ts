import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  fetchOptions: { timeout: 15000 },
  // With no override, Better Auth uses /api/auth on the current origin.
  ...(process.env.NEXT_PUBLIC_BETTER_AUTH_URL
    ? { baseURL: process.env.NEXT_PUBLIC_BETTER_AUTH_URL }
    : {}),
});

export const { signIn, signUp, signOut, useSession } = authClient;
