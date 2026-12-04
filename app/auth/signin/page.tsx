'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useWedPlan } from '../../context/WedPlanContext';
import { Heart, Lock, Mail, ArrowRight } from 'lucide-react';

function SignInContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get('redirect');

  const { login, users } = useWedPlan();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const result = await login(email, password);
    setLoading(false);

    if (result.success) {
      if (redirectUrl) {
        router.push(redirectUrl);
      } else {
        const loggedUser = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
        if (loggedUser?.role === 'admin') {
          router.push('/dashboard/admin');
        } else if (loggedUser?.role === 'vendor') {
          router.push('/dashboard/vendor');
        } else {
          router.push('/dashboard/customer');
        }
      }
    } else {
      setError(result.error || 'Failed to sign in. Please verify your email and password.');
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-[#FAF7F2]">
      {/* Left Column: Bridal Luxury Visual */}
      <div className="hidden lg:relative lg:flex flex-col justify-between p-12 bg-[#152232] text-white overflow-hidden">
        <div className="absolute inset-0 z-0">
          <img
            src="https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1600&q=85"
            alt="Luxury Bridal Celebration"
            className="w-full h-full object-cover opacity-35 filter brightness-75"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#152232] via-[#152232]/50 to-transparent" />
        </div>

        <div className="relative z-10">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-[#B85D43] flex items-center justify-center text-white shadow-lg">
              <Heart className="w-5 h-5 fill-white text-white" />
            </div>
            <span className="font-serif text-3xl font-bold tracking-wide text-white">WedPlan</span>
          </Link>
        </div>

        <div className="relative z-10 max-w-lg">
          <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-[#C5A059]/20 text-[#C5A059] border border-[#C5A059]/30">
            Welcome to WedPlan
          </span>
          <h2 className="font-serif text-4xl sm:text-5xl font-bold text-white mt-4 leading-tight">
            The Digital Suite for Unforgettable Weddings
          </h2>
          <p className="mt-4 text-stone-300 text-sm leading-relaxed">
            Connect directly with verified estates, film photographers, couture bridal fashion, and
            curated florists with seamless online booking.
          </p>

          <div className="mt-8 pt-6 border-t border-white/20 flex items-center gap-6 text-xs text-stone-300">
            <span>✨ 15,000+ Happy Couples</span>
            <span>•</span>
            <span>🔒 Stripe Protected</span>
            <span>•</span>
            <span>⭐ 4.9 Rating</span>
          </div>
        </div>

        <div className="relative z-10 text-xs text-stone-400">
          © 2026 WedPlan. All rights reserved.
        </div>
      </div>

      {/* Right Column: Sign In Form */}
      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="max-w-md w-full space-y-8">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#B85D43]">
              Welcome Back
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#152232] mt-1.5">
              Sign In to Your Account
            </h1>
            <p className="text-xs text-stone-500 mt-2">
              Don&apos;t have an account yet?{' '}
              <Link href="/auth/signup" className="text-[#B85D43] font-semibold hover:underline">
                Create an account
              </Link>
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
              {error}
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-stone-700 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-3 pointer-events-none" />
                <input
                  type="email"
                  required
                  placeholder="name@wedplan.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#B85D43]/20 focus:border-[#B85D43] bg-white"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-stone-700">
                  Password
                </label>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-3 pointer-events-none" />
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#B85D43]/20 focus:border-[#B85D43] bg-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-2xl bg-[#B85D43] hover:bg-[#A45741] text-white font-bold text-sm transition-all shadow-md shadow-[#B85D43]/20 flex items-center justify-center gap-2"
            >
              <span>{loading ? 'Signing in...' : 'Sign In with Email'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-stone-500">Loading sign in...</div>}>
      <SignInContent />
    </Suspense>
  );
}
