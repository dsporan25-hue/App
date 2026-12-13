import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandLogo } from '../components/AppShell';
import { updateUserProfile } from '../services/firestoreService';

export const SplashScreen: React.FC = () => {
  return (
    <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center">
      <BrandLogo size="lg" />
      <h1 className="mt-5 font-display text-2xl font-bold text-slate-900 tracking-tight">
        Milk Khata
      </h1>
      <p className="mt-1.5 text-sm text-slate-500">
        Dairy Accounting &amp; Group Ledger · Poran Studio
      </p>
      <div className="mt-6 w-8 h-8 border-2 border-emerald-900 border-t-transparent rounded-full animate-spin" />
    </div>
  );
};

export const LoginScreen: React.FC = () => {
  const { signInWithGoogle } = useApp();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLogin = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto w-full grid grid-cols-1 lg:grid-cols-2 bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {/* Left Brand Panel */}
        <div className="bg-emerald-900 text-white p-8 lg:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <BrandLogo size="md" />
              <span className="font-display text-xl font-bold tracking-tight">Milk Khata</span>
            </div>
            <h1 className="mt-8 font-display text-3xl font-bold leading-tight text-balance">
              Dairy accounting built for real groups and daily ledgers.
            </h1>
            <p className="mt-4 text-sm text-emerald-100 leading-relaxed">
              Manage independent dairy groups, Bengali and English customer ledgers, instant milk sales, partial payments, and offline entries with automatic sync.
            </p>
          </div>

          <div className="mt-10 pt-6 border-t border-emerald-800 space-y-2 text-xs text-emerald-100">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>PIN-protected group access &amp; atomic random Transaction IDs</span>
            </div>
            <p className="text-emerald-200/80">Poran Studio · BDT (৳) · Asia/Dhaka</p>
          </div>
        </div>

        {/* Right Sign-In Panel */}
        <div className="p-8 lg:p-10 flex flex-col justify-center">
          <h2 className="font-display text-2xl font-bold text-slate-900">Sign in to your khata</h2>
          <p className="mt-2 text-sm text-slate-600">
            Use your Google account for secure authentication and real-time synchronization across Android and web.
          </p>

          {errorMsg && (
            <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleLogin()}
            className="mt-6 w-full min-h-[48px] px-5 py-3 bg-emerald-900 text-white font-medium text-sm rounded-xl hover:bg-emerald-800 transition-colors flex items-center justify-center gap-3 disabled:opacity-60"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#ffffff"
                d="M21.35 11.1H12v2.92h5.35c-.23 1.48-1.72 4.35-5.35 4.35-3.22 0-5.85-2.67-5.85-5.97s2.63-5.97 5.85-5.97c1.83 0 3.06.78 3.76 1.45l2.56-2.46C16.69 3.9 14.56 3 12 3 7.03 3 3 7.03 3 12s4.03 9 9 9c5.19 0 8.63-3.65 8.63-8.79 0-.59-.06-1.04-.13-1.11z"
              />
            </svg>
            <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <div className="mt-8 pt-6 border-t border-slate-100 space-y-2 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>No separate app password required</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Supports Bengali (বাংলা) &amp; English customer records</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ProfileSetupScreen: React.FC = () => {
  const {
    firebaseUser,
    publicProfile,
    privateProfile,
    refreshUserProfile,
    setNeedsProfileSetup,
    navigate,
    showToast,
  } = useApp();

  const [displayName, setDisplayName] = useState(
    publicProfile?.displayName || firebaseUser?.displayName || ''
  );
  const [phoneNumber, setPhoneNumber] = useState(privateProfile?.phoneNumber || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (!displayName.trim()) {
      setError('Full name is mandatory.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await updateUserProfile(
        firebaseUser.uid,
        displayName,
        phoneNumber,
        firebaseUser.email || privateProfile?.email || ''
      );
      await refreshUserProfile();
      setNeedsProfileSetup(false);
      showToast('success', 'Profile saved successfully.');
      navigate('dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <h1 className="font-display text-2xl font-bold text-slate-900">Complete Your Profile</h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Your name appears on every milk sale, payment receipt, and audit log you record.
        </p>

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="mt-6 space-y-5">
          <div>
            <label htmlFor="profile-email" className="block text-sm font-medium text-slate-700 mb-1.5">
              Google Account Email
            </label>
            <input
              id="profile-email"
              type="email"
              disabled
              value={firebaseUser?.email || privateProfile?.email || ''}
              className="w-full h-11 px-3.5 text-sm bg-slate-100 border border-slate-200 rounded-xl text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="profile-name" className="block text-sm font-medium text-slate-700 mb-1.5">
              Your Name <span className="text-red-600">*</span>
            </label>
            <input
              id="profile-name"
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Poran Ahmed / পরান আহমেদ"
              className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          <div>
            <label htmlFor="profile-phone" className="block text-sm font-medium text-slate-700 mb-1.5">
              Phone Number (Optional)
            </label>
            <input
              id="profile-phone"
              type="tel"
              maxLength={30}
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="e.g. +880 17XX-XXXXXX"
              className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2.5 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 transition-colors inline-flex items-center gap-2 disabled:opacity-60"
            >
              <span>{saving ? 'Saving...' : 'Save & Continue'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
