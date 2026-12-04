'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useWedPlan } from '../../context/WedPlanContext';
import { api } from '../../lib/api';
import { Heart, Lock, ShieldCheck, ArrowLeft } from 'lucide-react';

function CheckoutContent() {
  const { currentUser, showToast } = useWedPlan();
  const [isProcessing, setIsProcessing] = useState(false);

  const handlePay = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser) return;
    setIsProcessing(true);
    try {
      const session = await api.createCheckoutSession();
      window.location.assign(session.url);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to start Stripe Checkout.', 'error');
      setIsProcessing(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAF7F2] py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        <Link href="/dashboard/vendor?tab=subscription" className="mb-6 inline-flex items-center gap-2 text-xs font-semibold text-stone-500 hover:text-stone-800">
          <ArrowLeft className="w-4 h-4" /> Return to Vendor Dashboard
        </Link>
        <div className="mt-6 grid grid-cols-1 md:grid-cols-12 gap-8">
          <section className="md:col-span-5 bg-gradient-to-br from-[#152232] to-[#1F334D] text-white p-8 rounded-3xl shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-8">
                <div className="w-8 h-8 rounded-full bg-[#B85D43] flex items-center justify-center"><Heart className="w-4 h-4 fill-white" /></div>
                <span className="font-serif text-xl font-bold">WedPlan Premium</span>
              </div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#C5A059]">Vendor Membership</span>
              <h1 className="font-serif text-2xl font-bold mt-1">Premium Vendor</h1>
              <p className="text-sm text-stone-300 mt-2">Unlimited service listings and a verified vendor badge.</p>
              <div className="mt-8 pt-6 border-t border-white/20 flex justify-between">
                <span className="text-sm text-stone-300">Monthly subscription</span>
                <strong>$49.00 USD</strong>
              </div>
            </div>
            <div className="pt-8 space-y-2 text-xs text-stone-300">
              <div className="flex items-center gap-2"><Lock className="w-4 h-4 text-[#C5A059]" /> Card details handled by Stripe</div>
              <div className="flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-[#C5A059]" /> Plan activation verified by webhook</div>
            </div>
          </section>
          <section className="md:col-span-7 bg-white p-8 rounded-3xl border border-[#E8DFD3] shadow-lg">
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-serif text-2xl font-bold text-[#152232]">Secure payment</h2>
              <span className="px-3 py-1 rounded-full text-[10px] font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200">Stripe Checkout</span>
            </div>
            <p className="text-sm text-stone-600 leading-relaxed">Continue to Stripe&apos;s hosted checkout to enter your payment details. WedPlan will activate Premium after Stripe confirms the payment through its signed webhook.</p>
            <form onSubmit={handlePay} className="mt-8">
              <button type="submit" disabled={isProcessing || !currentUser} className="w-full py-4 rounded-2xl bg-[#B85D43] hover:bg-[#A45741] text-white font-bold text-sm shadow-xl disabled:opacity-50">
                {isProcessing ? 'Opening Stripe Checkout…' : 'Continue to secure checkout — $49/month'}
              </button>
            </form>
            <p className="text-center text-xs text-stone-400 mt-5">You can manage or cancel your subscription from Vendor Dashboard → Subscription.</p>
          </section>
        </div>
      </div>
    </main>
  );
}

export default function CheckoutPage() {
  return <Suspense fallback={<div className="p-12 text-center text-stone-500">Loading Checkout…</div>}><CheckoutContent /></Suspense>;
}
