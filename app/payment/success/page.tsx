'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Clock3, ArrowRight } from 'lucide-react';
import { useWedPlan } from '../../context/WedPlanContext';

function SuccessContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('session_id');
  const { currentUser, refreshCurrentUser } = useWedPlan();
  const [verified, setVerified] = useState(false);
  const userId = currentUser?._id;

  useEffect(() => {
    if (!sessionId || !userId) return;
    let active = true;
    const poll = async () => {
      for (let attempt = 0; attempt < 10 && active; attempt += 1) {
        try {
          const user = await refreshCurrentUser();
          if (active && user?.subscriptionPlan === 'premium') {
            setVerified(true);
            return;
          }
        } catch {
          // The signed webhook can arrive just after the browser returns.
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    };
    poll();
    return () => { active = false; };
  }, [sessionId, userId, refreshCurrentUser]);

  return (
    <main className="min-h-[80vh] flex items-center justify-center p-4 bg-[#FAF7F2]">
      <section className="max-w-lg w-full bg-white rounded-3xl p-8 sm:p-10 border border-[#E8DFD3] text-center shadow-2xl">
        <div className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6 ${verified ? 'bg-emerald-100 text-emerald-600' : 'bg-amber-100 text-amber-700'}`}>
          {verified ? <CheckCircle2 className="w-10 h-10" /> : <Clock3 className="w-10 h-10" />}
        </div>
        <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-[#F9EAE1] text-[#944F38]">
          {verified ? 'Payment Verified' : 'Payment Submitted'}
        </span>
        <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#152232] mt-3">
          {verified ? 'Welcome to WedPlan Premium' : 'Stripe is confirming your payment'}
        </h1>
        <p className="text-sm text-stone-600 mt-3 leading-relaxed">
          {sessionId
            ? verified
              ? 'Your subscription and transaction are verified. Premium features are now available.'
              : 'Your checkout completed. We are waiting for our server to verify Stripe’s signed payment event before enabling Premium.'
            : 'No checkout session was provided. Start a new checkout from your vendor subscription settings.'}
        </p>
        {sessionId && <div className="my-6 p-4 rounded-2xl bg-[#FAF7F2] border border-[#E8DFD3] text-left text-xs space-y-2 font-mono text-stone-600">
          <div className="flex justify-between gap-4"><span className="text-stone-400 font-sans">Session ID:</span><span className="font-bold text-stone-800 truncate max-w-[220px]">{sessionId}</span></div>
          <div className="flex justify-between"><span className="text-stone-400 font-sans">Plan:</span><span className={`font-bold font-sans ${verified ? 'text-emerald-700' : 'text-amber-700'}`}>{verified ? 'Premium active' : 'Pending verification'}</span></div>
          <div className="flex justify-between"><span className="text-stone-400 font-sans">Status:</span><span className="text-stone-800 font-sans">{verified ? 'Verified' : 'Waiting for Stripe webhook'}</span></div>
        </div>}
        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <Link href="/dashboard/vendor?tab=services" className="px-6 py-3 rounded-full bg-[#B85D43] hover:bg-[#A45741] text-white text-xs font-bold shadow-md flex items-center justify-center gap-1.5">
            <span>Go to Vendor Dashboard</span><ArrowRight className="w-4 h-4" />
          </Link>
          <Link href="/dashboard/vendor?tab=add" className="px-6 py-3 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold">
            Publish a Service
          </Link>
        </div>
      </section>
    </main>
  );
}

export default function PaymentSuccessPage() {
  return <Suspense fallback={<div className="p-12 text-center text-stone-500">Verifying transaction...</div>}><SuccessContent /></Suspense>;
}
