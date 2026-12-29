"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ConfirmationResult, RecaptchaVerifier as RecaptchaVerifierType } from "firebase/auth";
import { fpoFetch } from "@/lib/fpo-fetch";
import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  getCountryCodeFromLocation,
  getCountryCodeFromPhone,
  getLocalPhoneNumber,
  getPhoneCountry,
  getPhoneLengthMessage,
  getPhoneMaxLength,
  isValidLocalPhoneNumber,
  PHONE_COUNTRIES,
  sanitizeLocalPhoneInput,
} from "@/lib/phone";

type Profile = {
  id: string;
  phone?: string | null;
  location?: string | null;
  phone_verified?: boolean | null;
  role?: string | null;
  role_id?: number | null;
};

type NativePhoneAuthPlugin = {
  sendOtp(options: { phoneNumber: string }): Promise<{
    verificationId?: string;
    idToken?: string;
    phoneNumber?: string;
    autoVerified?: boolean;
  }>;
  verifyOtp(options: { verificationId?: string; code: string }): Promise<{
    idToken: string;
    phoneNumber?: string;
    autoVerified?: boolean;
  }>;
};

const NativePhoneAuth = registerPlugin<NativePhoneAuthPlugin>("NativePhoneAuth");

const HIDDEN_PATHS = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/select-role",
  "/auth-callback",
  "/admin",
];

function toE164(raw: string, countryCode = "91") {
  const trimmed = raw.trim();
  if (trimmed.startsWith("+")) return trimmed.replace(/[^\d+]/g, "");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith(countryCode) && isValidLocalPhoneNumber(digits.slice(countryCode.length), countryCode)) return `+${digits}`;
  return `+${countryCode}${digits}`;
}

export default function PhoneVerificationGate({ user, pathname }: { user: any; pathname?: string | null }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [phone, setPhone] = useState("");
  const [countryCode, setCountryCode] = useState("91");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [nativeVerificationId, setNativeVerificationId] = useState<string | null>(null);
  const verifierRef = useRef<RecaptchaVerifierType | null>(null);
  const knownProfileRef = useRef<Profile | null>(null);

  async function applyPendingWhatsAppOptIn() {
    if (localStorage.getItem("cofarmz_pending_whatsapp_opt_in") !== "1") return;
    try {
      const response = await fpoFetch("/api/whatsapp/preferences", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opted_in: true, consent: true }),
      });
      if (response.ok) localStorage.removeItem("cofarmz_pending_whatsapp_opt_in");
    } catch {}
  }

  const hiddenByRoute = useMemo(
    () => HIDDEN_PATHS.some((path) => pathname?.startsWith(path)),
    [pathname]
  );

  useEffect(() => {
    if (!user?.id || hiddenByRoute) {
      if (!user?.id) {
        knownProfileRef.current = null;
        setProfile(null);
      }
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    if (knownProfileRef.current?.id !== user.id) setLoading(true);
    setCheckFailed(false);
    // Keep the last known state while refreshing so route/focus checks do not
    // reopen the blocking verification dialog for an already verified user.
    if (knownProfileRef.current?.id !== user.id) {
      setConfirmation(null);
      setNativeVerificationId(null);
      setCode("");
      setMessage("");
      verifierRef.current?.clear();
      verifierRef.current = null;
    }

    fpoFetch(`/api/users/verify-phone?userId=${encodeURIComponent(user.id)}`, {
      cache: "no-store",
      credentials: "include",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to check phone verification");
        const data = await res.json();
        if (data?.id !== user.id) throw new Error("Invalid profile response");
        return data;
      })
      .then((data) => {
        if (cancelled || !data) return;
        knownProfileRef.current = data;
        setProfile(data);
        if (data.phone_verified === true) void applyPendingWhatsAppOptIn();
        const locationCountryCode = getCountryCodeFromLocation(data.location);
        const nextCountryCode = getCountryCodeFromPhone(data.phone, locationCountryCode);
        setCountryCode(nextCountryCode);
        setPhone(data.phone ? getLocalPhoneNumber(data.phone, nextCountryCode) : "");
      })
      .catch(() => {
        if (cancelled) return;
        setCheckFailed(true);
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [user?.id, hiddenByRoute, pathname, refreshKey]);

  useEffect(() => {
    const refresh = () => {
      // Returning from reCAPTCHA/native OTP must preserve the active challenge.
      if (document.visibilityState === "visible" && !sending && !verifying && !confirmation && !nativeVerificationId) {
        setRefreshKey((value) => value + 1);
      }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [sending, verifying, confirmation, nativeVerificationId]);

  useEffect(() => () => {
    verifierRef.current?.clear();
    verifierRef.current = null;
  }, []);

  useEffect(() => {
    const handleProfileUpdated = (event: Event) => {
      const updatedProfile = (event as CustomEvent<Profile>).detail;
      if (!updatedProfile || updatedProfile.id !== user?.id) return;

      setRefreshKey((value) => value + 1);
    };

    window.addEventListener("cofarmz:profile-updated", handleProfileUpdated);
    return () => window.removeEventListener("cofarmz:profile-updated", handleProfileUpdated);
  }, [user?.id]);

  const shouldVerify =
    !!user?.id &&
    !hiddenByRoute &&
    !loading &&
    profile !== null && profile.id === user.id &&
    profile.role !== "superadmin" &&
    profile.role_id !== 5 &&
    profile.phone_verified !== true;

  async function getVerifier() {
    if (verifierRef.current) return verifierRef.current;

    const [{ RecaptchaVerifier }, { auth }] = await Promise.all([
      import("firebase/auth"),
      import("@/lib/firebase"),
    ]);

    verifierRef.current = new RecaptchaVerifier(auth, "phone-recaptcha-container", {
      size: "normal",
      "expired-callback": () => {
        verifierRef.current?.clear();
        verifierRef.current = null;
        setMessage("reCAPTCHA expired. Please verify it again.");
      },
    });
    await verifierRef.current.render();
    return verifierRef.current;
  }

  async function completePhoneVerification(idToken: string) {
    const res = await fpoFetch("/api/users/verify-phone", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: user.id, idToken, expectedPhone: toE164(phone, countryCode) }),
    });
    const data = await res.json();
    if (!res.ok || data.phone_verified !== true || !data.phone?.trim()) {
      throw new Error(data.error || "Phone verification failed");
    }

    setProfile((prev) => prev ? { ...prev, phone: data.phone, phone_verified: true } : prev);
    knownProfileRef.current = { ...knownProfileRef.current, id: user.id, phone: data.phone, phone_verified: true };
    await applyPendingWhatsAppOptIn();

    if (Capacitor.isNativePlatform()) {
      try {
        const raw = localStorage.getItem("cofarmz_mobile_user");
        if (raw) {
          localStorage.setItem(
            "cofarmz_mobile_user",
            JSON.stringify({ ...JSON.parse(raw), phone: data.phone, phone_verified: true })
          );
        }
      } catch {}
    }
  }

  async function handleSendOtp() {
    try {
      setMessage("");
      setSending(true);
      if (!isValidLocalPhoneNumber(phone, countryCode)) {
        throw new Error(getPhoneLengthMessage(countryCode));
      }
      const formattedPhone = toE164(phone, countryCode);
      if (!/^\+[1-9]\d{9,14}$/.test(formattedPhone)) {
        throw new Error(getPhoneLengthMessage(countryCode));
      }

      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
        const result = await NativePhoneAuth.sendOtp({ phoneNumber: formattedPhone });
        setPhone(getLocalPhoneNumber(formattedPhone, countryCode));

        if (result.idToken) {
          await completePhoneVerification(result.idToken);
          setMessage("Phone verified.");
          return;
        }

        if (!result.verificationId) {
          throw new Error("Could not start native phone verification");
        }

        setNativeVerificationId(result.verificationId);
        setMessage("OTP sent. Please enter the code.");
        return;
      }

      const verifier = await getVerifier();
      const [{ signInWithPhoneNumber }, { auth }] = await Promise.all([
        import("firebase/auth"),
        import("@/lib/firebase"),
      ]);
      const result = await signInWithPhoneNumber(auth, formattedPhone, verifier);
      setConfirmation(result);
      setPhone(getLocalPhoneNumber(formattedPhone, countryCode));
      setMessage("OTP sent. Please enter the code.");
    } catch (error: any) {
      verifierRef.current?.clear();
      verifierRef.current = null;
      setMessage(error?.message || "Could not send OTP");
    } finally {
      setSending(false);
    }
  }

  async function handleVerifyOtp() {
    try {
      if (!confirmation && !nativeVerificationId) throw new Error("Send OTP first");
      setMessage("");
      setVerifying(true);

      if (nativeVerificationId) {
        const result = await NativePhoneAuth.verifyOtp({
          verificationId: nativeVerificationId,
          code: code.trim(),
        });
        await completePhoneVerification(result.idToken);
      } else if (confirmation) {
        const credential = await confirmation.confirm(code.trim());
        const idToken = await credential.user.getIdToken();
        await completePhoneVerification(idToken);
      }
    } catch (error: any) {
      setMessage(error?.message || "Invalid OTP");
    } finally {
      setVerifying(false);
    }
  }

  if (user?.id && !hiddenByRoute && checkFailed && !loading) {
    return (
      <div role="dialog" aria-modal="true" aria-label="Phone verification unavailable" className="app-dialog-overlay fixed inset-0 z-[10050] flex items-center justify-center bg-black/60 px-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
          <p role="alert" className="text-sm font-semibold text-gray-700">
            Could not check your phone verification. Please retry.
          </p>
          <button type="button" onClick={() => setRefreshKey(value => value + 1)} className="mt-4 w-full rounded-2xl bg-green-600 px-4 py-3 text-sm font-black text-white">
            Retry
          </button>
        </div>
      </div>
    );
  }
  if (user?.id && !hiddenByRoute && (loading || profile?.id !== user.id)) {
    return (
      <div role="dialog" aria-modal="true" aria-label="Checking phone verification" className="app-dialog-overlay fixed inset-0 z-[10050] flex items-center justify-center bg-black/60 px-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
          <p role="status" className="text-sm font-semibold text-gray-700">
            Checking your phone verification...
          </p>
        </div>
      </div>
    );
  }
  if (!shouldVerify) return null;
  const otpSent = !!confirmation || !!nativeVerificationId;
  const selectedPhoneCountry = getPhoneCountry(countryCode);
  const canSendOtp = isValidLocalPhoneNumber(phone, countryCode) && /^\+[1-9]\d{9,14}$/.test(toE164(phone, countryCode));

  return (
    <div role="dialog" aria-modal="true" aria-label="Verify your phone" className="app-dialog-overlay fixed inset-0 z-[10050] flex items-end justify-center bg-black/60 px-4 sm:items-center">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
        <div className="mb-5">
          <p className="text-xs font-black uppercase tracking-widest text-green-700">Mobile verification</p>
          <h2 className="mt-1 text-2xl font-black text-gray-950">Verify your phone</h2>
          <p className="mt-2 text-sm font-medium leading-6 text-gray-500">
            Enter your mobile number and verify the OTP to continue using CoFarmz.
          </p>
        </div>

        <div className="space-y-3">
          <div className="flex gap-2">
            <select
              value={countryCode}
              onChange={(e) => {
                const nextCountryCode = e.target.value;
                setCountryCode(nextCountryCode);
                setPhone((prev) => sanitizeLocalPhoneInput(prev, nextCountryCode));
              }}
              disabled={otpSent || sending || verifying}
              className="w-32 rounded-2xl border border-gray-200 bg-white px-3 py-3 text-sm font-black text-gray-950 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100 disabled:bg-gray-100"
            >
              {PHONE_COUNTRIES.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.flag} +{country.code}
                </option>
              ))}
            </select>
            <input
              type="tel"
              inputMode="numeric"
              value={phone}
              onChange={(e) => setPhone(sanitizeLocalPhoneInput(e.target.value, countryCode))}
              maxLength={getPhoneMaxLength(countryCode)}
              placeholder={selectedPhoneCountry.placeholder}
              disabled={otpSent || sending || verifying}
              className="min-w-0 flex-1 rounded-2xl border border-gray-200 px-4 py-3 text-base font-bold text-gray-950 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100 disabled:bg-gray-100"
            />
          </div>
          {!otpSent && <p className="text-xs font-semibold text-gray-500">{getPhoneLengthMessage(countryCode)}</p>}

          {otpSent && (
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              placeholder="Enter 6 digit OTP"
              disabled={verifying}
              className="w-full rounded-2xl border border-gray-200 px-4 py-3 text-base font-bold text-gray-950 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
            />
          )}

          {message && <p className="text-sm font-semibold text-gray-600">{message}</p>}

          {!otpSent && (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") && (
            <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3">
              <div
                id="phone-recaptcha-container"
                className="flex min-h-[78px] items-center justify-center overflow-hidden"
              />
            </div>
          )}

          <button
            type="button"
            onClick={otpSent ? handleVerifyOtp : handleSendOtp}
            disabled={sending || verifying || (otpSent ? code.length < 6 : !canSendOtp)}
            className="w-full rounded-2xl bg-green-600 px-4 py-3 text-sm font-black text-white shadow-lg shadow-green-600/20 transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {otpSent
              ? verifying ? "Verifying..." : "Verify OTP"
              : sending ? "Sending OTP..." : "Send OTP"}
          </button>

          {otpSent && (
            <button
              type="button"
              onClick={() => {
                setConfirmation(null);
                setNativeVerificationId(null);
                setCode("");
                setMessage("");
                verifierRef.current?.clear();
                verifierRef.current = null;
              }}
              className="w-full rounded-2xl border border-gray-200 px-4 py-3 text-sm font-black text-gray-700"
            >
              Change number
            </button>
          )}
        </div>

      </div>
    </div>
  );
}
